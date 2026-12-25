/** 쉼표나 공백으로 나눈 사용자·그룹 채팅 ID. 숫자가 아닌 값은 따로 돌려준다. */
export function parseAllowedIds(raw: string | undefined): { ids: Set<number>; invalid: string[] } {
  const items = (raw ?? "").split(/[\s,]+/).filter(Boolean);
  const isId = (item: string) => /^-?\d+$/.test(item);
  return { ids: new Set(items.filter(isId).map(Number)), invalid: items.filter((item) => !isId(item)) };
}

/** 허용된 사용자는 어디서나, 허용된 그룹에서는 누구나 쓸 수 있다. 목록이 비어 있으면 아무도 쓸 수 없다. */
export const isAllowed = (ids: Set<number>, userId: number | undefined, chatId: number): boolean =>
  ids.has(chatId) || (userId !== undefined && ids.has(userId));

export function refusal(userId: number | undefined, chatId: number): string {
  const lines = ["허용된 사용자만 쓸 수 있는 봇입니다.", ""];
  if (userId !== undefined) lines.push(`사용자 ID: \`${userId}\``);
  if (chatId !== userId) lines.push(`이 채팅방 ID: \`${chatId}\``);
  lines.push(
    "",
    "봇 주인이라면 `.env.local`의 `TELEGRAM_ALLOWED_IDS`에 이 번호를 넣고 봇을 다시 시작하세요." +
      (chatId !== userId ? " 채팅방 ID를 넣으면 이 방의 모두가 쓸 수 있습니다." : ""),
  );
  return lines.join("\n");
}

/** 같은 안내를 짧은 시간에 되풀이하지 않게 한다. */
export class Cooldown {
  #until = new Map<string, number>();

  ready(key: string, ms: number, now = Date.now()): boolean {
    if ((this.#until.get(key) ?? 0) > now) return false;
    // 모르는 사람이 계속 말을 걸어도 기록이 끝없이 늘지 않게 지난 것을 지운다.
    if (this.#until.size >= 1000) for (const [k, until] of this.#until) if (until <= now) this.#until.delete(k);
    this.#until.set(key, now + ms);
    return true;
  }
}
