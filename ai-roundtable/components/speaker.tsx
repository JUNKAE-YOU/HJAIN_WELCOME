import { AI_NAME, otherAi, type AiId } from "@/lib/types";

export const AI_TEXT: Record<AiId, string> = { claude: "text-claude", gemini: "text-gemini" };

/** Claude는 원, Gemini는 마름모. 색을 구분하기 어려워도 모양으로 알아볼 수 있다. */
export function Mark({ ai, size = 28, state = "solid" }: { ai: AiId; size?: number; state?: "solid" | "outline" | "speaking" }) {
  const box = ai === "claude" ? size : Math.round(size * 0.78);
  const tone = state === "outline" ? "border-2 border-current bg-white" : ai === "claude" ? "bg-claude" : "bg-gemini";
  return (
    <span
      aria-hidden
      className={`inline-grid shrink-0 place-items-center ${AI_TEXT[ai]}`}
      style={{ width: size, height: size }}
    >
      <span
        className={`grid place-items-center ${tone} ${ai === "claude" ? "rounded-full" : "rotate-45 rounded-[22%]"} ${state === "speaking" ? "speaking" : ""}`}
        style={{ width: box, height: box }}
      >
        {size >= 24 && (
          <span
            className={`font-bold ${state === "outline" ? "" : "text-white"} ${ai === "gemini" ? "-rotate-45" : ""}`}
            style={{ fontSize: size * 0.44, lineHeight: 1 }}
          >
            {AI_NAME[ai][0]}
          </span>
        )}
      </span>
    </span>
  );
}

/**
 * 토론에서 발언권이 누구에게 넘어가는지 보여 주는 트랙.
 * 지금 말하는 차례만 이름 글자가 보이는 큰 표식이 된다. current가 total보다 크면 모두 끝난 상태다.
 */
export function BatonTrack({ first, total, current = 0 }: { first: AiId; total: number; current?: number }) {
  const speakerOf = (turn: number) => (turn % 2 === 1 ? first : otherAi(first));
  const label =
    current >= 1 && current <= total
      ? `${total}턴 중 ${current}번째, ${AI_NAME[speakerOf(current)]} 발언 중`
      : `${AI_NAME[first]}부터 ${total}턴`;
  return (
    <span role="img" aria-label={label} className="inline-flex items-center">
      {Array.from({ length: total }, (_, i) => i + 1).map((turn) => (
        <span key={turn} className="inline-flex items-center">
          {turn > 1 && <span className={`h-0.5 sm:w-5 ${current ? "w-4" : "w-1.5"} ${turn <= current ? "bg-ink" : "bg-line"}`} />}
          <Mark
            ai={speakerOf(turn)}
            size={turn === current ? 28 : 16}
            state={turn === current ? "speaking" : turn < current ? "solid" : "outline"}
          />
        </span>
      ))}
    </span>
  );
}
