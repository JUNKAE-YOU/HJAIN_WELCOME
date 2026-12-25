"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { streamChat } from "./chat-client.ts";
import { toTranscript } from "./context.ts";
import { planReplies, planRetry, runPlan, type Plan, type Step, type StepOutcome } from "./orchestrator.ts";
import { DEFAULT_TITLE, createRoom, loadActiveId, loadRooms, removeRoom, saveActiveId, saveRoom, titleFrom, watchRooms } from "./storage.ts";
import type { Message, Room, ServerConfig } from "./types.ts";

const SAVE_DELAY = 400;
const RENDER_INTERVAL = 40;
const SAVE_PROBLEM =
  "브라우저에 대화를 저장하지 못했습니다. 저장 공간이 가득 찼다면 필요한 대화를 내보낸 뒤 오래된 방을 삭제하세요.";

/** 답변을 받는 중인 방과 그 답변을 멈추는 컨트롤러 */
type Runs = Record<string, AbortController>;

export function useRoundtable() {
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [activeId, setActiveId] = useState("");
  const [runs, setRuns] = useState<Runs>({});
  const [config, setConfig] = useState<ServerConfig | null>(null);
  const [problem, setProblem] = useState("");

  // 스트리밍 콜백이 항상 최신 상태를 읽도록 ref를 원본으로 두고 state는 렌더링에만 쓴다.
  const roomsRef = useRef<Room[]>([]);
  const runsRef = useRef<Runs>({});
  const dirty = useRef(new Set<string>());
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const configRef = useRef<ServerConfig | null>(null);

  const flush = useCallback(() => {
    clearTimeout(saveTimer.current);
    saveTimer.current = undefined;
    if (dirty.current.size === 0) return;
    // 저장하지 못한 방은 남겨 두었다가 다음 저장 때, 또는 방을 지워 공간이 생기면 다시 저장한다.
    for (const id of dirty.current) {
      const room = roomsRef.current.find((r) => r.id === id);
      if (!room || saveRoom(room)) dirty.current.delete(id);
    }
    if (dirty.current.size > 0) setProblem(SAVE_PROBLEM);
    else setProblem((current) => (current === SAVE_PROBLEM ? "" : current));
  }, []);

  const commit = useCallback((next: Room[]) => {
    roomsRef.current = next;
    setRooms(next);
  }, []);

  const scheduleSave = useCallback(
    (id: string) => {
      dirty.current.add(id);
      saveTimer.current ??= setTimeout(flush, SAVE_DELAY);
    },
    [flush],
  );

  const updateRoom = useCallback(
    (id: string, change: (room: Room) => Partial<Room>) => {
      if (!roomsRef.current.some((r) => r.id === id)) return;
      commit(roomsRef.current.map((r) => (r.id === id ? { ...r, ...change(r) } : r)));
      scheduleSave(id);
    },
    [commit, scheduleSave],
  );

  const selectRoom = useCallback((id: string) => {
    setActiveId(id);
    saveActiveId(id);
  }, []);

  /** 화면에서 방을 뺀다. 보던 방이었다면 남은 방 가운데 첫 번째를 연다. */
  const dropRoom = useCallback(
    (id: string) => {
      dirty.current.delete(id);
      const rest = roomsRef.current.filter((r) => r.id !== id);
      const next = rest.length > 0 ? rest : [createRoom()];
      commit(next);
      setActiveId((current) => (current === id ? next[0].id : current));
    },
    [commit],
  );

  useEffect(() => {
    const saved = loadRooms();
    const initial = saved.length > 0 ? saved : [createRoom()];
    const last = loadActiveId();
    commit(initial);
    setActiveId((initial.find((r) => r.id === last) ?? initial[0]).id);
    fetch("/api/config")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((loaded: ServerConfig) => {
        configRef.current = loaded;
        setConfig(loaded);
      })
      .catch(() => setProblem("서버 설정을 불러오지 못했습니다. 개발 서버가 실행 중인지 확인하고 새로고침하세요."));
    // 다른 탭에서 바뀐 방을 옛 내용으로 덮어쓰지 않도록 따라 읽는다.
    const unwatch = watchRooms((id, room) => {
      if (runsRef.current[id]) return;
      if (!room) dropRoom(id);
      else if (roomsRef.current.some((r) => r.id === id)) commit(roomsRef.current.map((r) => (r.id === id ? room : r)));
      else commit([room, ...roomsRef.current]);
    });
    const leave = () => {
      for (const controller of Object.values(runsRef.current)) controller.abort();
      flush();
    };
    window.addEventListener("pagehide", leave);
    return () => {
      unwatch();
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [commit, dropRoom, flush]);

  const setRun = useCallback((roomId: string, controller: AbortController | null) => {
    const next = { ...runsRef.current };
    if (controller) next[roomId] = controller;
    else delete next[roomId];
    runsRef.current = next;
    setRuns(next);
  }, []);

  const patchMessage = useCallback(
    (roomId: string, messageId: string, patch: Partial<Message> | null) =>
      updateRoom(roomId, (room) => ({
        messages: patch
          ? room.messages.map((m) => (m.id === messageId ? { ...m, ...patch } : m))
          : room.messages.filter((m) => m.id !== messageId),
      })),
    [updateRoom],
  );

  /** 한 AI의 한 차례. replaceId가 있으면 그 자리의 메시지를 새 답변으로 바꾼다. */
  const runStep = useCallback(
    async (roomId: string, step: Step, signal: AbortSignal, replaceId?: string): Promise<StepOutcome> => {
      const room = roomsRef.current.find((r) => r.id === roomId);
      if (!room) return "stopped";

      let context = room.messages;
      const previous = context.find((m) => m.id === replaceId);
      if (previous) {
        context = context.slice(0, context.indexOf(previous));
        // 병렬 답변은 다시 시도할 때도 상대의 이번 답변을 보지 않는다.
        if (step.turn.kind === "parallel") context = context.slice(0, context.findLastIndex((m) => m.speaker === "user") + 1);
      }
      const { model, systemPrompt } = room.ai[step.ai];
      const message: Message = {
        id: previous?.id ?? crypto.randomUUID(),
        speaker: step.ai,
        text: "",
        createdAt: Date.now(),
        status: "streaming",
        // 기본 모델이 나중에 바뀌어도 실제로 답한 모델을 표시하도록 이름을 남긴다.
        model: model || configRef.current?.models[step.ai][0].id,
        turn: step.turn,
      };
      updateRoom(roomId, (r) => ({
        messages: previous ? r.messages.map((m) => (m.id === message.id ? message : m)) : [...r.messages, message],
      }));

      let text = "";
      let timer: ReturnType<typeof setTimeout> | undefined;
      const onDelta = (delta: string) => {
        text += delta;
        timer ??= setTimeout(() => {
          timer = undefined;
          patchMessage(roomId, message.id, { text });
        }, RENDER_INTERVAL);
      };
      try {
        const { notice } = await streamChat(
          step.ai,
          { model, systemPrompt, transcript: toTranscript(context), turn: step.turn },
          signal,
          onDelta,
        );
        clearTimeout(timer);
        if (!text.trim()) {
          patchMessage(roomId, message.id, { status: "error", error: notice ?? "빈 답변이 돌아왔습니다. 다시 시도하세요." });
          return "error";
        }
        patchMessage(roomId, message.id, { text, status: "done", notice });
        return "done";
      } catch (error) {
        clearTimeout(timer);
        const offline = error instanceof TypeError;
        // 새로고침하면 연결이 끊긴 직후에 화면이 닫힌다. 잠깐 기다려 실제 연결 오류와 구분한다.
        if (offline) await new Promise((resolve) => setTimeout(resolve, 100));
        if (signal.aborted) {
          // 새 글자를 받기 전에 멈췄다면 다시 받기 전의 답변으로 되돌린다.
          patchMessage(roomId, message.id, text.trim() ? { text, status: "stopped" } : (previous ?? null));
          return "stopped";
        }
        const detail = offline ? "서버에 연결하지 못했습니다. 개발 서버가 실행 중인지 확인하세요." : (error as Error).message;
        patchMessage(roomId, message.id, { text: text || (previous?.text ?? ""), status: "error", error: detail });
        return "error";
      }
    },
    [patchMessage, updateRoom],
  );

  const execute = useCallback(
    async (roomId: string, plan: Plan, replaceId?: string) => {
      if (runsRef.current[roomId]) return;
      const controller = new AbortController();
      setRun(roomId, controller);
      try {
        const run = (step: Step) => runStep(roomId, step, controller.signal, step === plan.steps[0] ? replaceId : undefined);
        await runPlan(plan, run, controller.signal);
      } finally {
        setRun(roomId, null);
      }
    },
    [runStep, setRun],
  );

  const send = useCallback(
    (roomId: string, text: string) => {
      const room = roomsRef.current.find((r) => r.id === roomId);
      if (!room || !text.trim() || runsRef.current[roomId]) return;
      const message: Message = { id: crypto.randomUUID(), speaker: "user", text: text.trim(), createdAt: Date.now(), status: "done" };
      updateRoom(roomId, (r) => ({
        messages: [...r.messages, message],
        updatedAt: Date.now(),
        // 이름을 짓지 않은 방은 첫 메시지로 이름을 붙인다.
        ...(r.messages.length === 0 && r.title === DEFAULT_TITLE
          ? { title: titleFrom(text) }
          : {}),
      }));
      // 새로고침한 뒤의 순서와 같도록 방금 쓴 방을 맨 위로 올린다.
      commit([...roomsRef.current].sort((a, b) => b.updatedAt - a.updatedAt));
      void execute(roomId, planReplies(text, room));
    },
    [commit, execute, updateRoom],
  );

  const retry = useCallback(
    (roomId: string, message: Message) => {
      const room = roomsRef.current.find((r) => r.id === roomId);
      if (!room || message.speaker === "user") return;
      void execute(roomId, planRetry(message.speaker, message.turn, room.messages.at(-1)?.id === message.id), message.id);
    },
    [execute],
  );

  const stop = useCallback((roomId: string) => runsRef.current[roomId]?.abort(), []);

  const addRoom = useCallback(() => {
    // 빈 방이 이미 있으면 새로 만들지 않고 그 방을 연다.
    const empty = roomsRef.current.find((r) => r.messages.length === 0 && r.title === DEFAULT_TITLE);
    const room = empty ?? createRoom();
    if (!empty) {
      commit([room, ...roomsRef.current]);
      scheduleSave(room.id);
    }
    selectRoom(room.id);
  }, [commit, scheduleSave, selectRoom]);

  const deleteRoom = useCallback(
    (id: string) => {
      runsRef.current[id]?.abort();
      removeRoom(id);
      dropRoom(id);
      flush();
    },
    [dropRoom, flush],
  );

  return {
    rooms,
    active: rooms?.find((r) => r.id === activeId) ?? null,
    runs,
    config,
    problem,
    dismissProblem: () => setProblem(""),
    selectRoom,
    addRoom,
    updateRoom,
    deleteRoom,
    send,
    retry,
    stop,
  };
}
