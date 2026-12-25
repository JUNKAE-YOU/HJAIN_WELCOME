"use client";

import { memo } from "react";
import { AI_NAME, type Message } from "@/lib/types";
import { Markdown } from "./markdown";
import { AI_TEXT, Mark } from "./speaker";

const clock = (ms: number) => new Date(ms).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });

export const MessageItem = memo(function MessageItem({
  message: m,
  modelLabel,
  busy,
  isLast,
  onRetry,
}: {
  message: Message;
  modelLabel: string;
  busy: boolean;
  isLast: boolean;
  onRetry: (message: Message) => void;
}) {
  if (m.speaker === "user") {
    return (
      <li className="flex flex-col items-end gap-1 pl-10">
        <span className="sr-only">나</span>
        <div className="max-w-[60ch] rounded-2xl rounded-br-sm bg-ink px-4 py-2.5 leading-relaxed text-pretty whitespace-pre-wrap text-white">{m.text}</div>
        <time className="text-xs text-muted">{clock(m.createdAt)}</time>
      </li>
    );
  }

  const streaming = m.status === "streaming";
  return (
    <li className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3" aria-busy={streaming}>
      <div className="flex flex-col items-center gap-2">
        <Mark ai={m.speaker} size={32} state={streaming ? "speaking" : "solid"} />
        <span className={`w-0.5 flex-1 rounded-full opacity-35 ${m.speaker === "claude" ? "bg-claude" : "bg-gemini"}`} />
      </div>
      <div className="min-w-0 pb-1">
        <div className="mb-1.5 flex min-h-8 flex-wrap items-center gap-x-2.5 text-xs text-muted">
          <span className={`text-[0.95rem] font-bold ${AI_TEXT[m.speaker]}`}>{AI_NAME[m.speaker]}</span>
          <span>{modelLabel}</span>
          {m.turn?.kind === "debate" && <span className="font-medium text-ink">{m.turn.index}/{m.turn.total}턴</span>}
          <time>{clock(m.createdAt)}</time>
        </div>
        {m.text ? <Markdown text={m.text} /> : streaming && <p className="text-muted">생각을 정리하고 있습니다…</p>}
        {m.notice && <p className="mt-3 text-sm text-muted">{m.notice}</p>}
        {(m.status === "error" || m.status === "stopped") && (
          <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 text-sm ${m.text ? "mt-3" : ""}`} role={m.status === "error" ? "alert" : undefined}>
            <span className={m.status === "error" ? "text-danger" : "text-muted"}>
              {m.status === "error" ? m.error : "여기서 중지했습니다."}
            </span>
            <button type="button" disabled={busy} onClick={() => onRetry(m)} className="rounded-md border border-line px-3 py-1.5 font-medium hover:bg-mist disabled:opacity-40">
              {isLast && m.turn?.kind === "debate" && m.turn.index < m.turn.total ? "여기부터 토론 이어가기" : "다시 답변받기"}
            </button>
          </div>
        )}
      </div>
    </li>
  );
});
