import { PRESETS } from "./presets.ts";
import { MAX_TURNS, MIN_TURNS, type AiConfig, type Message, type Room } from "./types.ts";

// 방마다 따로 저장해 한 방의 변경이 다른 방의 기록을 덮어쓰지 않게 한다.
const PREFIX = "ai-roundtable:room:";
const ACTIVE_KEY = "ai-roundtable:active";

export const DEFAULT_TITLE = "새 과제";

/** 첫 메시지의 첫 줄에서 멘션을 빼고, 낱말이 잘리지 않게 30자 안에서 방 이름을 만든다. */
export function titleFrom(message: string): string {
  const line = message.replace(/(^|\s)@[a-z가-힣]+/gi, "$1").trim().split("\n")[0].replace(/\s+/g, " ").trim();
  const chars = [...(line || message.trim().replace(/\s+/g, " "))];
  if (chars.length <= 30) return chars.join("");
  const head = chars.slice(0, 31).join("");
  const space = head.lastIndexOf(" ");
  return space > 10 ? head.slice(0, space) : chars.slice(0, 30).join("");
}

export function createRoom(): Room {
  const now = Date.now();
  const roles = PRESETS[0].roles;
  return {
    id: crypto.randomUUID(),
    title: DEFAULT_TITLE,
    createdAt: now,
    updatedAt: now,
    messages: [],
    replyOrder: "claude-first",
    mode: "reply",
    debateTurns: 4,
    ai: {
      claude: { model: "", systemPrompt: roles.claude },
      gemini: { model: "", systemPrompt: roles.gemini },
    },
  };
}

const oneOf = <T,>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;
const text = (value: unknown, fallback: string) => (typeof value === "string" ? value : fallback);
const number = (value: unknown, fallback: number) => (Number.isFinite(value) ? (value as number) : fallback);

function reviveAi(saved: Partial<AiConfig> | undefined, base: AiConfig): AiConfig {
  return { model: text(saved?.model, base.model), systemPrompt: text(saved?.systemPrompt, base.systemPrompt) };
}

const optional = (value: unknown) => (typeof value === "string" ? value : undefined);

function reviveMessage(m: Partial<Message> | null): Message[] {
  if (typeof m?.id !== "string" || typeof m.text !== "string") return [];
  if (!m.speaker || !["user", "claude", "gemini"].includes(m.speaker)) return [];
  // 답변 도중 새로고침했다면 받은 데까지만 남긴다.
  if (m.status === "streaming" && !m.text) return [];
  return [{
    id: m.id,
    speaker: m.speaker,
    text: m.text,
    createdAt: number(m.createdAt, 0),
    status: m.status === "streaming" ? "stopped" : oneOf(m.status, ["done", "stopped", "error"], "done"),
    model: optional(m.model),
    turn: m.turn,
    error: optional(m.error),
    notice: optional(m.notice),
  }];
}

/** 저장된 값이 일부 깨졌어도 읽을 수 있는 대화는 살린다. 방으로 볼 수 없으면 null. */
export function reviveRoom(raw: string): Room | null {
  try {
    const saved = JSON.parse(raw) as Partial<Room> | null;
    if (typeof saved?.id !== "string" || !Array.isArray(saved.messages)) return null;
    const base = createRoom();
    const createdAt = number(saved.createdAt, base.createdAt);
    return {
      id: saved.id,
      title: text(saved.title, base.title),
      createdAt,
      updatedAt: number(saved.updatedAt, createdAt),
      replyOrder: oneOf(saved.replyOrder, ["parallel", "claude-first", "gemini-first"], base.replyOrder),
      mode: oneOf(saved.mode, ["reply", "debate"], base.mode),
      debateTurns: Math.min(MAX_TURNS, Math.max(MIN_TURNS, Math.round(number(saved.debateTurns, base.debateTurns)))),
      ai: { claude: reviveAi(saved.ai?.claude, base.ai.claude), gemini: reviveAi(saved.ai?.gemini, base.ai.gemini) },
      messages: saved.messages.flatMap(reviveMessage),
    };
  } catch {
    return null;
  }
}

/** 저장된 방을 최근 대화 순으로 읽는다. 브라우저가 저장소 접근을 막았으면 빈 목록. */
export function loadRooms(): Room[] {
  try {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(PREFIX))
      .flatMap((key) => reviveRoom(localStorage.getItem(key) ?? "") ?? [])
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

/** 저장 공간이 부족하면 false */
export function saveRoom(room: Room): boolean {
  try {
    localStorage.setItem(PREFIX + room.id, JSON.stringify(room));
    return true;
  } catch {
    return false;
  }
}

export function removeRoom(id: string) {
  try {
    localStorage.removeItem(PREFIX + id);
  } catch {
    // 저장소를 쓸 수 없으면 지울 것도 없다.
  }
}

/** 새로고침해도 보던 방으로 돌아오게 한다. 탭마다 다른 방을 볼 수 있어 sessionStorage에 둔다. */
export function loadActiveId(): string {
  try {
    return sessionStorage.getItem(ACTIVE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveActiveId(id: string) {
  try {
    sessionStorage.setItem(ACTIVE_KEY, id);
  } catch {
    // 저장하지 못하면 다음에 가장 최근 방이 열린다.
  }
}

/** 다른 탭이 방을 저장하거나 지웠을 때 알린다. 다른 탭에서 답변이 이어지는 동안에는 알리지 않는다. */
export function watchRooms(onChange: (id: string, room: Room | null) => void): () => void {
  const listener = (e: StorageEvent) => {
    if (!e.key?.startsWith(PREFIX) || e.newValue?.includes('"status":"streaming"')) return;
    const room = e.newValue === null ? null : reviveRoom(e.newValue);
    if (e.newValue === null || room) onChange(e.key.slice(PREFIX.length), room);
  };
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
}
