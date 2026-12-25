import { AI_NAME, type AiId, type Message } from "../lib/types.ts";
import { MESSAGE_LIMIT, join, plain, render, split, styled, type Rich } from "./format.ts";

export const SPEAKER_MARK: Record<AiId, string> = { claude: "🟠", gemini: "🔷" };

function header(ai: AiId, turn: Message["turn"], part: number): Rich {
  const details = [
    turn?.kind === "debate" ? `${turn.index}/${turn.total}턴` : "",
    part > 0 ? "이어서" : "",
  ].filter(Boolean);
  return join(styled("bold", `${SPEAKER_MARK[ai]} ${AI_NAME[ai]}`), plain([...details.map((d) => ` · ${d}`), "\n"].join("")));
}

function footnote(m: Message): string {
  const empty = !m.text.trim();
  if (m.status === "streaming") return empty ? "답변을 준비하고 있습니다…" : "";
  if (m.status === "stopped") return empty ? "답변을 받기 전에 중지했습니다." : "여기서 중지했습니다.";
  if (m.status === "error") return empty ? (m.error ?? "") : `답변이 끊겼습니다. ${m.error ?? ""}`;
  return m.notice ?? "";
}

/** AI의 답변 하나를 텔레그램 메시지로 바꾼다. 길면 여러 개로 나누고 저마다 누구의 말인지 표시한다. */
export function answerParts(m: Message): Rich[] {
  const ai = m.speaker as AiId;
  const text = render(m.text.trim());
  const note = styled("italic", footnote(m));
  const body = text.text && note.text ? join(text, plain("\n\n"), note) : join(text, note);
  const room = MESSAGE_LIMIT - header(ai, m.turn, 1).text.length;
  return split(body, room).map((part, i) => join(header(ai, m.turn, i), part));
}
