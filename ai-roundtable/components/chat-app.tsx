"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { downloadMarkdown, exportFilename, roomToMarkdown } from "@/lib/export";
import { AI_NAME, type AiId, type ComposerMode, type Message } from "@/lib/types";
import { useRoundtable } from "@/lib/use-roundtable";
import { Composer } from "./composer";
import { Icon, IconButton } from "./icon";
import { MessageItem } from "./message-item";
import { SettingsPanel } from "./settings-panel";
import { Sidebar } from "./sidebar";
import { BatonTrack, Mark } from "./speaker";

const EXAMPLES: { mode: ComposerMode; label: string; text: string; speakers: React.ReactNode }[] = [
  {
    mode: "debate",
    label: "토론으로 기획안 다듬기",
    text: "직장인 대상 점심 산책 모임 앱의 첫 버전에 넣을 기능 3가지를 정하고, 각각의 이유를 설명해 줘.",
    speakers: <BatonTrack first="claude" total={4} current={5} />,
  },
  {
    mode: "reply",
    label: "두 가지 답 비교하기",
    text: "주 4일 근무제를 도입할 때 가장 먼저 해결해야 할 문제는 무엇일까?",
    speakers: <><Mark ai="claude" size={16} /><Mark ai="gemini" size={16} /></>,
  },
  {
    mode: "reply",
    label: "한 명만 지목하기",
    text: "@claude CSV 파일에서 중복된 이메일을 제거하는 파이썬 함수를 작성해 줘.",
    speakers: <Mark ai="claude" size={16} />,
  },
];

/** 화면이 넓어 사이드바나 설정을 본문 옆에 둘 수 있는지 */
function mediaHook(query: string) {
  const subscribe = (notify: () => void) => {
    const list = window.matchMedia(query);
    list.addEventListener("change", notify);
    return () => list.removeEventListener("change", notify);
  };
  return () => useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => true);
}
const useListDocked = mediaHook("(min-width: 64rem)");
const useSettingsDocked = mediaHook("(min-width: 80rem)");

export function ChatApp() {
  const table = useRoundtable();
  const { active: room, config } = table;
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [listOpen, setListOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const lastTop = useRef(0);
  const composerInput = useRef<HTMLTextAreaElement>(null);
  const listPanel = useRef<HTMLElement>(null);
  const settingsPanel = useRef<HTMLElement>(null);
  const opener = useRef<Element | null>(null);

  const listDocked = useListDocked();
  const settingsDocked = useSettingsDocked();
  const drawer = listOpen && !listDocked ? "list" : settingsOpen && !settingsDocked ? "settings" : null;

  const roomId = room?.id;
  const empty = !room?.messages.length;
  const { retry, send, updateRoom } = table;

  // 설정을 옆에 둘 자리가 있으면 펼치고, 좁아지면 대화를 가리지 않게 접는다.
  useEffect(() => setSettingsOpen(settingsDocked), [settingsDocked]);

  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      setListOpen(false);
      setSettingsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

  // 서랍을 열면 초점을 안으로 옮기고, 닫으면 열었던 버튼으로 돌려준다.
  useLayoutEffect(() => {
    if (drawer) {
      opener.current = document.activeElement;
      (drawer === "list" ? listPanel : settingsPanel).current?.querySelector("button")?.focus();
    } else if (opener.current instanceof HTMLElement) {
      opener.current.focus();
      opener.current = null;
    }
  }, [drawer]);

  const scrollToEnd = useCallback(() => {
    const el = scroller.current;
    // 빈 방의 안내는 첫 줄부터 보여 준다.
    if (el) {
      el.scrollTop = empty ? 0 : el.scrollHeight;
      lastTop.current = el.scrollTop;
    }
    pinned.current = true;
    setAtBottom(true);
  }, [empty]);

  useLayoutEffect(scrollToEnd, [roomId, scrollToEnd]);
  // 맨 아래를 보고 있을 때만 새 글을 따라간다.
  useLayoutEffect(() => {
    // 스크롤 이벤트가 도착하기 전이라도 사용자가 올렸다면 끌어내리지 않는다.
    const movedUp = scroller.current && scroller.current.scrollTop < lastTop.current - 1;
    if (pinned.current && !movedUp) scrollToEnd();
  }, [room?.messages, scrollToEnd]);
  // 입력창이 커지거나 화면 폭이 바뀌어도 마지막 줄이 가려지지 않게 한다.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(() => pinned.current && scrollToEnd());
    observer.observe(el);
    return () => observer.disconnect();
  }, [roomId, scrollToEnd]);

  function onScroll(e: React.UIEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
    const movedUp = el.scrollTop < lastTop.current;
    lastTop.current = el.scrollTop;
    // 답변이 이어지는 중에도 조금만 올리면 따라가기를 멈춘다.
    pinned.current = gap < 4 || (gap < 60 && !movedUp);
    setAtBottom(pinned.current);
  }

  const onRetry = useCallback((m: Message) => roomId && retry(roomId, m), [retry, roomId]);

  if (!room || !table.rooms) return <main className="grid h-dvh place-items-center text-muted">대화를 불러오는 중입니다…</main>;

  const running = room.id in table.runs;
  const draft = drafts[room.id] ?? "";
  const setDraft = (text: string) => setDrafts((d) => ({ ...d, [room.id]: text }));
  const change = (patch: Partial<typeof room>) => updateRoom(room.id, () => patch);
  const labelOf = (ai: AiId, id: string | undefined) => {
    const models = config?.models[ai];
    return (id ? models?.find((m) => m.id === id)?.label ?? id : models?.[0]?.label) ?? "기본 모델";
  };
  const missingKeys = config ? (["claude", "gemini"] as const).filter((ai) => !config.hasKey[ai]) : [];
  const lastId = room.messages.at(-1)?.id;

  return (
    <div className="flex h-dvh overflow-hidden">
      <Sidebar
        ref={listPanel}
        rooms={table.rooms}
        activeId={room.id}
        open={listOpen}
        inert={listDocked ? drawer !== null : !listOpen}
        onClose={() => setListOpen(false)}
        onSelect={(id) => { table.selectRoom(id); setListOpen(false); }}
        onAdd={() => { table.addRoom(); setListOpen(false); }}
        onRename={(id, title) => updateRoom(id, () => ({ title }))}
        onDelete={table.deleteRoom}
      />

      <main inert={drawer !== null} className="relative flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-1 border-b border-line px-2 sm:gap-2 sm:px-6">
          <IconButton name="menu" label="과제 목록 열기" className="lg:hidden" onClick={() => setListOpen(true)} />
          <h2 className="min-w-0 flex-1 truncate text-lg font-bold">{room.title}</h2>
          <button
            type="button"
            disabled={empty}
            aria-label="Markdown으로 내보내기"
            onClick={() => downloadMarkdown(exportFilename(room.title), roomToMarkdown(room, (ai) => labelOf(ai, room.ai[ai].model)))}
            className="flex h-10 items-center gap-1.5 rounded-md px-3 font-medium hover:bg-mist disabled:opacity-40 disabled:hover:bg-transparent"
          >
            <Icon name="download" /> <span className="hidden sm:inline">내보내기</span>
          </button>
          <button type="button" aria-label="방 설정" aria-expanded={settingsOpen} onClick={() => setSettingsOpen((v) => !v)} className="flex h-10 items-center gap-1.5 rounded-md px-3 font-medium hover:bg-mist aria-expanded:bg-mist">
            <Icon name="sliders" /> <span className="hidden sm:inline">방 설정</span>
          </button>
        </header>

        {missingKeys.length > 0 && (
          <p className="border-b border-line bg-mist px-4 py-2.5 text-sm sm:px-6">
            {missingKeys.map((ai) => AI_NAME[ai]).join(", ")} API 키가 없어 답변을 받을 수 없습니다.{" "}
            <strong>{config?.hosted ? "Vercel 프로젝트의 환경 변수" : ".env.local"}</strong>에{" "}
            {missingKeys.map((ai) => (ai === "claude" ? "ANTHROPIC_API_KEY" : "GEMINI_API_KEY")).join(", ")}를 넣고{" "}
            {config?.hosted ? "다시 배포하세요." : "서버를 다시 시작하세요."}
          </p>
        )}
        {table.problem && (
          <div role="alert" className="flex items-center gap-2 border-b border-line py-1 pr-2 pl-4 text-sm text-danger sm:pl-6">
            <span className="flex-1 py-1.5">{table.problem}</span>
            <IconButton name="close" label="알림 닫기" onClick={table.dismissProblem} />
          </div>
        )}

        <div ref={scroller} onScroll={onScroll} tabIndex={0} role="region" aria-label="대화 내용" className="flex-1 overflow-y-auto focus-visible:-outline-offset-2">
          {empty ? (
            <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col justify-center px-4 py-10 sm:px-6">
              <div className="mb-5 flex -space-x-2"><Mark ai="claude" size={52} /><Mark ai="gemini" size={52} /></div>
              <p className="text-2xl leading-snug font-bold tracking-tight text-balance sm:text-3xl">과제를 하나 던지면<br />Claude와 Gemini가 함께 풉니다.</p>
              <ul className="mt-7 -ml-3 max-w-2xl space-y-1">
                {EXAMPLES.map((ex) => (
                  <li key={ex.label}>
                    <button
                      type="button"
                      onClick={() => { change({ mode: ex.mode }); setDraft(ex.text); composerInput.current?.focus(); }}
                      className="w-full rounded-lg px-3 py-3 text-left hover:bg-mist sm:grid sm:grid-cols-[8.5rem_1fr] sm:gap-x-4"
                    >
                      <span aria-hidden className="mb-1.5 flex h-6 items-center gap-1.5 sm:mb-0">{ex.speakers}</span>
                      <span>
                        <span className="block font-semibold">{ex.label}</span>
                        <span className="block text-muted">{ex.text}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <ol className="mx-auto w-full max-w-4xl space-y-7 px-4 py-7 sm:px-6">
              {room.messages.map((m) => (
                <MessageItem
                  key={m.id}
                  message={m}
                  busy={running}
                  isLast={m.id === lastId}
                  onRetry={onRetry}
                  modelLabel={m.speaker === "user" ? "" : labelOf(m.speaker, m.model)}
                />
              ))}
            </ol>
          )}
        </div>

        <div className="relative pt-2">
          {!atBottom && !empty && (
            <button type="button" onClick={scrollToEnd} className="absolute -top-11 left-1/2 flex h-10 -translate-x-1/2 items-center gap-1.5 rounded-full border border-line bg-white px-4 text-sm font-medium shadow-md hover:bg-mist">
              <Icon name="down" size={15} /> 최신 메시지로
            </button>
          )}
          <Composer
            key={room.id}
            inputRef={composerInput}
            room={room}
            running={running}
            draft={draft}
            onDraft={setDraft}
            onChange={change}
            onSend={(text) => { scrollToEnd(); send(room.id, text); }}
            onStop={() => table.stop(room.id)}
          />
        </div>
      </main>

      {drawer && <div aria-hidden onClick={() => { setListOpen(false); setSettingsOpen(false); }} className="fixed inset-0 z-20 bg-ink/35" />}
      <SettingsPanel ref={settingsPanel} room={room} config={config} open={settingsOpen} onClose={() => setSettingsOpen(false)} onChange={change} />
    </div>
  );
}
