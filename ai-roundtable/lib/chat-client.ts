import type { AiId, ChatRequest, StreamEvent } from "./types.ts";

export async function streamChat(
  ai: AiId,
  body: ChatRequest,
  signal: AbortSignal,
  onDelta: (text: string) => void,
): Promise<{ notice?: string }> {
  const response = await fetch(`/api/chat/${ai}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok || !response.body) {
    const detail = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Error(detail?.message ?? `서버 오류가 발생했습니다(${response.status}).`);
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line) continue;
      const event = JSON.parse(line) as StreamEvent;
      if (event.type === "delta") onDelta(event.text);
      else if (event.type === "error") throw new Error(event.message);
      else return { notice: event.notice };
    }
  }
  throw new Error("답변을 받는 중 연결이 끊겼습니다.");
}
