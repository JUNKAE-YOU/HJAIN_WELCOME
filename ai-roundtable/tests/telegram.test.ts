import assert from "node:assert/strict";
import { test } from "node:test";
import type { Message as TelegramMessage } from "grammy/types";
import { Cooldown, isAllowed, parseAllowedIds, refusal } from "../telegram/access.ts";
import { answerParts } from "../telegram/answer.ts";
import { mentionsBot, parseCommand, parseDebate, parseRole, stripBotMention, withReply } from "../telegram/commands.ts";
import { MESSAGE_LIMIT, render, split, type Rich } from "../telegram/format.ts";
import { createRoom } from "../lib/storage.ts";
import { chooseSetting, parseSettings, settingsView } from "../telegram/settings.ts";
import type { Message } from "../lib/types.ts";

const spans = ({ text, entities }: Rich) =>
  entities.map((e) => [e.type, text.slice(e.offset, e.offset + e.length), ...(e.url ?? e.language ? [e.url ?? e.language] : [])]);

/** 텔레그램이 거부하거나 버리는 서식이 없는지 확인한다. */
function assertValid({ text, entities }: Rich) {
  assert.ok(text.isWellFormed());
  assert.ok(entities.length <= 100);
  for (const e of entities) {
    const end = e.offset + e.length;
    assert.ok(e.length > 0 && e.offset >= 0 && end <= text.length);
    for (const o of entities) {
      const oEnd = o.offset + o.length;
      if (o === e || o.offset >= end || oEnd <= e.offset) continue;
      assert.ok((o.offset >= e.offset && oEnd <= end) || (o.offset <= e.offset && oEnd >= end), "서식이 엇갈림");
      if (e.type === "pre" || e.type === "code") assert.equal(o.type, "blockquote", "코드에 겹친 서식");
    }
  }
}

test("허용 목록이 비어 있으면 아무도 쓸 수 없다", () => {
  const { ids, invalid } = parseAllowedIds(" 11, -1002 33\n@name,12a");
  assert.deepEqual([...ids], [11, -1002, 33]);
  assert.deepEqual(invalid, ["@name", "12a"]);
  assert.equal(isAllowed(ids, 11, -5), true, "허용된 사용자는 어디서나");
  assert.equal(isAllowed(ids, 99, -1002), true, "허용된 그룹은 누구나");
  assert.equal(isAllowed(ids, 99, 99), false);
  assert.equal(isAllowed(ids, undefined, -5), false);
  assert.equal(isAllowed(parseAllowedIds("").ids, 11, 11), false);
  assert.equal(isAllowed(parseAllowedIds(undefined).ids, 0, 0), false);
});

test("거절 안내에는 넣을 ID만 보이고, 같은 방에 되풀이하지 않는다", () => {
  assert.match(refusal(7, 7), /사용자 ID: `7`/);
  assert.doesNotMatch(refusal(7, 7), /채팅방 ID/);
  assert.match(refusal(7, -9), /채팅방 ID: `-9`/);
  assert.doesNotMatch(refusal(undefined, -9), /사용자 ID/);
  const cooldown = new Cooldown();
  assert.deepEqual([cooldown.ready("a", 100, 0), cooldown.ready("a", 100, 99), cooldown.ready("b", 100, 99), cooldown.ready("a", 100, 100)], [true, false, true, true]);
});

test("명령을 읽는다", () => {
  assert.deepEqual(parseCommand("/claude@My_Bot  질문\n둘째 줄"), { name: "claude", target: "my_bot", args: "질문\n둘째 줄" });
  assert.deepEqual(parseCommand("/STOP"), { name: "stop", target: undefined, args: "" });
  assert.equal(parseCommand("/usr/bin 설명해 줘"), null);
  assert.equal(parseCommand("그냥 /claude"), null);
  assert.deepEqual(parseDebate("4 주제"), { turns: 4, text: "주제" });
  assert.deepEqual(parseDebate("3턴 주제"), { turns: 3, text: "주제" });
  assert.deepEqual(parseDebate("2"), { turns: 2, text: "" });
  assert.deepEqual(parseDebate("2026 전략"), { text: "2026 전략" });
  assert.deepEqual(parseDebate("4차 산업"), { text: "4차 산업" });
  assert.ok("error" in parseDebate("9 주제"));
  assert.deepEqual(parseRole("제미나이 비평가\n입니다"), { ai: "gemini", role: "비평가\n입니다" });
  assert.deepEqual(parseRole("claude"), { ai: "claude", role: "" });
  assert.equal(parseRole("claudette 역할"), null);
});

test("봇 멘션을 알아보고 떼어 낸다", () => {
  assert.equal(mentionsBot("안녕 @My_bot야", "my_bot"), true);
  assert.equal(mentionsBot("@my_bot2 안녕", "my_bot"), false);
  assert.equal(stripBotMention("@my_bot @claude 답해 줘", "my_bot"), "@claude 답해 줘");
});

test("답장으로 부르면 답장한 메시지를 함께 넘긴다", () => {
  const from = (id: number, first_name: string) => ({ id, is_bot: false, first_name });
  const reply = (who: ReturnType<typeof from>, text: string, extra = {}) =>
    ({ from: from(1, "민수"), reply_to_message: { from: who, text, ...extra } }) as unknown as TelegramMessage;
  assert.equal(withReply(reply(from(2, "영희"), "원문"), "", 9), "영희: 원문");
  assert.equal(withReply(reply(from(1, "민수"), "내 글"), "", 9), "내 글");
  assert.equal(withReply(reply(from(2, "영희"), "원문"), "맞아?", 9), "맞아?\n\n(답장한 메시지) 영희: 원문");
  assert.equal(withReply(reply(from(9, "봇"), "🔷 Gemini · 2/4턴\n의견"), "왜?", 9), "(Gemini의 발언에 답장) 왜?");
  assert.equal(withReply(reply(from(9, "봇"), "🔷 Gemini\n의견"), "", 9), "Gemini: 의견");
  assert.equal(withReply(reply(from(9, "봇"), "", { forum_topic_created: {} }), "토픽 글", 9), "토픽 글");
  assert.match(withReply(reply(from(2, "[Claude]:"), "글"), "", 9), /^Claude: 글$/);
});

test("Markdown을 텔레그램 서식으로 바꾼다", () => {
  const cases: [string, string, unknown[]][] = [
    ["**주제(Topic)**는 *기울임* ~~취소~~", "주제(Topic)는 기울임 취소", [["bold", "주제(Topic)"], ["italic", "기울임"], ["strikethrough", "취소"]]],
    ["## 제목\n본문", "제목\n본문", [["bold", "제목"]]],
    ["**굵은 `코드`**", "굵은 코드", [["bold", "굵은 "], ["code", "코드"]]],
    ["[**가** 나](https://a.com)", "가 나", [["text_link", "가 나", "https://a.com"], ["bold", "가"]]],
    ["[나쁜 링크](javascript:1)", "나쁜 링크", []],
    ["- 하나\n  - 둘\n- [x] 셋", "• 하나\n    ◦ 둘\n☑ 셋", []],
    ["3. 셋\n4. 넷", "3. 셋\n4. 넷", []],
    ["> 인용\n> > 속", "인용\n\n속", [["blockquote", "인용\n\n속"]]],
    ["```js\nif (a < b) {}\n```", "if (a < b) {}", [["pre", "if (a < b) {}", "js"]]],
    ["1 < 2 && <b>글</b>", "1 < 2 && <b>글</b>", []],
  ];
  for (const [markdown, text, expected] of cases) {
    const rich = render(markdown);
    assert.equal(rich.text, text);
    assert.deepEqual(spans(rich), expected, markdown);
  }
});

test("좁은 표는 고정폭으로 맞추고 넓은 표는 행마다 풀어 쓴다", () => {
  const narrow = render("| 항목 | n |\n|---|---|\n| 가 | 1 |\n| abc | 2 |");
  assert.equal(narrow.text, "항목 | n\n-----+--\n가   | 1\nabc  | 2");
  assert.equal(narrow.entities[0].type, "pre");
  const wide = render("| 상황 | 지금 | 보완 |\n|---|---|---|\n| 비 오는 날 | 알림이 그대로 갑니다 | 실내 코스로 **바꿉니다** |");
  assert.equal(wide.text, "비 오는 날\n지금: 알림이 그대로 갑니다\n보완: 실내 코스로 바꿉니다");
  assert.deepEqual(spans(wide), [["bold", "비 오는 날"], ["bold", "바꿉니다"]]);
});

test("쓰다 만 Markdown도 어느 지점에서든 보낼 수 있다", () => {
  const markdown = "## 제목\n**굵게 `코드`** [링크](https://a.com) 😀\n\n| 가 | 나 |\n|---|---|\n| `1` | **2** |\n\n> 인용 *기울임*\n\n- 하나\n  ```py\n  print('😀')\n  ```\n";
  for (let i = 1; i <= markdown.length; i++) for (const part of split(render(markdown.slice(0, i)), 40)) assertValid(part);
});

test("긴 글을 한도 안에서 나누고 내용을 잃지 않는다", () => {
  const code = Array.from({ length: 60 }, (_, i) => `    x${i} = "😀"`).join("\n");
  const source = render(`소개 **문단** 😀\n\n${"가나다 ".repeat(100)}\n\n\`\`\`py\n${code}\n\`\`\`\n\n${"🙂".repeat(300)}`);
  const parts = split(source, 300);
  for (const part of parts) {
    assert.ok(part.text.length <= 300 && part.text.trim());
    assertValid(part);
  }
  assert.equal(parts.map((p) => p.text).join("").replace(/\s/g, ""), source.text.replace(/\s/g, ""));
  const pieces = parts.flatMap(spans).filter(([type]) => type === "pre");
  assert.ok(pieces.length > 1 && pieces.every(([, , language]) => language === "py"));
  assert.equal(pieces.map(([, text]) => text).join("\n"), code);
});

test("다음 메시지에 들어가는 코드 블록은 나누지 않는다", () => {
  const code = "    a\n\n    b\n".repeat(15).trimEnd();
  const parts = split(render(`${"설명 ".repeat(50)}\n\n\`\`\`\n${code}\n\`\`\`\n\n끝`), 240);
  assert.deepEqual(parts.flatMap(spans), [["pre", code]]);
});

test("서식이 아주 많으면 텔레그램이 적용하는 개수에 맞춰 나눈다", () => {
  const parts = split(render("`a` ".repeat(250)), MESSAGE_LIMIT);
  assert.ok(parts.length === 3 && parts.every((p) => p.entities.length <= 95));
  assert.equal(parts.reduce((sum, p) => sum + p.entities.length, 0), 250);
});

test("나뉜 메시지마다 누구의 말인지 표시한다", () => {
  const message: Message = { id: "1", speaker: "gemini", text: "가 ".repeat(3000), createdAt: 0, status: "stopped", turn: { kind: "debate", index: 2, total: 4 } };
  const parts = answerParts(message);
  assert.deepEqual(parts.map((p) => p.text.split("\n")[0]), ["🔷 Gemini · 2/4턴", "🔷 Gemini · 2/4턴 · 이어서"]);
  assert.ok(parts.every((p) => p.text.length <= MESSAGE_LIMIT));
  assert.match(parts[1].text, /여기서 중지했습니다\.$/);
  assert.equal(answerParts({ ...message, text: "", status: "error", error: "키가 없습니다." })[0].text, "🔷 Gemini · 2/4턴\n키가 없습니다.");
});

test("설정 버튼은 목록 안의 값만 바꾼다", () => {
  const room = createRoom();
  for (const bad of ["set:turns:9", "set:turns:-1", "set:turns:1.5", "set:turns:x", "set:없음", "set:constructor", "set:turns:1:2", "other"])
    assert.equal(parseSettings(bad), null, bad);
  assert.deepEqual(parseSettings("set:order:2"), { menu: "order", choice: 2 });
  chooseSetting(room, "order", 2);
  chooseSetting(room, "preset", 1);
  chooseSetting(room, "turns", 0);
  assert.deepEqual([room.replyOrder, room.debateTurns], ["parallel", 2]);
  assert.match(settingsView(room, {}).content.text, /역할 조합: 기획자 vs 비평가/);
  room.ai.claude.model = "사라진-모델";
  assert.match(settingsView(room, {}).content.text, /사라진-모델 \(목록에 없음\)/);
  const { keyboard } = settingsView(room, { menu: "turns" });
  assert.equal(keyboard?.inline_keyboard[0][0].text, "✓ 2턴");
  // 텔레그램의 버튼 데이터 한도
  assert.ok(keyboard?.inline_keyboard.flat().every((b) => "callback_data" in b && Buffer.byteLength(b.callback_data) <= 64));
});
