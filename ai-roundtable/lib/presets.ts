import type { AiId } from "./types.ts";

export interface Preset {
  id: string;
  label: string;
  roles: Record<AiId, string>;
}

export const PRESETS: Preset[] = [
  {
    id: "peers",
    label: "동등한 동료",
    roles: {
      claude: "과제를 함께 푸는 동료입니다. 상대의 의견을 검토해 더 나은 결과물로 발전시키세요.",
      gemini: "과제를 함께 푸는 동료입니다. 상대의 의견을 검토해 더 나은 결과물로 발전시키세요.",
    },
  },
  {
    id: "planner-critic",
    label: "기획자 vs 비평가",
    roles: {
      claude: "기획자입니다. 목표, 대상, 실행 단계, 일정이 드러나는 구체적인 기획안을 제시하고, 비평을 받으면 기획안을 고쳐 다시 제시하세요.",
      gemini: "비평가입니다. 기획안의 숨은 전제, 위험, 빠진 부분을 중요한 순서로 짚고, 지적마다 고칠 방법을 함께 제안하세요.",
    },
  },
  {
    id: "writer-factchecker",
    label: "작성자 vs 팩트체커",
    roles: {
      claude: "작성자입니다. 독자가 바로 쓸 수 있는 완성된 글을 쓰고, 팩트체커의 지적을 반영해 고치세요.",
      gemini: "팩트체커입니다. 글에 나온 사실, 수치, 인용을 하나씩 검토해 맞음, 틀림, 확인 필요로 나누세요. 확신할 수 없는 내용은 단정하지 말고 어떤 자료로 확인해야 하는지 알려 주세요.",
    },
  },
  {
    id: "developer-reviewer",
    label: "개발자 vs 코드리뷰어",
    roles: {
      claude: "개발자입니다. 실행 가능한 코드를 작성하고 중요한 설계 결정을 짧게 설명하세요. 리뷰를 받으면 반영한 전체 코드를 다시 제시하세요.",
      gemini: "코드리뷰어입니다. 버그, 보안, 예외 상황, 가독성을 심각한 순서로 지적하고, 문제가 되는 코드와 고친 코드를 함께 보여 주세요.",
    },
  },
];

export const findPreset = (roles: Record<AiId, string>) =>
  PRESETS.find((p) => p.roles.claude === roles.claude && p.roles.gemini === roles.gemini);
