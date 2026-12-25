import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_TITLE, createRoom, reviveRoom } from "../lib/storage.ts";
import type { Message, Room } from "../lib/types.ts";
import { log } from "./log.ts";
import { placeKey, type Place } from "./outbox.ts";

const SAVE_DELAY = 1000;

/** 채팅방마다 JSON 파일 하나로 저장한다. */
export class Rooms {
  #dir: string;
  #rooms = new Map<string, Room>();
  #timers = new Map<string, NodeJS.Timeout>();

  constructor(dir: string) {
    this.#dir = dir;
  }

  #file(key: string) {
    return join(this.#dir, `${key}.json`);
  }

  get(place: Place): Room {
    const key = placeKey(place);
    let room = this.#rooms.get(key);
    if (!room) this.#rooms.set(key, (room = this.#load(key) ?? createRoom()));
    return room;
  }

  #load(key: string): Room | null {
    const file = this.#file(key);
    let raw: string;
    try {
      raw = readFileSync(file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") log(`${key}.json을 읽지 못해 새 대화로 시작합니다`);
      return null;
    }
    const room = reviveRoom(raw);
    if (room) return room;
    // 새 대화가 덮어쓰기 전에 원본을 옆에 남긴다.
    try {
      renameSync(file, `${file}.broken`);
    } catch {
      // 이름을 바꾸지 못해도 새 대화는 시작할 수 있다.
    }
    log(`${key}.json이 깨져 새 대화로 시작합니다. 원본은 ${key}.json.broken에 남겼습니다`);
    return null;
  }

  /** 대화만 비우고 설정은 유지한다. */
  reset(place: Place): Room {
    const { replyOrder, debateTurns, ai } = this.get(place);
    const room = { ...createRoom(), replyOrder, debateTurns, ai };
    this.#rooms.set(placeKey(place), room);
    this.save(place);
    return room;
  }

  addUserMessage(place: Place, text: string, title: string) {
    const room = this.get(place);
    const now = Date.now();
    const message: Message = { id: crypto.randomUUID(), speaker: "user", text, createdAt: now, status: "done" };
    if (room.messages.length === 0 && room.title === DEFAULT_TITLE)
      room.title = [...title.replace(/\s+/g, " ").trim()].slice(0, 30).join("") || DEFAULT_TITLE;
    room.messages.push(message);
    room.updatedAt = now;
    this.save(place);
  }

  /** 임시 파일에 쓴 뒤 이름을 바꿔, 쓰는 도중 꺼져도 이전 내용이 깨지지 않게 한다. */
  save(place: Place) {
    const key = placeKey(place);
    clearTimeout(this.#timers.get(key));
    this.#timers.delete(key);
    const file = this.#file(key);
    try {
      mkdirSync(this.#dir, { recursive: true, mode: 0o700 });
      writeFileSync(`${file}.tmp`, JSON.stringify(this.get(place)), { mode: 0o600 });
      renameSync(`${file}.tmp`, file);
    } catch (error) {
      log(`대화를 저장하지 못했습니다(${(error as NodeJS.ErrnoException).code ?? "알 수 없는 오류"})`);
    }
  }

  /** 답변을 받는 동안에는 저장을 모아서 한다. */
  saveSoon(place: Place) {
    const key = placeKey(place);
    if (!this.#timers.has(key)) this.#timers.set(key, setTimeout(() => this.save(place), SAVE_DELAY));
  }
}
