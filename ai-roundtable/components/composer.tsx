"use client";

import { useLayoutEffect, useState } from "react";
import { findMentionQuery } from "@/lib/mentions";
import { debateFirst, debateStarter } from "@/lib/orchestrator";
import { AI_NAME, MAX_TURNS, MIN_TURNS, type ComposerMode, type Room } from "@/lib/types";
import { Icon } from "./icon";
import { BatonTrack, Mark } from "./speaker";

const MODES: { id: ComposerMode; label: string }[] = [
  { id: "reply", label: "답변받기" },
  { id: "debate", label: "자율 토론" },
];

interface Props {
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  room: Room;
  running: boolean;
  draft: string;
  onDraft: (text: string) => void;
  onChange: (change: Partial<Room>) => void;
  onSend: (text: string) => void;
  onStop: () => void;
}

export function Composer({ inputRef: input, room, running, draft, onDraft, onChange, onSend, onStop }: Props) {
  const [caret, setCaret] = useState(0);
  const [dismissedAt, setDismissedAt] = useState(-1);
  const [highlight, setHighlight] = useState(0);

  const found = findMentionQuery(draft, caret);
  const mention = found && found.start !== dismissedAt ? found : null;
  const selected = mention ? Math.min(highlight, mention.options.length - 1) : 0;
  const debate = room.mode === "debate";

  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [draft, input]);

  function insertMention(token: string) {
    if (!mention) return;
    const before = `${draft.slice(0, mention.start)}@${token} `;
    onDraft(before + draft.slice(caret).trimStart());
    setCaret(before.length);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(before.length, before.length);
    });
  }

  function submit() {
    if (running || !draft.trim()) return;
    onSend(draft);
    onDraft("");
    setCaret(0);
    setDismissedAt(-1);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    // 한글 조합을 확정하는 Enter가 전송으로 처리되지 않게 한다.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (mention) {
      const count = mention.options.length;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setHighlight((selected + (e.key === "ArrowDown" ? 1 : count - 1)) % count);
        return;
      }
      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
        const option = mention.options[selected];
        // 이미 끝까지 입력한 멘션에서 Enter를 누르면 바로 전송한다.
        const complete = draft.slice(mention.start + 1, caret).toLowerCase() === option.token;
        if (!(complete && e.key === "Enter")) {
          e.preventDefault();
          insertMention(option.token);
          return;
        }
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setDismissedAt(mention.start);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  }

  const speaking = room.messages.flatMap((m) => (m.status === "streaming" && m.speaker !== "user" ? [{ ai: m.speaker, turn: m.turn }] : []));
  const names = speaking.map((s) => AI_NAME[s.ai]).join(", ");
  const status = running ? (names ? `${names} 답변 중` : "답변 준비 중") : "";
  const baton = speaking[0]?.turn?.kind === "debate" ? speaking[0].turn : null;

  return (
    <div className="mx-auto w-full max-w-4xl px-4 pb-4 sm:px-6">
      <p role="status" className="sr-only">{status}</p>
      <div className="mb-2 flex min-h-10 flex-wrap items-center gap-x-2 gap-y-2 text-sm sm:gap-x-4">
        {running ? (
          <>
            {baton && <BatonTrack first={debateFirst(speaking[0].ai, baton.index)} total={baton.total} current={baton.index} />}
            <span aria-hidden className="font-medium">{status}</span>
            {draft.trim() && <span className="text-muted">쓰던 글은 답변이 끝나거나 중지하면 보낼 수 있습니다.</span>}
          </>
        ) : (
          <>
            <div role="radiogroup" aria-label="호출 방식" className="flex rounded-md bg-mist p-0.5">
              {MODES.map((mode) => (
                <label key={mode.id} className="relative cursor-pointer rounded-[5px] px-2 py-2 sm:px-3 leading-5 text-muted has-checked:bg-white has-checked:font-semibold has-checked:text-ink has-focus-visible:outline-2 has-focus-visible:outline-ink">
                  <input type="radio" name="mode" className="sr-only" checked={room.mode === mode.id} onChange={() => onChange({ mode: mode.id })} />
                  {mode.label}
                </label>
              ))}
            </div>
            {debate ? (
              <div className="flex items-center gap-x-2 sm:gap-x-4">
                <select value={room.debateTurns} onChange={(e) => onChange({ debateTurns: Number(e.target.value) })} className="select h-10 rounded-md border border-line pl-2.5 font-medium sm:pl-3 hover:border-ink/40" aria-label="토론 턴 수">
                  {Array.from({ length: MAX_TURNS - MIN_TURNS + 1 }, (_, i) => i + MIN_TURNS).map((n) => <option key={n} value={n}>{n}턴</option>)}
                </select>
                <BatonTrack first={debateStarter(draft, room.replyOrder)} total={room.debateTurns} />
              </div>
            ) : (
              <p className="text-muted">@를 쓰면 한 명만 답합니다.</p>
            )}
          </>
        )}
      </div>

      <div className="relative flex items-end gap-2 rounded-xl border border-ink/30 bg-white p-2 focus-within:border-ink">
        {mention && (
          <ul id="mention-list" role="listbox" aria-label="지목할 AI" className="absolute bottom-full left-0 mb-2 w-64 rounded-lg border border-line bg-white p-1 shadow-lg">
            {mention.options.map((option, i) => (
              <li
                key={option.token}
                id={`mention-${option.token}`}
                role="option"
                aria-selected={i === selected}
                onMouseDown={(e) => { e.preventDefault(); insertMention(option.token); }}
                onMouseEnter={() => setHighlight(i)}
                className={`flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 ${i === selected ? "bg-mist" : ""}`}
              >
                <span className="flex w-9 justify-center">
                  {option.token !== "gemini" && <Mark ai="claude" size={16} />}
                  {option.token !== "claude" && <Mark ai="gemini" size={16} />}
                </span>
                <span className="font-medium">@{option.token}</span>
                <span className="ml-auto text-sm text-muted">{option.hint}</span>
              </li>
            ))}
          </ul>
        )}
        <textarea
          ref={input}
          value={draft}
          rows={1}
          aria-label="메시지"
          role="combobox"
          aria-expanded={!!mention}
          aria-autocomplete="list"
          aria-controls={mention ? "mention-list" : undefined}
          aria-activedescendant={mention ? `mention-${mention.options[selected].token}` : undefined}
          placeholder={running ? "중지한 뒤 의견을 보내세요" : debate ? "토론할 과제를 적으세요" : "과제나 의견을 적으세요"}
          onChange={(e) => {
            onDraft(e.target.value);
            setCaret(e.target.selectionStart);
            setHighlight(0);
            if (!e.target.value.includes("@")) setDismissedAt(-1);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={onKeyDown}
          className="max-h-55 min-w-0 flex-1 resize-none px-2 py-2 leading-relaxed outline-none placeholder:text-muted"
        />
        {running ? (
          // 보내기 버튼 자리에 나타나므로 더블클릭의 두 번째 클릭은 무시한다.
          <button type="button" onClick={(e) => e.detail < 2 && onStop()} className="flex h-10 shrink-0 items-center gap-2 rounded-lg bg-danger px-4 font-semibold text-white hover:brightness-110">
            <span aria-hidden className="size-2.5 rounded-[2px] bg-white" /> 중지
          </button>
        ) : (
          <button type="button" onClick={(e) => e.detail < 2 && submit()} disabled={!draft.trim()} className="flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-ink px-3 sm:px-4 font-semibold text-white hover:bg-ink/85 disabled:bg-line disabled:text-muted">
            <Icon name="send" size={16} /> <span className="max-sm:sr-only">{debate ? "토론 시작" : "보내기"}</span>
          </button>
        )}
      </div>
    </div>
  );
}
