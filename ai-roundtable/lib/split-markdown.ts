/**
 * 긴 답변을 받는 동안 새로 온 부분만 다시 그리도록 나눈다.
 * 줄 첫머리의 제목과 닫힌 코드 블록에서만 나눠 목록이나 표의 해석이 달라지지 않는다.
 */
export function splitMarkdown(text: string): string[] {
  // 참조 링크와 각주는 글 전체를 함께 읽어야 풀린다.
  if (/^ {0,3}\[[^\]\n]+\]:/m.test(text)) return [text];

  const parts: string[] = [];
  let start = 0;
  let fence = "";
  const cut = (at: number) => {
    if (at <= start || at >= text.length) return;
    parts.push(text.slice(start, at));
    start = at;
  };
  for (const match of text.matchAll(/^( {0,3})(`{3,}(?=[^`\n]*$)|~{3,})(.*)$|^#{1,6}[ \t]/gm)) {
    const [line, indent, mark, info] = match;
    if (!mark) {
      if (!fence) cut(match.index);
    } else if (!fence) {
      fence = mark;
    } else if (mark.startsWith(fence) && !info.trim()) {
      fence = "";
      // 들여 쓴 코드 블록은 목록 안에 있을 수 있어 나누지 않는다.
      if (!indent) cut(match.index + line.length + 1);
    }
  }
  parts.push(text.slice(start));
  return parts;
}
