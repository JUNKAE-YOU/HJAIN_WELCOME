import { GoogleGenAI } from "@google/genai";
import { connectionError, statusError, streamError, type Provider } from "./provider.ts";

export const gemini: Provider = {
  async *stream({ model, prompt, signal }) {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const stream = await ai.interactions.create(
      {
        model,
        system_instruction: prompt.system,
        input: [...prompt.history, prompt.directive].map((text) => ({ type: "text" as const, text })),
        stream: true,
        // 대화는 이 앱에만 저장하고 매번 전체를 보내므로 Google 서버에 남기지 않는다.
        store: false,
      },
      { fetchOptions: { signal } },
    );
    let status = "";
    for await (const event of stream) {
      if (event.event_type === "step.delta" && event.delta.type === "text") yield event.delta.text;
      else if (event.event_type === "interaction.completed") status = event.interaction.status;
      else if (event.event_type === "error") throw new Error(event.error?.message ?? "이유가 전달되지 않았습니다.");
    }
    if (status === "failed") throw new Error("이유가 전달되지 않았습니다.");
    if (status !== "completed") return "답변이 끝까지 나오지 않았습니다.";
  },
  toReplyError(error) {
    const { message = String(error), status } = (error ?? {}) as { message?: string; status?: number };
    const detail = message.replace(/^\d{3} /, "");
    // Gemini는 잘못된 키를 400으로 알린다.
    if (/API key not valid|API_KEY_INVALID/i.test(detail)) return statusError("Gemini", 401, detail, error);
    if (status) return statusError("Gemini", status, detail, error);
    // SDK는 연결 오류에도 status 자리를 비워 둔 채 만든다. 위에서 직접 던진 오류에는 status가 없다.
    return error instanceof Error && "status" in error
      ? connectionError("Gemini", error)
      : streamError("Gemini", detail, error);
  },
};
