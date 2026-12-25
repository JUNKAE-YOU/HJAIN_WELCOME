import type { AiPrompt } from "../context.ts";

export interface Provider {
  /** 텍스트 조각을 내보내고, 답변이 온전히 끝나지 않았다면 안내 문구를 반환한다. */
  stream(input: { model: string; prompt: AiPrompt; signal: AbortSignal }): AsyncGenerator<string, string | undefined>;
  toReplyError(error: unknown): ReplyError;
}

/** Vercel은 배포한 서버에 VERCEL 환경 변수를 넣는다. 로컬 웹 서버와 텔레그램 봇은 .env.local을 읽는다. */
export const isHosted = () => Boolean(process.env.VERCEL);

/** 사용자에게 그대로 보여 줄 수 있는 오류. status는 HTTP 응답 코드로도 쓸 수 있다. */
export class ReplyError extends Error {
  status: number;

  constructor(status: number, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = "ReplyError";
    this.status = status;
  }
}

export function statusError(name: string, status: number, detail: string, cause: unknown): ReplyError {
  return new ReplyError(status, describeStatus(name, status, detail), cause);
}

function describeStatus(name: string, status: number, detail: string): string {
  if (status === 401 || status === 403)
    return isHosted()
      ? `${name} API 키가 거부되었습니다. Vercel 프로젝트의 환경 변수에 넣은 키와 모델 사용 권한을 확인하세요. 키를 바꿨다면 다시 배포해야 합니다.`
      : `${name} API 키가 거부되었습니다. .env.local의 키와 모델 사용 권한을 확인하세요.`;
  if (status === 404) return `${name}에서 이 모델을 찾을 수 없습니다. 설정에서 다른 모델을 고르세요.`;
  if (status === 429) return `${name} 사용 한도에 도달했습니다. 잠시 후 다시 시도하거나 요금제를 확인하세요.`;
  if (status >= 500) return `${name} 서버가 응답하지 못했습니다(${status}). 잠시 후 다시 시도하세요.`;
  return `${name}가 요청을 거부했습니다(${status}): ${detail}`;
}

/** 답변을 만들던 중 AI가 상태 코드 없이 알린 오류 */
export const streamError = (name: string, detail: string, cause: unknown) =>
  new ReplyError(502, `${name}가 답변하던 중 오류가 났습니다: ${detail}`, cause);

export const connectionError = (name: string, cause: unknown) =>
  new ReplyError(502, `${name} 서버와 연결이 끊겼습니다. 인터넷 연결을 확인하고 다시 시도하세요.`, cause);
