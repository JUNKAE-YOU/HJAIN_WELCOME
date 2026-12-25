import { GrammyError, HttpError } from "grammy";

const TOKEN = /\d{5,}:[\w-]{20,}/g;

/** 오류를 토큰과 메시지 내용 없이 한 줄로 설명한다. grammY 오류 객체에는 보낸 내용이, 연결 오류에는 토큰이 든 주소가 있다. */
export function describe(error: unknown): string {
  if (error instanceof GrammyError)
    return `${error.method} ${error.error_code} ${error.description.replace(/".*"/gs, '"…"')}`;
  if (error instanceof HttpError) {
    const { code, type } = (error.error ?? {}) as { code?: string; type?: string };
    return `${error.message} ${code ?? type ?? ""}`.trim();
  }
  if (!(error instanceof Error)) return typeof error;
  // 오류 문구에는 대화 일부가 섞일 수 있어 종류와 위치만 남긴다.
  const at = error.stack?.split("\n").find((line) => line.trim().startsWith("at "))?.trim();
  const status = "status" in error ? error.status : undefined;
  return [error.name, status, at].filter(Boolean).join(" ").replace(TOKEN, "[토큰]");
}

export function log(what: string, error?: unknown) {
  const time = new Date().toLocaleTimeString("sv-SE");
  console.error(`[${time}] ${what}${error === undefined ? "" : `: ${describe(error)}`}`);
}
