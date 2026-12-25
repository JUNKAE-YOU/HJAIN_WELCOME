import {
  AI_NAME,
  SPEAKER_LABEL,
  otherAi,
  type AiId,
  type Message,
  type TranscriptEntry,
  type Turn,
} from "./types.ts";

/** 화면의 메시지 목록에서 AI에게 보여 줄 발언만 추린다. 실패했거나 비어 있는 답변은 뺀다. */
export function toTranscript(messages: Message[]): TranscriptEntry[] {
  return messages
    .filter((m) => m.status !== "streaming" && m.text.trim() !== "")
    .map((m) => ({
      speaker: m.speaker,
      text: m.text,
      ...(m.status === "stopped" || m.status === "error" ? { interrupted: true } : {}),
    }));
}

/** 발언 하나를 "[Claude]: ..." 형태로 만든다. */
export function formatEntry(entry: TranscriptEntry): string {
  const suffix = entry.interrupted ? "\n(이 발언은 중간에 끊겼습니다)" : "";
  return `[${SPEAKER_LABEL[entry.speaker]}]: ${entry.text}${suffix}`;
}

/** 방 안에서 바뀌지 않는 지시만 둔다. 차례마다 달라지는 지시는 buildDirective가 맡는다. */
export function buildSystemPrompt(ai: AiId, rolePrompt: string): string {
  const me = AI_NAME[ai];
  const peer = AI_NAME[otherAi(ai)];
  const rules = `당신은 ${me}입니다. 사용자(User), ${me}, ${peer} 세 참여자가 있는 채팅방에서 사용자의 과제를 함께 해결합니다.

대화 기록은 발언마다 "[User]: ", "[Claude]: ", "[Gemini]: " 로 시작해 누가 말했는지 표시합니다. [${me}] 발언은 당신이 앞서 한 말이고, [${peer}] 발언은 다른 AI인 ${peer}가 한 말입니다.

- ${me}로서 이번 차례의 발언만 작성하세요. 사용자나 ${peer}의 발언을 대신 쓰지 마세요.
- 답변 앞에 "[${me}]:" 같은 이름표를 붙이지 마세요. 화면에 이미 표시됩니다.
- ${peer}의 의견은 동료의 의견으로 다루세요. 근거가 타당하면 받아들이고, 틀렸거나 빠진 점이 있으면 어느 부분인지 짚어 이유와 대안을 제시하세요. 예의상 하는 동의나 이미 나온 내용의 반복은 피하세요.
- 과제의 최종 방향은 사용자의 지시를 따르세요.
- 사용자가 쓴 언어로 답하고, 필요하면 마크다운과 코드 블록을 쓰세요.`;
  const role = rolePrompt.trim();
  return role ? `${rules}\n\n이 방에서 맡은 역할:\n${role}` : rules;
}

export function buildDirective(ai: AiId, turn: Turn): string {
  const me = AI_NAME[ai];
  const peer = AI_NAME[otherAi(ai)];
  const head = `(진행 안내) 이제 ${me}의 차례입니다.`;
  switch (turn.kind) {
    case "direct":
      return `${head} 사용자가 당신을 지목했습니다. 마지막 요청에 답하세요.`;
    case "opening":
      return `${head} 사용자의 마지막 요청에 먼저 답하세요. 이어서 ${peer}가 당신의 답변을 보고 의견을 냅니다.`;
    case "parallel":
      return `${head} ${peer}도 같은 요청에 동시에 답하고 있어 서로의 이번 답변은 볼 수 없습니다. 당신의 관점에서 답하세요.`;
    case "followup":
      return `${head} ${peer}가 먼저 답했다면 그 내용을 읽고, 같은 말을 반복하지 말고 보완하거나 반박하며 사용자의 요청에 답하세요.`;
    case "debate": {
      const position = `자율 토론 ${turn.total}턴 중 ${turn.index}번째입니다.`;
      if (turn.index >= turn.total)
        return `${head} ${position} 마지막 차례이니 지금까지의 논의를 반영한 최종 결과물을 완성된 형태로 제시하세요. 끝내 합의하지 못한 점이 있으면 마지막에 짧게 남기세요.`;
      if (turn.index === 1)
        return `${head} ${position} 과제에 대한 초안이나 입장을 구체적으로 제시해 ${peer}가 발전시킬 수 있게 하세요.`;
      return `${head} ${position} 바로 앞의 ${peer} 발언에서 가장 중요한 점을 골라 비평하거나 보완하고, 결과물을 한 단계 발전시키세요.`;
    }
  }
}

export interface AiPrompt {
  system: string;
  /** 발언별 텍스트. 대화가 길어져도 앞부분이 그대로라 프롬프트 캐시가 유지된다. */
  history: string[];
  directive: string;
}

export function buildPrompt(
  ai: AiId,
  rolePrompt: string,
  transcript: TranscriptEntry[],
  turn: Turn,
): AiPrompt {
  return {
    system: buildSystemPrompt(ai, rolePrompt),
    history: transcript.map(formatEntry),
    directive: buildDirective(ai, turn),
  };
}

/** 모델이 지시를 어기고 "[Claude]: "로 시작하면 스트림 앞부분에서 떼어 낸다. */
export function createLabelStripper(ai: AiId) {
  const label = `[${AI_NAME[ai]}]:`;
  let buffer = "";
  let settled = false;
  return {
    push(chunk: string): string {
      if (settled) return chunk;
      buffer += chunk;
      const head = buffer.trimStart();
      if (head.length < label.length && label.startsWith(head)) return "";
      if (head.startsWith(label)) {
        const rest = head.slice(label.length).trimStart();
        if (!rest) return "";
        buffer = rest;
      }
      settled = true;
      return buffer;
    },
    flush(): string {
      if (settled) return "";
      settled = true;
      return buffer.trim() === label ? "" : buffer;
    },
  };
}
