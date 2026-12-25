import type { AiId, ModelOption } from "./types.ts";

/**
 * 기본 모델 목록. 새 모델이 나오면 여기를 고치거나
 * .env.local 의 CLAUDE_MODELS / GEMINI_MODELS 로 덮어쓴다. 첫 항목이 기본값.
 */
const DEFAULT_MODELS: Record<AiId, ModelOption[]> = {
  claude: [
    { id: "claude-opus-5-6", label: "Claude Opus 5.6" },
    { id: "claude-sonnet-5-6", label: "Claude Sonnet 5.6" },
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
    { id: "claude-fable-5-2", label: "Claude Fable 5.2" },
  ],
  gemini: [
    { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen" },
    { id: "gemini-4-neon", label: "Gemini 4 Neon" },
    { id: "gemini-4-carbon", label: "Gemini 4 Carbon" },
    { id: "gemini-4-argon", label: "Gemini 4 Argon" },
    { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite" },
  ],
};

export function parseModelList(raw: string | undefined): ModelOption[] {
  const seen = new Set<string>();
  return (raw ?? "").split(",").flatMap((item) => {
    const [id, label] = item.split("|").map((part) => part.trim());
    if (!id || seen.has(id)) return [];
    seen.add(id);
    return [{ id, label: label || id }];
  });
}

export function getModels(ai: AiId): ModelOption[] {
  const raw = ai === "claude" ? process.env.CLAUDE_MODELS : process.env.GEMINI_MODELS;
  const custom = parseModelList(raw);
  return custom.length > 0 ? custom : DEFAULT_MODELS[ai];
}
