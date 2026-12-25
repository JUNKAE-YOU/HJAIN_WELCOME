import type { InlineKeyboardMarkup } from "grammy/types";
import type { Rich } from "./format.ts";
import { log } from "./log.ts";
import type { Failure, Outbox, Place } from "./outbox.ts";

export interface View {
  parts: Rich[];
  /** 마지막 메시지에만 붙는다. */
  keyboard?: InlineKeyboardMarkup;
}

interface Sent {
  id: number;
  /** 화면에 떠 있는 내용. 달라진 메시지만 고치려고 비교한다. */
  shown: string;
}

type Change =
  | { kind: "put"; index: number; part: Rich; keyboard?: InlineKeyboardMarkup; content: string }
  | { kind: "remove"; id: number };

/**
 * 쓰는 동안 계속 바뀌는 답변 하나. 바뀔 때마다 보내지 않고, 한도가 허락할 때 그 순간의 최신 내용으로 맞춘다.
 * 중간 갱신을 몇 번 건너뛰거나 실패해도 끝날 때는 모든 메시지가 최종 내용과 같아진다.
 * sendMessageDraft는 1:1 대화에서만 쓸 수 있어, 그룹에서도 되는 메시지 편집 한 가지로 처리한다.
 */
export class Live {
  #out: Outbox;
  #place: Place;
  #view: () => View;
  #onDead: () => void;
  /** 마지막으로 만든 화면. 내용이 바뀌면 null이 된다. */
  #current: View | null = null;
  #sent: Sent[] = [];
  /** 텔레그램이 서식을 거부해 글자만 보내야 하는 내용 */
  #bare = new Set<string>();
  #final = false;
  #wake = () => {};
  #done: Promise<void>;

  constructor(out: Outbox, place: Place, view: () => View, onDead: () => void) {
    this.#out = out;
    this.#place = place;
    this.#view = view;
    this.#onDead = onDead;
    this.#done = this.#pump().catch((error) => {
      log("답변 전송 오류", error);
      onDead();
    });
  }

  /** 내용이 바뀌었음을 알린다. */
  touch() {
    this.#current = null;
    this.#wake();
  }

  /** 최종 내용이 모두 전송될 때까지 기다린다. */
  finish(): Promise<void> {
    this.#final = true;
    this.touch();
    return this.#done;
  }

  async #pump() {
    for (;;) {
      if (this.#current && !this.#nextChange()) {
        if (this.#final) return;
        await new Promise<void>((resolve) => (this.#wake = resolve));
        continue;
      }
      let change: Change | null = null;
      const result = await this.#out.attempt(
        this.#place.chatId,
        async () => {
          // 차례를 기다리는 동안 늘어난 글까지 담도록 보내기 직전에 화면을 만든다.
          change = this.#nextChange();
          if (change) await this.#apply(change);
        },
        () => (this.#final || this.#sent.length === 0 ? 0 : 1),
      );
      if (!result.ok && result.failure === "dead") return this.#onDead();
      if (!result.ok && change) this.#recover(change, result.failure);
    }
  }

  /** 화면과 다른 메시지를 하나만 맞춘다. 남은 차이는 다음 차례에 맞춘다. */
  async #apply(change: Change) {
    if (change.kind === "remove") {
      await this.#out.api.deleteMessage(this.#place.chatId, change.id);
      this.#sent.pop();
      return;
    }
    const { index, keyboard, content } = change;
    const part = this.#bare.has(content) ? { ...change.part, entities: [] } : change.part;
    const known = this.#sent[index];
    if (known) await this.#out.editPart(this.#place, known.id, part, keyboard);
    const id = known?.id ?? (await this.#out.sendPart(this.#place, part, keyboard, { silent: index > 0 })).message_id;
    this.#sent[index] = { id, shown: content };
  }

  #recover(change: Change, failure: Failure) {
    if (failure === "later") return;
    if (change.kind === "remove") {
      this.#sent.pop();
      return;
    }
    const { index, content } = change;
    const known = this.#sent[index];
    if (failure === "same" && known) known.shown = content;
    // 사용자가 지운 메시지는 새로 보낸다.
    else if (failure === "gone") delete this.#sent[index];
    else if (!this.#bare.has(content)) this.#bare.add(content);
    // 글자만 보내도 거부되면 되풀이하지 않는다. 답변은 저장되어 있어 /export로 받을 수 있다.
    else this.#sent[index] = { id: known?.id ?? 0, shown: content };
  }

  #nextChange(): Change | null {
    this.#current ??= this.#view();
    const { parts, keyboard } = this.#current;
    for (const [index, part] of parts.entries()) {
      const markup = index === parts.length - 1 ? keyboard : undefined;
      const content = JSON.stringify([part, markup]);
      if (this.#sent[index]?.shown !== content) return { kind: "put", index, part, keyboard: markup, content };
    }
    const extra = this.#sent.length > parts.length ? this.#sent.at(-1) : undefined;
    return extra ? { kind: "remove", id: extra.id } : null;
  }
}
