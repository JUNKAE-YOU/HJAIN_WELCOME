"use client";

import { useRef, useState } from "react";
import type { Room } from "@/lib/types";
import { Icon, IconButton } from "./icon";
import { Mark } from "./speaker";

interface Props {
  ref: React.Ref<HTMLElement>;
  rooms: Room[];
  activeId: string;
  open: boolean;
  inert: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
}

export function Sidebar({ ref, rooms, activeId, open, inert, onClose, onSelect, onAdd, onRename, onDelete }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);

  /** 이름 변경이나 삭제 확인을 마치면 그 방 버튼으로 초점을 돌려준다. */
  const focusRoom = (id: string) =>
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) list.current?.querySelector<HTMLElement>(`[data-room="${id}"]`)?.focus();
    });

  return (
    <aside
      ref={ref}
      aria-label="과제 목록"
      inert={inert}
      className={`fixed inset-y-0 left-0 z-30 flex w-72 flex-col bg-mist transition-[translate] lg:static lg:z-auto lg:w-64 lg:translate-x-0 ${open ? "translate-x-0 shadow-xl lg:shadow-none" : "-translate-x-full"}`}
    >
      <div className="flex h-16 shrink-0 items-center justify-between pr-3 pl-6">
        <h1 className="text-lg font-extrabold tracking-tight">AI 원탁</h1>
        <IconButton name="close" label="과제 목록 닫기" className="lg:hidden" onClick={onClose} />
      </div>
      <div className="px-3 pb-3">
        <button type="button" onClick={onAdd} className="flex w-full items-center gap-2 rounded-md border border-line bg-white px-3 py-2.5 font-semibold hover:border-ink/40">
          <Icon name="plus" /> 새 과제
        </button>
      </div>
      <ul ref={list} className="flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
        {rooms.map((room) => {
          const active = room.id === activeId;
          const speaking = room.messages.flatMap((m) => (m.status === "streaming" && m.speaker !== "user" ? [m.speaker] : []));
          if (editing === room.id)
            return (
              <li key={room.id}>
                <input
                  autoFocus
                  defaultValue={room.title}
                  aria-label="과제 이름"
                  maxLength={80}
                  onFocus={(e) => e.target.select()}
                  onKeyDown={(e) => {
                    // 한글 조합을 확정하는 Enter로 이름이 저장되지 않게 한다.
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key !== "Enter" && e.key !== "Escape") return;
                    e.preventDefault();
                    if (e.key === "Escape") e.currentTarget.value = room.title;
                    e.currentTarget.blur();
                    focusRoom(room.id);
                  }}
                  onBlur={(e) => {
                    const title = e.target.value.trim();
                    if (title && title !== room.title) onRename(room.id, title);
                    setEditing(null);
                  }}
                  className="h-10 w-full rounded-md border border-ink bg-white px-3 focus-visible:outline-offset-0"
                />
              </li>
            );
          if (confirming === room.id)
            return (
              <li
                key={room.id}
                role="group"
                aria-label={`${room.title} 삭제 확인`}
                className="rounded-md bg-white p-3 text-sm"
                onKeyDown={(e) => {
                  if (e.key !== "Escape") return;
                  e.preventDefault();
                  setConfirming(null);
                  focusRoom(room.id);
                }}
              >
                <p className="mb-2.5">‘{room.title}’의 대화를 모두 삭제할까요? 되돌릴 수 없습니다.</p>
                <div className="flex gap-2">
                  <button type="button" className="rounded-md bg-danger px-3 py-2 font-semibold text-white hover:brightness-110" onClick={() => { setConfirming(null); onDelete(room.id); }}>삭제</button>
                  <button type="button" autoFocus className="rounded-md border border-line px-3 py-2 font-medium hover:bg-mist" onClick={() => { setConfirming(null); focusRoom(room.id); }}>취소</button>
                </div>
              </li>
            );
          return (
            <li key={room.id} className={`group flex items-center rounded-md ${active ? "bg-white" : "hover:bg-ink/5"}`}>
              <button
                type="button"
                data-room={room.id}
                aria-current={active ? "page" : undefined}
                onClick={() => onSelect(room.id)}
                className={`flex h-10 min-w-0 flex-1 items-center gap-2 rounded-md pl-3 text-left ${active ? "font-semibold" : ""}`}
              >
                <span className="min-w-0 truncate">{room.title}</span>
                {speaking.length > 0 && (
                  <span className="flex shrink-0 gap-1.5 pr-1">
                    {speaking.map((ai) => <Mark key={ai} ai={ai} size={12} state="speaking" />)}
                    <span className="sr-only">답변 중</span>
                  </span>
                )}
              </button>
              <span className={`flex ${active ? "" : "lg:hidden lg:group-focus-within:flex lg:group-hover:flex"}`}>
                <IconButton name="pencil" label={`${room.title} 이름 변경`} className="text-muted lg:size-8!" onClick={() => setEditing(room.id)} />
                <IconButton name="trash" label={`${room.title} 삭제`} className="text-muted lg:size-8!" onClick={() => setConfirming(room.id)} />
              </span>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
