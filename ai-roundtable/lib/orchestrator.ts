import { parseMentions } from "./mentions.ts";
import { otherAi, type AiId, type ComposerMode, type ReplyOrder, type Turn } from "./types.ts";

export interface Step {
  ai: AiId;
  turn: Turn;
}

export interface Plan {
  steps: Step[];
  parallel: boolean;
  /** 한 차례가 실패하면 이어지는 차례가 의미 없는 모드인지 */
  stopOnError: boolean;
}

export function debateSteps(first: AiId, total: number): Step[] {
  return Array.from({ length: total }, (_, i) => ({
    ai: i % 2 === 0 ? first : otherAi(first),
    turn: { kind: "debate", index: i + 1, total },
  }));
}

const firstOf = (order: ReplyOrder): AiId => (order === "gemini-first" ? "gemini" : "claude");

/** 토론은 멘션으로 AI 하나를 지목하면 그 AI가 먼저 말한다. */
export function debateStarter(text: string, order: ReplyOrder): AiId {
  const mentioned = parseMentions(text);
  return mentioned.length === 1 ? mentioned[0] : firstOf(order);
}

/** 입력 내용과 방 설정으로 누가 어떤 순서로 답할지 정한다. */
export function planReplies(
  text: string,
  opts: { mode: ComposerMode; replyOrder: ReplyOrder; debateTurns: number },
): Plan {
  if (opts.mode === "debate") {
    const steps = debateSteps(debateStarter(text, opts.replyOrder), opts.debateTurns);
    return { steps, parallel: false, stopOnError: true };
  }
  const mentioned = parseMentions(text);
  if (mentioned.length === 1) {
    return { steps: [{ ai: mentioned[0], turn: { kind: "direct" } }], parallel: false, stopOnError: true };
  }
  const first = firstOf(opts.replyOrder);
  if (opts.replyOrder === "parallel") {
    return {
      steps: [first, otherAi(first)].map((ai) => ({ ai, turn: { kind: "parallel" } })),
      parallel: true,
      stopOnError: false,
    };
  }
  return {
    steps: [
      { ai: first, turn: { kind: "opening" } },
      { ai: otherAi(first), turn: { kind: "followup" } },
    ],
    parallel: false,
    stopOnError: false,
  };
}

/**
 * 실패했거나 중지한 답변을 다시 받을 때의 계획.
 * 토론이 끊긴 자리라면 그 차례부터 남은 턴까지 이어 간다.
 */
export function planRetry(ai: AiId, turn: Turn | undefined, isLast: boolean): Plan {
  const steps: Step[] =
    turn?.kind === "debate" && isLast
      ? debateSteps(debateFirst(ai, turn.index), turn.total).slice(turn.index - 1)
      : [{ ai, turn: turn ?? { kind: "direct" } }];
  return { steps, parallel: false, stopOnError: true };
}

/** index번째 차례의 AI를 알 때 토론을 시작한 AI */
export const debateFirst = (ai: AiId, index: number): AiId => (index % 2 === 1 ? ai : otherAi(ai));

export type StepOutcome = "done" | "error" | "stopped";

export async function runPlan(
  plan: Plan,
  runStep: (step: Step) => Promise<StepOutcome>,
  signal: AbortSignal,
): Promise<void> {
  if (plan.parallel) {
    await Promise.all(plan.steps.map(runStep));
    return;
  }
  for (const step of plan.steps) {
    if (signal.aborted) return;
    const outcome = await runStep(step);
    if (outcome === "stopped" || (outcome === "error" && plan.stopOnError)) return;
  }
}
