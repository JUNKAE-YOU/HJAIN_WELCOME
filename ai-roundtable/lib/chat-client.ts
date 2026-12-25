import type { AiId, ChatRequest, ServerConfig, StreamEvent } from "./types.ts";

const UNREACHABLE = "서버에 연결하지 못했습니다. 인터넷 연결과 서버 상태를 확인하고 다시 시도하세요.";
const CUT_OFF = "답변이 도중에 끊겼습니다. 연결이 끊겼거나 서버의 시간 제한을 넘었을 수 있습니다.";
const SIGNED_OUT = "로그인이 만료되었습니다. 새로고침해 다시 로그인하세요.";

/** 서버에 닿지 못했거나 답변 도중 연결이 끊긴 오류 */
export class ConnectionLost extends Error {}

async function request(path: string, contentType: string, init: RequestInit = {}): Promise<Response> {
  let response: Response;
  try {
    // 배포 환경의 접근 보호는 로그인이 풀리면 다른 사이트로 넘긴다. 따라가면 연결 오류와 구분할 수 없다.
    response = await fetch(path, { ...init, redirect: "manual" });
  } catch (error) {
    throw init.signal?.aborted ? error : new ConnectionLost(UNREACHABLE);
  }
  const loginPage = response.ok && !response.headers.get("content-type")?.startsWith(contentType);
  if (response.type === "opaqueredirect" || response.status === 401 || loginPage) throw new Error(SIGNED_OUT);
  // 호스팅 서비스가 앱보다 먼저 거절해 안내 문구가 없는 경우
  if (response.status === 413) throw new Error("대화가 너무 길어 보낼 수 없습니다. 새 과제를 만들어 이어 가세요.");
  if (!response.ok) {
    const detail = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Error(detail?.message ?? `서버 오류가 발생했습니다(${response.status}). 잠시 후 다시 시도하세요.`);
  }
  return response;
}

export async function loadConfig(): Promise<ServerConfig> {
  return (await request("/api/config", "application/json")).json();
}

function parseEvent(line: string): StreamEvent {
  try {
    return JSON.parse(line) as StreamEvent;
  } catch {
    // 강제로 끝난 응답에는 잘린 줄이나 호스팅 서비스의 오류 문구가 섞일 수 있다.
    throw new ConnectionLost(CUT_OFF);
  }
}

export async function streamChat(
  ai: AiId,
  body: ChatRequest,
  signal: AbortSignal,
  onDelta: (text: string) => void,
): Promise<{ notice?: string }> {
  const response = await request(`/api/chat/${ai}`, "application/x-ndjson", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read().catch((error) => {
      throw signal.aborted ? error : new ConnectionLost(CUT_OFF);
    });
    // 끝났다는 이벤트 없이 닫혔다면 답변이 잘린 것이다.
    if (done) throw new ConnectionLost(CUT_OFF);
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line) continue;
      const event = parseEvent(line);
      if (event.type === "delta") onDelta(event.text);
      else if (event.type === "error") throw new Error(event.message);
      else return { notice: event.notice };
    }
  }
}
