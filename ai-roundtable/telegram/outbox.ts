import { GrammyError, HttpError, type Api } from "grammy";
import type { InlineKeyboardMarkup } from "grammy/types";
import { setTimeout as sleep } from "node:timers/promises";
import { MESSAGE_LIMIT, split, toApiEntities, type Rich } from "./format.ts";
import { log } from "./log.ts";

/** 대화가 오가는 자리. 토픽이 있는 그룹에서는 토픽마다 다른 방이 된다. */
export interface Place {
  chatId: number;
  threadId?: number;
}

export const placeKey = ({ chatId, threadId }: Place) => (threadId ? `${chatId}_${threadId}` : String(chatId));

/** 인터넷이 이만큼 연달아 실패하면(약 5분) 전송을 포기한다. */
const MAX_NETWORK_FAILURES = 14;

/** later: 잠시 뒤 다시, same: 이미 같은 내용, gone: 고칠 메시지가 없음, rejected: 내용 거부, dead: 이 방에 보낼 수 없음 */
export type Failure = "later" | "same" | "gone" | "rejected" | "dead";
type Result<T> = { ok: true; value: T } | { ok: false; failure: Failure };

/**
 * 텔레그램의 전송 한도(1:1은 초당 1건, 그룹은 분당 20건)를 채팅별로 지킨다.
 * 같은 그룹의 토픽들과 동시에 답하는 두 AI가 한도를 나눠 쓴다.
 */
export class Pacer {
  #capacity = 3;
  #interval: number;
  #tokens = this.#capacity;
  #updated = Date.now();
  #pausedUntil = 0;
  #waiting: { reserve: () => number }[] = [];
  failures = 0;

  constructor(isGroup: boolean) {
    this.#interval = isGroup ? 3500 : 1000;
  }

  #refill() {
    const now = Date.now();
    this.#tokens = Math.min(this.#capacity, this.#tokens + (now - this.#updated) / this.#interval);
    this.#updated = now;
  }

  get paused() {
    return this.#pausedUntil > Date.now();
  }

  get idle() {
    this.#refill();
    return !this.paused && this.#waiting.length === 0 && this.#tokens >= this.#capacity;
  }

  pause(ms: number) {
    this.#pausedUntil = Math.max(this.#pausedUntil, Date.now() + ms);
  }

  /**
   * reserve만큼 여유가 있을 때만 보낸다. 쓰는 중인 화면 갱신이 완성된 답변이나 안내를 밀어내지 않게 한다.
   * 급한 정도가 같으면 먼저 온 순서를 지켜, 동시에 답하는 두 AI의 화면이 번갈아 갱신된다.
   */
  async take(reserve: () => number) {
    const me = { reserve };
    this.#waiting.push(me);
    for (;;) {
      this.#refill();
      const missing = 1 + reserve() - this.#tokens;
      const behind = this.#waiting.slice(0, this.#waiting.indexOf(me)).some((other) => other.reserve() <= reserve());
      if (missing <= 0 && !this.paused && !behind) break;
      const wait = Math.max(missing * this.#interval, this.#pausedUntil - Date.now());
      // 기다리는 동안 답변이 완성되면 곧바로 보낼 수 있게 짧게 끊어 확인한다.
      await sleep(Math.min(Math.max(wait, 20), 200));
    }
    this.#waiting.splice(this.#waiting.indexOf(me), 1);
    this.#tokens -= 1;
  }
}

export class Outbox {
  readonly api: Api;
  #pacers = new Map<number, Pacer>();

  constructor(api: Api) {
    this.api = api;
  }

  pacer(chatId: number): Pacer {
    let pacer = this.#pacers.get(chatId);
    if (!pacer) {
      if (this.#pacers.size >= 1000) for (const [id, p] of this.#pacers) if (p.idle) this.#pacers.delete(id);
      this.#pacers.set(chatId, (pacer = new Pacer(chatId < 0)));
    }
    return pacer;
  }

  /** 한도를 지키며 한 번 보내 보고, 실패하면 어떻게 이어 가야 하는지 돌려준다. */
  async attempt<T>(chatId: number, call: () => Promise<T>, reserve = () => 0): Promise<Result<T>> {
    const pacer = this.pacer(chatId);
    await pacer.take(reserve);
    try {
      const value = await call();
      pacer.failures = 0;
      return { ok: true, value };
    } catch (error) {
      return { ok: false, failure: this.#classify(error, pacer) };
    }
  }

  #classify(error: unknown, pacer: Pacer): Failure {
    if (error instanceof HttpError || (error instanceof GrammyError && error.error_code >= 500)) {
      if (++pacer.failures > MAX_NETWORK_FAILURES) {
        pacer.failures = 0;
        log("전송 포기", error);
        return "dead";
      }
      pacer.pause(Math.min(30_000, 250 * 2 ** pacer.failures));
      return "later";
    }
    if (!(error instanceof GrammyError)) throw error;
    const { error_code: code, description, parameters } = error;
    if (code === 429) {
      pacer.pause((parameters.retry_after ?? 5) * 1000 + 100);
      return "later";
    }
    if (/message is not modified/i.test(description)) return "same";
    if (/message to edit not found|message can't be edited|MESSAGE_ID_INVALID/i.test(description)) return "gone";
    log("전송 실패", error);
    const closed = /chat not found|not enough rights|have no rights|thread not found|TOPIC_|CHAT_WRITE_FORBIDDEN|CHAT_RESTRICTED|upgraded to a supergroup|deactivated/i;
    return code === 403 || closed.test(description) ? "dead" : "rejected";
  }

  /** 성공하거나 더 해 볼 수 없을 때까지 보낸다. 서식이 거부되면 서식 없이 다시 보낸다. */
  async #persist<T>(chatId: number, call: (bare: boolean) => Promise<T>): Promise<T | undefined> {
    let bare = false;
    for (;;) {
      const result = await this.attempt(chatId, () => call(bare));
      if (result.ok) return result.value;
      if (result.failure === "rejected" && !bare) bare = true;
      else if (result.failure !== "later") return undefined;
    }
  }

  sendPart(place: Place, part: Rich, keyboard?: InlineKeyboardMarkup, options: { silent?: boolean; replyTo?: number } = {}) {
    return this.api.sendMessage(place.chatId, part.text, {
      message_thread_id: place.threadId,
      entities: toApiEntities(part.entities),
      link_preview_options: { is_disabled: true },
      disable_notification: options.silent,
      reply_parameters: options.replyTo ? { message_id: options.replyTo, allow_sending_without_reply: true } : undefined,
      reply_markup: keyboard,
    });
  }

  editPart(place: Place, messageId: number, part: Rich, keyboard?: InlineKeyboardMarkup) {
    return this.api.editMessageText(place.chatId, messageId, part.text, {
      entities: toApiEntities(part.entities),
      link_preview_options: { is_disabled: true },
      reply_markup: keyboard,
    });
  }

  /** 봇의 안내 문구를 보낸다. */
  async say(place: Place, content: Rich, options: { keyboard?: InlineKeyboardMarkup; replyTo?: number } = {}): Promise<void> {
    for (const part of split(content, MESSAGE_LIMIT))
      await this.#persist(place.chatId, (bare) =>
        this.sendPart(place, bare ? { ...part, entities: [] } : part, options.keyboard, { replyTo: options.replyTo }),
      );
  }

  /** 버튼을 누른 메시지를 제자리에서 고친다. 연달아 눌러도 마지막 상태가 보이도록 보낼 때 내용을 만든다. */
  async edit(place: Place, messageId: number, view: () => { content: Rich; keyboard?: InlineKeyboardMarkup }): Promise<void> {
    await this.#persist(place.chatId, (bare) => {
      const { content, keyboard } = view();
      return this.editPart(place, messageId, bare ? { ...content, entities: [] } : content, keyboard);
    });
  }

  async file(place: Place, document: Parameters<Api["sendDocument"]>[1], replyTo?: number): Promise<void> {
    await this.#persist(place.chatId, () =>
      this.api.sendDocument(place.chatId, document, {
        message_thread_id: place.threadId,
        reply_parameters: replyTo ? { message_id: replyTo, allow_sending_without_reply: true } : undefined,
      }),
    );
  }

  /** "입력 중" 표시. 놓쳐도 되는 신호라 실패는 무시한다. */
  typing(place: Place) {
    if (this.pacer(place.chatId).paused) return;
    this.api.sendChatAction(place.chatId, "typing", { message_thread_id: place.threadId }).catch(() => {});
  }
}
