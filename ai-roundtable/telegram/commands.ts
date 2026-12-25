import type { Message } from "grammy/types";
import { AI_NAME, MAX_TURNS, MIN_TURNS, type AiId } from "../lib/types.ts";
import { SPEAKER_MARK } from "./answer.ts";

export const COMMANDS = [
  { command: "claude", description: "Claude에게만 묻기" },
  { command: "gemini", description: "Gemini에게만 묻기" },
  { command: "all", description: "둘 다에게 묻기" },
  { command: "debate", description: "번갈아 토론하기 (예: /debate 4 주제)" },
  { command: "stop", description: "진행 중인 답변 중지" },
  { command: "new", description: "새 과제 시작 (설정은 유지)" },
  { command: "settings", description: "응답 순서, 역할, 모델, 토론 턴 수" },
  { command: "role", description: "AI의 역할을 직접 쓰기" },
  { command: "export", description: "대화를 .md 파일로 받기" },
  { command: "help", description: "사용법" },
];

export interface Command {
  name: string;
  /** "/cmd@봇이름"에서 지정한 봇. 없으면 undefined */
  target?: string;
  args: string;
}

export function parseCommand(text: string): Command | null {
  const match = /^\/([a-z0-9_]+)(?:@([a-z0-9_]+))?(?:\s+([\s\S]*))?$/i.exec(text.trim());
  if (!match) return null;
  return { name: match[1].toLowerCase(), target: match[2]?.toLowerCase(), args: match[3]?.trim() ?? "" };
}

/** "/debate 4 주제"에서 턴 수를 떼어 낸다. "2026 전략"처럼 두 자리를 넘는 수는 주제로 본다. */
export function parseDebate(args: string): { turns?: number; text: string } | { error: string } {
  const match = /^(\d{1,2})턴?(?:\s+([\s\S]*))?$/.exec(args);
  if (!match) return { text: args };
  const turns = Number(match[1]);
  if (turns < MIN_TURNS || turns > MAX_TURNS) return { error: `토론은 ${MIN_TURNS}턴부터 ${MAX_TURNS}턴까지 할 수 있습니다.` };
  return { turns, text: match[2]?.trim() ?? "" };
}

export function parseRole(args: string): { ai: AiId; role: string } | null {
  const match = /^@?(claude|클로드|gemini|제미나이)(?:\s+([\s\S]*))?$/i.exec(args);
  if (!match) return null;
  return { ai: /^(claude|클로드)$/i.test(match[1]) ? "claude" : "gemini", role: match[2]?.trim() ?? "" };
}

const mentionOf = (username: string) => new RegExp(`@${username}(?![a-z0-9_])`, "gi");

export const mentionsBot = (text: string, username: string) => mentionOf(username).test(text);
export const stripBotMention = (text: string, username: string) =>
  text.replace(mentionOf(username), " ").replace(/^[ \t]+|[ \t]+$/g, "").trim();

/** 이름으로 "[Claude]:" 같은 발언자 표시를 흉내 내지 못하게 한다. */
const cleanName = (name: string) => name.replace(/[[\]:\s]+/g, " ").trim().slice(0, 40).toWellFormed() || "이름 없음";

export function displayName(msg: Pick<Message, "from" | "sender_chat">): string {
  if (msg.sender_chat && "title" in msg.sender_chat) return cleanName(msg.sender_chat.title ?? "");
  return cleanName([msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(" "));
}

/** 답장한 메시지. 포럼 토픽에서는 답장이 아니어도 토픽을 만든 알림이 들어 있어 뺀다. */
export function repliedMessage(msg: Message) {
  const reply = msg.reply_to_message;
  return reply && !reply.forum_topic_created ? reply : undefined;
}

/** 봇이 보낸 답변이면 어느 AI가 한 말인지 머리글로 알아낸다. */
function splitAnswer(text: string): { ai: AiId; body: string } | null {
  for (const ai of ["claude", "gemini"] as const) {
    const head = `${SPEAKER_MARK[ai]} ${AI_NAME[ai]}`;
    if (text.startsWith(head)) return { ai, body: text.slice(text.indexOf("\n") + 1).trim() };
  }
  return null;
}

/**
 * AI에게 넘길 내용. 답장으로 부르면 답장한 메시지를 함께 넘긴다.
 * AI의 답변은 이미 대화에 있으므로 어느 AI의 말인지만 알린다.
 */
export function withReply(msg: Message, text: string, botId: number): string {
  const reply = repliedMessage(msg);
  if (!reply) return text;
  const original = (reply.text ?? reply.caption ?? "").trim();
  const answer = reply.from?.id === botId ? splitAnswer(original) : null;
  // 봇의 안내 문구에 답장한 것은 전할 내용이 아니다.
  if (reply.from?.id === botId && !answer) return text;

  const quote = msg.quote?.text.trim();
  const content = quote || (answer?.body ?? original);
  const name = answer ? AI_NAME[answer.ai] : displayName(reply);
  if (!text) return content && (answer || reply.from?.id !== msg.from?.id) ? `${name}: ${content}` : content;
  if (answer && !quote) return `(${name}의 발언에 답장) ${text}`;
  return content ? `${text}\n\n(답장한 메시지) ${name}: ${content}` : text;
}
