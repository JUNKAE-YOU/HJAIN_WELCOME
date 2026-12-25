import { AI_NAME, type AiId, type Message, type Room } from "./types.ts";

const time = (ms: number) => new Date(ms).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" });

function heading(m: Message): string {
  if (m.speaker === "user") return `## 나 (${time(m.createdAt)})`;
  const turn = m.turn?.kind === "debate" ? `, 토론 ${m.turn.index}/${m.turn.total}턴` : "";
  return `## ${AI_NAME[m.speaker]} (${time(m.createdAt)}${turn})`;
}

export function roomToMarkdown(room: Room, modelLabel: (ai: AiId) => string): string {
  const roles = (["claude", "gemini"] as const).map((ai) => {
    const role = room.ai[ai].systemPrompt.trim().replace(/\s*\n\s*/g, " ") || "지정 안 함";
    return `- **${AI_NAME[ai]}** (${modelLabel(ai)}): ${role}`;
  });
  const body = room.messages
    .filter((m) => m.text.trim())
    .map((m) => {
      const note = m.status === "stopped" || m.status === "error" ? "\n\n_(중간에 끊긴 답변)_" : "";
      return `${heading(m)}\n\n${m.text.trim()}${note}`;
    });
  return [`# ${room.title}`, `내보낸 시각: ${time(Date.now())}`, roles.join("\n"), ...body].join("\n\n") + "\n";
}

export function exportFilename(title: string): string {
  const safe = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
  return `${[...safe].slice(0, 60).join("").trim() || "대화"}.md`;
}

export function downloadMarkdown(filename: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/markdown;charset=utf-8" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: filename });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
