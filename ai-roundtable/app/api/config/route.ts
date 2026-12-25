import { getModels } from "@/lib/models";
import { isHosted } from "@/lib/providers/provider";
import { hasKey } from "@/lib/reply";
import type { ServerConfig } from "@/lib/types";

export const dynamic = "force-dynamic";

/** 모델 목록과 키 설정 여부만 알린다. 키 값은 내보내지 않는다. */
export function GET() {
  const config: ServerConfig = {
    models: { claude: getModels("claude"), gemini: getModels("gemini") },
    hasKey: { claude: hasKey("claude"), gemini: hasKey("gemini") },
    hosted: isHosted(),
  };
  return Response.json(config);
}
