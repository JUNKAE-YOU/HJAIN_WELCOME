export type AiId = "claude" | "gemini";
export type Speaker = "user" | AiId;

export type MessageStatus = "streaming" | "done" | "stopped" | "error";

export interface Message {
  id: string;
  speaker: Speaker;
  text: string;
  createdAt: number;
  status: MessageStatus;
  /** AI 메시지에만 있음 */
  model?: string;
  turn?: Turn;
  error?: string;
  /** 길이 제한 등으로 답변이 끝까지 나오지 않았을 때의 안내 */
  notice?: string;
}

/** 이번 호출이 대화 흐름에서 맡은 자리. 서버가 이 값으로 진행 지시문을 만든다. */
export type Turn =
  | { kind: "direct" }
  | { kind: "parallel" }
  | { kind: "opening" }
  | { kind: "followup" }
  | { kind: "debate"; index: number; total: number };

export type ReplyOrder = "parallel" | "claude-first" | "gemini-first";
export type ComposerMode = "reply" | "debate";

export interface AiConfig {
  /** 빈 문자열이면 서버의 기본 모델 */
  model: string;
  systemPrompt: string;
}

export interface Room {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: Message[];
  replyOrder: ReplyOrder;
  mode: ComposerMode;
  debateTurns: number;
  ai: Record<AiId, AiConfig>;
}

export interface ModelOption {
  id: string;
  label: string;
}

export interface ServerConfig {
  models: Record<AiId, ModelOption[]>;
  hasKey: Record<AiId, boolean>;
  /** Vercel에 배포되어 있는지. 키를 고치는 방법을 다르게 안내한다. */
  hosted: boolean;
}

export interface TranscriptEntry {
  speaker: Speaker;
  text: string;
  interrupted?: boolean;
}

export interface ChatRequest {
  model: string;
  systemPrompt: string;
  transcript: TranscriptEntry[];
  turn: Turn;
}

/** API Route가 한 줄에 하나씩 보내는 NDJSON 이벤트 */
export type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "done"; notice?: string }
  | { type: "error"; message: string };

export const AI_NAME: Record<AiId, string> = { claude: "Claude", gemini: "Gemini" };
export const SPEAKER_LABEL: Record<Speaker, string> = { user: "User", ...AI_NAME };
export const otherAi = (id: AiId): AiId => (id === "claude" ? "gemini" : "claude");

export const MIN_TURNS = 2;
export const MAX_TURNS = 6;
