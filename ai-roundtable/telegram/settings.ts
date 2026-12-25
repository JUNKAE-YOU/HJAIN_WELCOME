import type { InlineKeyboardMarkup } from "grammy/types";
import { getModels } from "../lib/models.ts";
import { PRESETS, findPreset } from "../lib/presets.ts";
import { hasKey } from "../lib/reply.ts";
import { AI_NAME, MAX_TURNS, MIN_TURNS, type AiId, type ReplyOrder, type Room } from "../lib/types.ts";
import { join, plain, styled, type Rich } from "./format.ts";

const ORDERS: { id: ReplyOrder; label: string; hint: string }[] = [
  { id: "claude-first", label: "Claude 먼저", hint: "Gemini가 Claude의 답변을 보고 답합니다." },
  { id: "gemini-first", label: "Gemini 먼저", hint: "Claude가 Gemini의 답변을 보고 답합니다." },
  { id: "parallel", label: "동시에", hint: "서로의 답변을 보지 않고 함께 답합니다." },
];

interface Item {
  title: string;
  help?: string;
  options: () => string[];
  /** 목록에 없는 값을 쓰고 있으면 -1 */
  selected: (room: Room) => number;
  /** 고른 값이 목록에 없을 때 보여 줄 이름 */
  custom?: (room: Room) => string;
  note?: () => string;
  choose: (room: Room, index: number) => void;
}

export const modelLabel = (room: Room, ai: AiId): string => {
  const { model } = room.ai[ai];
  const models = getModels(ai);
  return model ? (models.find((m) => m.id === model)?.label ?? model) : models[0].label;
};

const modelItem = (ai: AiId): Item => ({
  title: `${AI_NAME[ai]} 모델`,
  options: () => getModels(ai).map((m) => m.label),
  selected: (room) => (room.ai[ai].model ? getModels(ai).findIndex((m) => m.id === room.ai[ai].model) : 0),
  custom: (room) => `${room.ai[ai].model} (목록에 없음)`,
  note: () => (hasKey(ai) ? "" : " (API 키 없음)"),
  choose: (room, i) => {
    room.ai[ai].model = getModels(ai)[i].id;
  },
});

const ITEMS: Record<string, Item> = {
  order: {
    title: "응답 순서",
    help: ORDERS.map((o) => `${o.label}: ${o.hint}`).join("\n"),
    options: () => ORDERS.map((o) => o.label),
    selected: (room) => ORDERS.findIndex((o) => o.id === room.replyOrder),
    choose: (room, i) => {
      room.replyOrder = ORDERS[i].id;
    },
  },
  preset: {
    title: "역할 조합",
    help: "앞이 Claude, 뒤가 Gemini의 역할입니다. 직접 쓰려면 /role을 보내세요.",
    options: () => PRESETS.map((p) => p.label),
    selected: (room) => {
      const preset = findPreset({ claude: room.ai.claude.systemPrompt, gemini: room.ai.gemini.systemPrompt });
      return preset ? PRESETS.indexOf(preset) : -1;
    },
    custom: () => "직접 지정",
    choose: (room, i) => {
      room.ai.claude.systemPrompt = PRESETS[i].roles.claude;
      room.ai.gemini.systemPrompt = PRESETS[i].roles.gemini;
    },
  },
  claude: modelItem("claude"),
  gemini: modelItem("gemini"),
  turns: {
    title: "토론 턴 수",
    options: () => Array.from({ length: MAX_TURNS - MIN_TURNS + 1 }, (_, i) => `${i + MIN_TURNS}턴`),
    selected: (room) => room.debateTurns - MIN_TURNS,
    choose: (room, i) => {
      room.debateTurns = i + MIN_TURNS;
    },
  },
};

export interface SettingsAction {
  menu?: string;
  choice?: number;
  close?: boolean;
}

/** "set", "set:turns", "set:turns:2", "set:close" */
export function parseSettings(data: string): SettingsAction | null {
  const [head, menu, choice, ...rest] = data.split(":");
  if (head !== "set" || rest.length > 0) return null;
  if (menu === undefined) return {};
  if (menu === "close") return { close: true };
  if (!Object.hasOwn(ITEMS, menu)) return null;
  if (choice === undefined) return { menu };
  const index = Number(choice);
  return Number.isInteger(index) && index >= 0 && index < ITEMS[menu].options().length ? { menu, choice: index } : null;
}

export function chooseSetting(room: Room, menu: string, choice: number) {
  ITEMS[menu].choose(room, choice);
}

const currentLabel = (item: Item, room: Room) => {
  const index = item.selected(room);
  return (index < 0 ? item.custom?.(room) : item.options()[index]) ?? "";
};

export function settingsView(room: Room, { menu, close }: SettingsAction): { content: Rich; keyboard?: InlineKeyboardMarkup } {
  if (menu) {
    const item = ITEMS[menu];
    const selected = item.selected(room);
    const buttons = item.options().map((label, i) => ({
      text: i === selected ? `✓ ${label}` : label,
      callback_data: `set:${menu}:${i}`,
    }));
    // 턴 수처럼 짧은 값은 한 줄에, 이름이 긴 값은 한 줄에 하나씩 놓는다.
    const rows = menu === "turns" ? [buttons] : buttons.map((button) => [button]);
    return {
      content: join(
        styled("bold", item.title),
        plain(`\n현재: ${currentLabel(item, room)}${item.help ? `\n\n${item.help}` : ""}`),
      ),
      keyboard: { inline_keyboard: [...rows, [{ text: "뒤로", callback_data: "set" }]] },
    };
  }
  const lines = Object.values(ITEMS).flatMap((item) => [
    plain(`\n${item.title}: `),
    styled("bold", currentLabel(item, room)),
    plain(item.note?.() ?? ""),
  ]);
  const content = join(plain("이 채팅방의 설정\n"), ...lines);
  if (close) return { content };
  const rows = Object.entries(ITEMS).map(([id, item]) => [{ text: item.title, callback_data: `set:${id}` }]);
  return { content, keyboard: { inline_keyboard: [...rows, [{ text: "닫기", callback_data: "set:close" }]] } };
}
