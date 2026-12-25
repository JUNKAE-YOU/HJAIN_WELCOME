import { isHosted } from "./providers/provider.ts";
import { ReplyError, resolveModel, streamReply } from "./reply.ts";
import { MAX_TURNS, type AiId, type ChatRequest, type StreamEvent, type Turn } from "./types.ts";

// Vercel은 maxDuration(300초)이 지나면 응답을 그대로 끊는다. 그 전에 멈춰 이유를 알린다.
const HOSTED_LIMIT_MS = 285_000;

const fail = (status: number, message: string) => Response.json({ message }, { status });

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

function isTurn(v: unknown): v is Turn {
  if (!isRecord(v)) return false;
  if (v.kind === "debate") {
    const { index, total } = v;
    return Number.isInteger(index) && Number.isInteger(total) &&
      (index as number) >= 1 && (index as number) <= (total as number) && (total as number) <= MAX_TURNS;
  }
  return ["direct", "opening", "parallel", "followup"].includes(v.kind as string);
}

function parseRequest(v: unknown): ChatRequest | null {
  if (!isRecord(v) || typeof v.model !== "string" || typeof v.systemPrompt !== "string") return null;
  if (!isTurn(v.turn) || !Array.isArray(v.transcript) || v.transcript.length === 0) return null;
  const valid = v.transcript.every(
    (e) => isRecord(e) && typeof e.text === "string" && ["user", "claude", "gemini"].includes(e.speaker as string),
  );
  return valid ? (v as unknown as ChatRequest) : null;
}

/** 두 API Route가 공유하는 처리: 요청 검증 → 답변을 NDJSON으로 스트리밍 */
export async function handleChat(request: Request, ai: AiId): Promise<Response> {
  // JSON만 받으면 다른 사이트가 이 로컬 서버로 몰래 요청을 보낼 때 브라우저가 막아 준다(CORS preflight).
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return fail(415, "JSON 요청만 받을 수 있습니다.");
  const body = parseRequest(await request.json().catch(() => null));
  if (!body) return fail(400, "요청 형식이 올바르지 않습니다.");
  try {
    resolveModel(ai, body.model);
  } catch (error) {
    if (error instanceof ReplyError) return fail(error.status, error.message);
    throw error;
  }

  const upstream = new AbortController();
  const abort = () => upstream.abort();
  request.signal.addEventListener("abort", abort);
  if (request.signal.aborted) abort();

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: StreamEvent) => {
        if (!upstream.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      const limit = isHosted()
        ? setTimeout(() => {
            send({ type: "error", message: "답변 시간 제한(약 5분)에 닿아 여기서 끊겼습니다. 과제를 나누거나 더 빠른 모델로 다시 시도하세요." });
            abort();
          }, HOSTED_LIMIT_MS)
        : undefined;
      try {
        const chunks = streamReply(ai, body, upstream.signal);
        let next = await chunks.next();
        while (!next.done) {
          send({ type: "delta", text: next.value });
          next = await chunks.next();
        }
        send({ type: "done", notice: next.value });
      } catch (error) {
        if (!upstream.signal.aborted) {
          console.error(`[${ai}]`, error instanceof ReplyError ? error.cause : error);
          send({ type: "error", message: error instanceof ReplyError ? error.message : "서버에서 오류가 났습니다. 다시 시도하세요." });
        }
      } finally {
        clearTimeout(limit);
        request.signal.removeEventListener("abort", abort);
        try {
          controller.close();
        } catch {
          // 브라우저가 이미 연결을 끊은 스트림
        }
      }
    },
    cancel: abort,
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform" },
  });
}
