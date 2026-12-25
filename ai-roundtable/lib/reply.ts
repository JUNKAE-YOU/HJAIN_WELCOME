import { buildPrompt, createLabelStripper } from "./context.ts";
import { getModels } from "./models.ts";
import { claude } from "./providers/claude.ts";
import { gemini } from "./providers/gemini.ts";
import { ReplyError, isHosted, type Provider } from "./providers/provider.ts";
import type { AiId, ChatRequest } from "./types.ts";

export { ReplyError };

const PROVIDERS: Record<AiId, Provider> = { claude, gemini };
const KEY_ENV: Record<AiId, string> = { claude: "ANTHROPIC_API_KEY", gemini: "GEMINI_API_KEY" };

export const hasKey = (ai: AiId): boolean => Boolean(process.env[KEY_ENV[ai]]?.trim());

/** 키와 모델을 확인하고 실제로 쓸 모델을 돌려준다. 빈 문자열이면 기본 모델. */
export function resolveModel(ai: AiId, requested: string): string {
  if (!hasKey(ai)) {
    const fix = isHosted() ? "Vercel 프로젝트의 환경 변수에 추가하고 다시 배포하세요." : ".env.local에 키를 넣고 다시 실행하세요.";
    throw new ReplyError(503, `${KEY_ENV[ai]}가 없습니다. ${fix}`);
  }
  const models = getModels(ai);
  const model = requested || models[0].id;
  if (!models.some((m) => m.id === model))
    throw new ReplyError(400, `'${model}' 모델이 목록에 없습니다. 설정에서 다른 모델을 고르세요.`);
  return model;
}

/**
 * 한 AI의 이번 차례 답변을 조각으로 내보낸다. 웹과 텔레그램이 함께 쓴다.
 * 답변이 온전히 끝나지 않았으면 안내 문구를 반환하고, 사용자에게 알릴 오류는 ReplyError로 던진다.
 * signal로 멈추면 ReplyError가 아닌 오류로 끝난다.
 */
export async function* streamReply(ai: AiId, request: ChatRequest, signal: AbortSignal): AsyncGenerator<string, string | undefined> {
  const model = resolveModel(ai, request.model);
  const prompt = buildPrompt(ai, request.systemPrompt, request.transcript, request.turn);
  const provider = PROVIDERS[ai];
  const stripper = createLabelStripper(ai);
  const chunks = provider.stream({ model, prompt, signal });
  try {
    let next = await chunks.next();
    while (!next.done) {
      const text = stripper.push(next.value);
      if (text) yield text;
      next = await chunks.next();
    }
    signal.throwIfAborted();
    const rest = stripper.flush();
    if (rest) yield rest;
    return next.value;
  } catch (error) {
    throw signal.aborted ? error : provider.toReplyError(error);
  } finally {
    // 받는 쪽이 중간에 그만두면 AI 서버와의 연결도 닫는다.
    await chunks.return(undefined);
  }
}
