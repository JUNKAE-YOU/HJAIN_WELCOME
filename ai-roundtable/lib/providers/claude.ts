import Anthropic from "@anthropic-ai/sdk";
import { connectionError, statusError, streamError, type Provider } from "./provider.ts";

// 안전 분류기가 요청을 거절했을 때 서버가 대체 모델로 이어서 답하게 하는 기능을 지원하는 모델
const SUPPORTS_FALLBACK = /^claude-(fable-5|opus-5|sonnet-5-[56])/;

// 답변 도중의 오류는 HTTP 상태 없이 종류만 온다.
const STATUS_OF: Record<string, number> = { overloaded_error: 529, api_error: 500, rate_limit_error: 429 };

export const claude: Provider = {
  async *stream({ model, prompt, signal }) {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const stream = client.beta.messages.stream(
      {
        model,
        max_tokens: 64000,
        system: prompt.system,
        messages: [
          {
            role: "user",
            content: [
              ...prompt.history.map((text, i) => ({
                type: "text" as const,
                text,
                // 마지막 발언까지 캐시해 긴 토론에서 입력 비용을 줄인다. 차례별 안내는 캐시 밖에 둔다.
                ...(i === prompt.history.length - 1 ? { cache_control: { type: "ephemeral" as const } } : {}),
              })),
              { type: "text", text: prompt.directive },
            ],
          },
        ],
        ...(SUPPORTS_FALLBACK.test(model)
          ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
          : {}),
      },
      { signal },
    );
    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") yield event.delta.text;
    }
    const { stop_reason } = await stream.finalMessage();
    if (stop_reason === "refusal") return "Claude가 안전 정책에 따라 답변을 중단했습니다.";
    if (stop_reason === "max_tokens" || stop_reason === "model_context_window_exceeded")
      return "길이 한도에 닿아 답변이 끝까지 나오지 않았습니다.";
  },
  toReplyError(error) {
    if (error instanceof Anthropic.APIConnectionError) return connectionError("Claude", error);
    const detail = error instanceof Error ? error.message : String(error);
    if (!(error instanceof Anthropic.APIError)) return streamError("Claude", detail, error);
    const status: number | undefined = error.status ?? STATUS_OF[error.type ?? ""];
    return status ? statusError("Claude", status, error.apiMessage ?? detail, error) : streamError("Claude", detail, error);
  },
};
