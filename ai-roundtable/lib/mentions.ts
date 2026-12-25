import type { AiId } from "./types.ts";

export interface MentionOption {
  token: string;
  label: string;
  hint: string;
  aliases: string[];
}

export const MENTIONS: MentionOption[] = [
  { token: "claude", label: "Claude", hint: "Claude만 답변", aliases: ["클로드"] },
  { token: "gemini", label: "Gemini", hint: "Gemini만 답변", aliases: ["제미나이"] },
  { token: "all", label: "모두", hint: "둘 다 답변", aliases: ["모두"] },
];

/** 언급된 순서대로 AI를 돌려준다. 멘션이 없으면 빈 배열. 이메일 주소의 @는 무시한다. */
export function parseMentions(text: string): AiId[] {
  const found: AiId[] = [];
  const pattern = /(?<![a-z0-9._%+-])@(claude|클로드|gemini|제미나이|all|모두)(?![a-z0-9_])/gi;
  for (const match of text.matchAll(pattern)) {
    const word = match[1].toLowerCase();
    const option = MENTIONS.find((m) => m.token === word || m.aliases.includes(word));
    if (option?.token === "all") return ["claude", "gemini"];
    const id = option?.token as AiId;
    if (!found.includes(id)) found.push(id);
  }
  return found;
}

/** 커서 바로 앞에서 입력 중인 멘션을 찾는다. */
export function findMentionQuery(text: string, caret: number) {
  const match = /(?:^|[^a-z0-9._%+-])@([a-z가-힣]*)$/i.exec(text.slice(0, caret));
  if (!match) return null;
  const query = match[1].toLowerCase();
  const options = MENTIONS.filter((m) =>
    [m.token, ...m.aliases].some((name) => name.startsWith(query)),
  );
  return options.length > 0 ? { start: caret - query.length - 1, options } : null;
}
