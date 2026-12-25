import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPrompt, createLabelStripper, toTranscript } from "../lib/context.ts";
import { exportFilename } from "../lib/export.ts";
import { findMentionQuery, parseMentions } from "../lib/mentions.ts";
import { parseModelList } from "../lib/models.ts";
import { planReplies, planRetry, runPlan, type Step } from "../lib/orchestrator.ts";
import { splitMarkdown } from "../lib/split-markdown.ts";
import { reviveRoom, titleFrom } from "../lib/storage.ts";
import type { Message } from "../lib/types.ts";

const base = { mode: "reply", replyOrder: "claude-first", debateTurns: 4 } as const;
const who = (steps: Step[]) => steps.map((s) => s.ai);

test("멘션은 한글 조사와 붙어도 인식하고 이메일은 무시한다", () => {
  assert.deepEqual(parseMentions("@claude야 정리해 줘"), ["claude"]);
  assert.deepEqual(parseMentions("안녕@제미나이 의견은?"), ["gemini"]);
  assert.deepEqual(parseMentions("@gemini 다음 @Claude"), ["gemini", "claude"]);
  assert.deepEqual(parseMentions("@gemini @all"), ["claude", "gemini"]);
  assert.deepEqual(parseMentions("me@claude.com, @claudette"), []);
});

test("멘션 자동완성은 커서 앞의 @만 본다", () => {
  assert.equal(findMentionQuery("안녕 @", 4)?.options.length, 3);
  assert.deepEqual(findMentionQuery("@ge", 3)?.options.map((o) => o.token), ["gemini"]);
  assert.equal(findMentionQuery("@claude ", 8), null);
  assert.equal(findMentionQuery("a@", 2), null);
});

test("호출 모드별로 순서를 정한다", () => {
  assert.deepEqual(who(planReplies("@gemini 답해", base).steps), ["gemini"]);
  assert.deepEqual(planReplies("질문", base).steps.map((s) => s.turn.kind), ["opening", "followup"]);
  assert.deepEqual(who(planReplies("질문", { ...base, replyOrder: "gemini-first" }).steps), ["gemini", "claude"]);
  assert.equal(planReplies("@all 질문", { ...base, replyOrder: "parallel" }).parallel, true);
  assert.deepEqual(who(planReplies("@gemini 먼저", { ...base, mode: "debate" }).steps), ["gemini", "claude", "gemini", "claude"]);
});

test("토론은 오류나 중지에서 멈추고, 순차 답변은 한쪽이 실패해도 이어진다", async () => {
  const run = async (mode: "reply" | "debate", outcome: "error" | "done", abortAfter = Infinity) => {
    const controller = new AbortController();
    let calls = 0;
    await runPlan(planReplies("x", { ...base, mode }), async () => {
      if (++calls >= abortAfter) controller.abort();
      return outcome;
    }, controller.signal);
    return calls;
  };
  assert.equal(await run("debate", "error"), 1);
  assert.equal(await run("debate", "done"), 4);
  assert.equal(await run("debate", "done", 2), 2);
  assert.equal(await run("reply", "error"), 2);
});

test("끊긴 토론은 그 차례부터 이어 가고, 지난 답변은 그것만 다시 받는다", () => {
  const turn = { kind: "debate", index: 3, total: 5 } as const;
  const resumed = planRetry("gemini", turn, true).steps;
  assert.deepEqual(who(resumed), ["gemini", "claude", "gemini"]);
  assert.deepEqual(resumed.map((s) => s.turn.kind === "debate" && s.turn.index), [3, 4, 5]);
  assert.deepEqual(planRetry("gemini", turn, false).steps, [{ ai: "gemini", turn }]);
  assert.deepEqual(planRetry("claude", undefined, true).steps, [{ ai: "claude", turn: { kind: "direct" } }]);
});

test("맥락에 발언자를 표시하고 빈 답변은 뺀다", () => {
  const msg = (speaker: Message["speaker"], text: string, status: Message["status"] = "done"): Message => ({ id: text, speaker, text, status, createdAt: 0 });
  const transcript = toTranscript([msg("user", "과제"), msg("claude", "초안", "stopped"), msg("gemini", "", "error"), msg("gemini", "쓰는 중", "streaming")]);
  const prompt = buildPrompt("gemini", "비평가", transcript, { kind: "debate", index: 2, total: 2 });
  assert.deepEqual(prompt.history, ["[User]: 과제", "[Claude]: 초안\n(이 발언은 중간에 끊겼습니다)"]);
  assert.match(prompt.system, /당신은 Gemini입니다/);
  assert.match(prompt.system, /비평가/);
  assert.match(prompt.directive, /최종 결과물/);
});

test("답변 앞에 붙은 이름표만 떼어 낸다", () => {
  const strip = (chunks: string[]) => {
    const s = createLabelStripper("claude");
    return chunks.map((c) => s.push(c)).join("") + s.flush();
  };
  assert.equal(strip(["[Cla", "ude]", ": ", "안녕"]), "안녕");
  assert.equal(strip(["[링크", "](x)"]), "[링크](x)");
  assert.equal(strip(["[C"]), "[C");
  assert.equal(strip(["안녕 ", "[Claude]: 인용"]), "안녕 [Claude]: 인용");
});

test("모델 목록과 파일 이름을 정리한다", () => {
  assert.deepEqual(parseModelList("a|에이, b ,a|중복,"), [{ id: "a", label: "에이" }, { id: "b", label: "b" }]);
  assert.equal(exportFilename('a/b: "c"?'), "a b c .md".replace(" .md", ".md"));
  assert.equal(exportFilename("///"), "대화.md");
});

test("첫 메시지로 읽기 좋은 방 이름을 만든다", () => {
  assert.equal(titleFrom("@claude CSV 정리해 줘\n둘째 줄"), "CSV 정리해 줘");
  assert.equal(titleFrom("직장인 대상 점심 산책 모임 앱의 첫 버전에 넣을 기능 3가지를 정해 줘"), "직장인 대상 점심 산책 모임 앱의 첫 버전에 넣을 기능");
  assert.equal(titleFrom("가".repeat(40)), "가".repeat(30));
  assert.equal(titleFrom("@gemini"), "@gemini");
});

test("저장된 방이 일부 깨졌어도 읽을 수 있는 글은 살린다", () => {
  const ok = { id: "1", speaker: "user", text: "질문", createdAt: 1, status: "done" };
  const cut = { id: "2", speaker: "claude", text: "받은 데까지", createdAt: 2, status: "streaming" };
  const room = reviveRoom(JSON.stringify({ id: "r", title: 3, mode: "?", debateTurns: 99, messages: [null, ok, { id: "x" }, cut, { ...cut, id: "3", text: "" }] }));
  assert.deepEqual(room?.messages.map((m) => [m.text, m.status]), [["질문", "done"], ["받은 데까지", "stopped"]]);
  assert.deepEqual([room?.title, room?.mode, room?.debateTurns], ["새 과제", "reply", 6]);
  for (const raw of ["{깨짐", "null", "[]", '{"id":1,"messages":[]}']) assert.equal(reviveRoom(raw), null);
});

test("마크다운은 뜻이 달라지지 않는 곳에서만 나눈다", () => {
  const split = (text: string) => {
    const parts = splitMarkdown(text);
    assert.equal(parts.join(""), text);
    return parts.length;
  };
  assert.equal(split("글\n# 제목\n글\n## 제목\n글"), 3);
  assert.equal(split("```py\n# 주석\n```\n글"), 2);
  assert.equal(split("```py\n# 닫히지 않은 코드"), 1);
  assert.equal(split("1. 항목\n   ```\n   코드\n   ```\n2. 항목"), 1);
  assert.equal(split("[글][1]\n# 제목\n[1]: https://a.b"), 1);
});
