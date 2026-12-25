import { randomBytes } from "node:crypto";
import { toTranscript } from "../lib/context.ts";
import { runPlan, type Plan, type Step, type StepOutcome } from "../lib/orchestrator.ts";
import { ReplyError, hasKey, resolveModel, streamReply } from "../lib/reply.ts";
import type { ChatRequest, Message, Room } from "../lib/types.ts";
import { answerParts } from "./answer.ts";
import { Live } from "./live.ts";
import { log } from "./log.ts";
import { placeKey, type Outbox, type Place } from "./outbox.ts";
import type { Rooms } from "./rooms.ts";

/** 텔레그램의 "입력 중" 표시는 5초면 사라진다. */
const TYPING_INTERVAL = 4500;

export interface Run {
  id: string;
  controller: AbortController;
  done: Promise<void>;
}

export const stopKeyboard = (runId: string) => ({ inline_keyboard: [[{ text: "중지", callback_data: `stop:${runId}` }]] });

export class Runner {
  #rooms: Rooms;
  #out: Outbox;
  #runs = new Map<string, Run>();
  /** 중지한 뒤 마지막 화면을 보내는 작업. 다음 메시지를 막지 않도록 따로 두고, 종료할 때만 기다린다. */
  #closing = new Set<Promise<void>>();
  /** 키가 없다고 이미 알린 방과 AI */
  #warned = new Set<string>();

  constructor(rooms: Rooms, out: Outbox) {
    this.#rooms = rooms;
    this.#out = out;
  }

  current(place: Place): Run | undefined {
    return this.#runs.get(placeKey(place));
  }

  start(place: Place, plan: Plan) {
    const key = placeKey(place);
    const run: Run = { id: randomBytes(6).toString("hex"), controller: new AbortController(), done: Promise.resolve() };
    this.#runs.set(key, run);
    run.done = this.#execute(place, plan, run)
      .catch((error) => log("답변 처리 오류", error))
      .finally(() => {
        if (this.#runs.get(key) === run) this.#runs.delete(key);
      });
  }

  /** 받던 연결을 바로 끊고 남은 차례를 시작하지 않는다. 진행 중인 답변이 없으면 false */
  stop(place: Place, runId?: string): boolean {
    const run = this.current(place);
    if (!run || run.controller.signal.aborted || (runId && run.id !== runId)) return false;
    run.controller.abort();
    return true;
  }

  async stopAll() {
    const runs = [...this.#runs.values()];
    for (const run of runs) run.controller.abort();
    await Promise.all(runs.map((run) => run.done));
    await Promise.all(this.#closing);
  }

  async #execute(place: Place, plan: Plan, run: Run) {
    // /new로 방이 바뀌어도 이 답변은 시작할 때의 대화에 남는다.
    const room = this.#rooms.get(place);
    // 토론은 둘 다 답할 수 있어야 하므로 한쪽 답변을 받느라 비용을 쓰기 전에 확인한다.
    const blocked = plan.steps[0].turn.kind === "debate" ? plan.steps.find((s) => this.#problem(room, s)) : undefined;
    if (blocked) return this.#report(place, room, blocked);
    await runPlan(plan, (step) => this.#step(place, room, step, run, plan), run.controller.signal);
  }

  /** 키가 없거나 고른 모델이 목록에 없으면 안내 문구 */
  #problem(room: Room, step: Step): string | undefined {
    try {
      resolveModel(step.ai, room.ai[step.ai].model);
    } catch (error) {
      if (error instanceof ReplyError) return error.message;
      throw error;
    }
  }

  async #report(place: Place, room: Room, step: Step) {
    const message = this.#message(step, room.ai[step.ai].model);
    message.status = "error";
    message.error = this.#problem(room, step);
    await this.#out.say(place, answerParts(message)[0]);
  }

  #message(step: Step, model: string): Message {
    return {
      id: crypto.randomUUID(),
      speaker: step.ai,
      text: "",
      createdAt: Date.now(),
      status: "streaming",
      model,
      turn: step.turn,
    };
  }

  /** 한 AI의 한 차례 */
  async #step(place: Place, room: Room, step: Step, run: Run, plan: Plan): Promise<StepOutcome> {
    const { signal } = run.controller;
    if (this.#problem(room, step)) {
      // 키를 하나만 넣고 쓰는 사람에게 질문마다 같은 안내를 되풀이하지 않는다.
      const id = `${placeKey(place)}:${step.ai}`;
      const known = !hasKey(step.ai) && plan.steps.length > 1 && this.#warned.has(id);
      if (!hasKey(step.ai)) this.#warned.add(id);
      if (!known) await this.#report(place, room, step);
      return "error";
    }

    const { model, systemPrompt } = room.ai[step.ai];
    // 동시에 답할 때 상대의 이번 답변이 섞이지 않도록 기다리는 일이 생기기 전에 맥락을 정한다.
    const request: ChatRequest = { model, systemPrompt, transcript: toTranscript(room.messages), turn: step.turn };
    const message = this.#message(step, resolveModel(step.ai, model));
    room.messages.push(message);

    const view = () => ({
      parts: answerParts(message),
      keyboard: message.status === "streaming" && !signal.aborted ? stopKeyboard(run.id) : undefined,
    });
    // 봇이 쫓겨난 방처럼 답변을 보낼 수 없으면 비용이 더 들지 않게 멈춘다.
    const live = new Live(this.#out, place, view, () => run.controller.abort());
    const save = () => this.#rooms.get(place) === room && this.#rooms.saveSoon(place);

    let lastText = 0;
    const typing = setInterval(() => {
      if (Date.now() - lastText >= TYPING_INTERVAL) this.#out.typing(place);
    }, TYPING_INTERVAL);
    this.#out.typing(place);

    try {
      const notice = await receive(step, request, signal, (delta) => {
        message.text += delta;
        lastText = Date.now();
        live.touch();
        save();
      });
      message.status = message.text.trim() ? "done" : "error";
      if (message.status === "done") message.notice = notice;
      else message.error = notice ?? "빈 답변이 돌아왔습니다. 다시 시도하세요.";
    } catch (error) {
      if (signal.aborted) message.status = "stopped";
      else {
        message.status = "error";
        message.error = error instanceof ReplyError ? error.message : "봇에서 오류가 났습니다. 다시 시도하세요.";
        log(`${step.ai} 답변 실패`, error instanceof ReplyError ? error.cause : error);
      }
    } finally {
      clearInterval(typing);
    }

    if (message.status === "stopped" && !message.text.trim()) room.messages.splice(room.messages.indexOf(message), 1);
    room.updatedAt = Date.now();
    if (this.#rooms.get(place) === room) this.#rooms.save(place);

    const sent = live.finish();
    if (message.status === "stopped") {
      this.#closing.add(sent);
      void sent.finally(() => this.#closing.delete(sent));
      return "stopped";
    }
    // 다음 AI의 메시지가 이 답변의 뒷부분보다 먼저 나가지 않게 기다린다.
    await sent;
    return message.status === "done" ? "done" : "error";
  }
}

/** 답변 조각을 받는다. 중지하면 AI 서버가 응답하지 않더라도 바로 끝난다. */
async function receive(step: Step, request: ChatRequest, signal: AbortSignal, onDelta: (text: string) => void) {
  const waiting = new AbortController();
  const aborted = new Promise<never>((_, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true, signal: waiting.signal });
  });
  aborted.catch(() => {});
  const chunks = streamReply(step.ai, request, signal);
  try {
    for (;;) {
      const next = await Promise.race([chunks.next(), aborted]);
      if (next.done) return next.value;
      onDelta(next.value);
    }
  } finally {
    waiting.abort();
  }
}
