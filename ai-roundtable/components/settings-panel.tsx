"use client";

import { PRESETS, findPreset } from "@/lib/presets";
import { AI_NAME, type AiConfig, type AiId, type ReplyOrder, type Room, type ServerConfig } from "@/lib/types";
import { Icon, IconButton } from "./icon";
import { AI_TEXT, Mark } from "./speaker";

const ORDERS: { id: ReplyOrder; label: string; hint: string }[] = [
  { id: "claude-first", label: "Claude 먼저", hint: "Gemini가 Claude의 답변을 보고 답합니다." },
  { id: "gemini-first", label: "Gemini 먼저", hint: "Claude가 Gemini의 답변을 보고 답합니다." },
  { id: "parallel", label: "동시에", hint: "서로의 답변을 보지 않고 답합니다." },
];

interface Props {
  ref: React.Ref<HTMLElement>;
  room: Room;
  config: ServerConfig | null;
  open: boolean;
  onClose: () => void;
  onChange: (change: Partial<Room>) => void;
}

const field = "w-full rounded-md border border-line bg-white px-3 py-2 hover:border-ink/40";

export function SettingsPanel({ ref, room, config, open, onClose, onChange }: Props) {
  const roles = { claude: room.ai.claude.systemPrompt, gemini: room.ai.gemini.systemPrompt };
  const swapped = findPreset({ claude: roles.gemini, gemini: roles.claude });
  const setRoles = (next: Record<AiId, string>) =>
    onChange({
      ai: {
        claude: { ...room.ai.claude, systemPrompt: next.claude },
        gemini: { ...room.ai.gemini, systemPrompt: next.gemini },
      },
    });
  const setAi = (ai: AiId, change: Partial<AiConfig>) =>
    onChange({ ai: { ...room.ai, [ai]: { ...room.ai[ai], ...change } } });

  return (
    <aside
      ref={ref}
      aria-label="방 설정"
      className={`fixed inset-y-0 right-0 z-30 w-[min(22rem,100vw)] flex-col overflow-y-auto border-l border-line bg-white xl:static xl:z-auto xl:w-88 ${open ? "flex shadow-xl xl:shadow-none" : "hidden"}`}
    >
      <div className="sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between bg-white pr-3 pl-5">
        <h2 className="text-lg font-bold">방 설정</h2>
        <IconButton name="close" label="방 설정 닫기" onClick={onClose} />
      </div>

      <div className="space-y-7 px-5 pb-8">
        <fieldset>
          <legend className="font-semibold">둘 다 답할 때 순서</legend>
          <p className="mt-1 mb-2 text-sm text-muted">자율 토론도 먼저 답하는 쪽이 시작합니다.</p>
          <div className="-mx-2 space-y-1">
            {ORDERS.map((order) => (
              <label key={order.id} className="flex cursor-pointer items-start gap-3 rounded-md px-2 py-2 hover:bg-mist">
                <input type="radio" name="reply-order" className="mt-1.5 accent-ink" checked={room.replyOrder === order.id} onChange={() => onChange({ replyOrder: order.id })} />
                <span>
                  {order.label}
                  <span className="block text-sm text-muted">{order.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor="preset" className="mb-2 block font-semibold">역할 조합</label>
          <div className="flex gap-2">
            <select
              id="preset"
              className={`${field} select`}
              value={findPreset(roles)?.id ?? "custom"}
              onChange={(e) => {
                const preset = PRESETS.find((p) => p.id === e.target.value);
                if (preset) setRoles(preset.roles);
              }}
            >
              <option value="custom" disabled>{swapped ? `${swapped.label} (맞바꿈)` : "직접 작성"}</option>
              {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            <button type="button" onClick={() => setRoles({ claude: roles.gemini, gemini: roles.claude })} className="flex shrink-0 items-center gap-1.5 rounded-md border border-line px-3 font-medium hover:bg-mist">
              <Icon name="swap" size={16} /> 맞바꾸기
            </button>
          </div>
          <p className="mt-2 text-sm text-muted">조합을 고르면 아래 두 역할이 바뀝니다.</p>
        </div>

        {(["claude", "gemini"] as const).map((ai) => {
          const models = config?.models[ai] ?? [];
          const saved = room.ai[ai].model;
          const missing = saved !== "" && !models.some((m) => m.id === saved);
          return (
            <section key={ai} aria-labelledby={`${ai}-settings`} className="space-y-3">
              <h3 id={`${ai}-settings`} className={`flex items-center gap-2 font-bold ${AI_TEXT[ai]}`}>
                <Mark ai={ai} size={24} /> {AI_NAME[ai]}
              </h3>
              <div>
                <label htmlFor={`${ai}-model`} className="mb-1 block text-sm font-medium">모델</label>
                <select id={`${ai}-model`} className={`${field} select`} value={saved || (models[0]?.id ?? "")} onChange={(e) => setAi(ai, { model: e.target.value })}>
                  {missing && <option value={saved}>{saved}{config && " (목록에 없음)"}</option>}
                  {models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor={`${ai}-role`} className="mb-1 block text-sm font-medium">역할 (시스템 프롬프트)</label>
                <textarea id={`${ai}-role`} rows={5} className={`${field} resize-y leading-relaxed`} value={room.ai[ai].systemPrompt} onChange={(e) => setAi(ai, { systemPrompt: e.target.value })} />
              </div>
            </section>
          );
        })}
      </div>
    </aside>
  );
}
