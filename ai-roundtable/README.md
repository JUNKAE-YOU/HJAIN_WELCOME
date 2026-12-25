# AI 원탁

Claude와 Gemini를 하나의 채팅방에 초대해 과제를 맡기는 로컬 웹 앱입니다. 두 AI는 서로의 발언을 읽고 답하거나, 지정한 턴 수만큼 번갈아 토론하며 결과물을 만듭니다.

## 시작하기

Node.js 22 이상이 필요합니다.

1. 프로젝트 폴더로 이동합니다.

```bash
cd ai-roundtable
```

2. 의존성을 설치합니다.

```bash
npm install
```

3. 환경 변수 파일을 만듭니다.

```bash
cp .env.local.example .env.local
```

4. `.env.local`을 열어 키를 채웁니다.

- `ANTHROPIC_API_KEY`: Claude 키입니다. https://platform.claude.com 의 API keys 메뉴에서 발급합니다.
- `GEMINI_API_KEY`: Gemini 키입니다. https://aistudio.google.com/apikey 에서 발급합니다.

두 키 중 하나만 넣어도 실행됩니다. 이 경우 키가 있는 AI만 답변합니다.

5. 개발 서버를 실행합니다.

```bash
npm run dev
```

6. 브라우저에서 http://localhost:3000 을 엽니다.

API 호출 비용은 각 제공자(Anthropic, Google)가 사용량에 따라 청구합니다. 자율 토론은 턴마다 AI를 한 번씩 호출하므로, 6턴 토론이면 호출이 6번 일어납니다.

## 사용법

| 방식 | 입력 예 | 동작 |
| --- | --- | --- |
| 지목 호출 | `@claude 이 기획안 검토해 줘` | 지목한 AI 한 명만 지금까지의 대화를 읽고 답합니다. `@gemini`도 같습니다. |
| 기본 호출 | `이 기획안 어떻게 생각해?` | 두 AI가 모두 답합니다. 순서는 설정 패널의 "둘 다 답할 때 순서"를 따릅니다. |
| 전체 호출 | `@all 이 기획안 검토해 줘` | 두 AI가 모두 답합니다. 순서 설정을 따릅니다. |
| 자율 토론 | 호출 방식을 "자율 토론"으로 바꾸고 과제 입력 | 2~6턴 동안 두 AI가 번갈아 발언합니다. 중지 버튼으로 언제든 멈출 수 있습니다. |

- 순서 설정은 "Claude 먼저", "Gemini 먼저", "동시에"가 있습니다. "동시에"는 두 AI가 서로의 답변을 보지 않고 답합니다.
- 자율 토론에서 `@claude` 또는 `@gemini`로 한 AI만 지목하면 그 AI가 먼저 말합니다. 멘션이 없으면 "Gemini 먼저"일 때만 Gemini가, 그 밖에는 Claude가 먼저 말합니다.
- 진행 중에는 전송되지 않습니다. 의견을 더하려면 중지한 뒤 보내야 합니다.

오른쪽 설정 패널에서 다음을 바꿀 수 있습니다.

- 역할 조합: "동등한 동료", "기획자 vs 비평가", "작성자 vs 팩트체커", "개발자 vs 코드리뷰어" 프리셋을 고릅니다. "맞바꾸기"로 두 역할을 서로 바꾸고, 역할 문구는 AI마다 직접 고칠 수 있습니다. 역할은 방마다 따로 저장됩니다.
- 모델: 각 AI의 모델을 드롭다운에서 고릅니다. 목록은 아래 "모델 바꾸기"에서 정합니다.
- 내보내기: 상단의 "내보내기" 버튼은 대화 전체를 `방 제목.md` 파일로 저장합니다.

## 모델 바꾸기

`.env.local`의 `CLAUDE_MODELS`와 `GEMINI_MODELS`로 목록을 덮어쓸 수 있습니다. 형식은 `모델ID|표시이름`이며, 여러 개는 쉼표로 구분합니다. `|표시이름`은 생략할 수 있습니다.

```bash
CLAUDE_MODELS=claude-opus-5-6|Claude Opus 5.6,claude-sonnet-5-6|Claude Sonnet 5.6
GEMINI_MODELS=gemini-4-hydrogen|Gemini 4 Hydrogen,gemini-4-neon|Gemini 4 Neon
```

- 목록의 첫 번째 모델이 기본값입니다. 두 변수를 비워 두면 `lib/models.ts`의 `DEFAULT_MODELS`를 씁니다.
- 환경 변수는 서버가 시작할 때 읽으므로, 바꾼 뒤에는 개발 서버를 껐다가 다시 실행해야 합니다.

## 구조

```
ai-roundtable/
├── app/
│   ├── api/
│   │   ├── chat/claude/route.ts  Claude 호출 (Anthropic SDK, 스트리밍)
│   │   ├── chat/gemini/route.ts  Gemini 호출 (@google/genai, store: false)
│   │   └── config/route.ts       모델 목록과 키 설정 여부 (키 값은 내보내지 않음)
│   ├── layout.tsx, page.tsx      레이아웃과 채팅 화면 진입점
├── components/
│   ├── chat-app.tsx              화면 조립 (사이드바, 대화, 입력창, 설정)
│   ├── composer.tsx              입력창, 호출 방식, @멘션 자동완성, 중지 버튼
│   ├── settings-panel.tsx        순서, 역할 조합, 모델, 역할 문구
│   ├── message-item.tsx, markdown.tsx  발언 표시, 마크다운과 코드 블록 렌더링
│   └── sidebar.tsx               방 목록, 추가, 이름 변경, 삭제
├── lib/
│   ├── orchestrator.ts           호출 순서 계획 (planReplies, debateSteps, runPlan)
│   ├── use-roundtable.ts         방 상태와 답변 실행을 묶는 React 훅
│   ├── chat-client.ts            /api/chat/* 호출과 NDJSON 읽기
│   ├── chat-route.ts             API Route 공통 처리 (검증, 키 확인, 스트리밍)
│   ├── context.ts                발언 표기, 시스템 프롬프트, 차례별 안내문
│   ├── mentions.ts               @멘션 파싱과 자동완성 후보
│   ├── models.ts                 기본 모델 목록과 환경 변수 덮어쓰기
│   ├── presets.ts                역할 조합 프리셋
│   ├── storage.ts                LocalStorage 저장과 복원
│   ├── export.ts                 Markdown 내보내기
│   └── types.ts                  공용 타입과 턴 수 범위(2~6)
├── tests/core.test.ts            핵심 로직 테스트
└── .env.local.example            키 입력 가이드
```

메시지는 다음 순서로 흐릅니다. 사용자가 보내면 `planReplies`가 입력 내용과 방 설정으로 호출할 AI와 차례를 정합니다. 각 차례마다 브라우저는 `/api/chat/claude` 또는 `/api/chat/gemini`에 모델, 역할, 발언 기록, 차례 정보를 보냅니다. 서버는 요청을 검증하고 `buildPrompt`로 발언마다 `[User]: `, `[Claude]: `, `[Gemini]: ` 이름표를 붙인 기록을 만든 뒤 AI를 호출합니다. 응답은 NDJSON 한 줄씩(`delta`, `done`, `error`) 브라우저로 흘러와 실시간으로 표시됩니다.

## 데이터와 보안

- API 키는 서버에서만 읽습니다. 브라우저는 키 값을 받지 않고 키 설정 여부만 `/api/config`에서 받습니다.
- 대화는 브라우저의 LocalStorage에 방마다 저장됩니다. 새로고침해도 남지만, 다른 브라우저나 컴퓨터와는 공유되지 않습니다.
- AI를 호출할 때 대화 기록 전체가 Anthropic(Claude)과 Google(Gemini)로 전송됩니다. 민감한 내용은 이 점을 감안해 입력하세요.
- Gemini 호출은 `store: false`로 보내 대화를 Google 서버에 저장하지 않도록 요청합니다.
- 서버는 localhost에만 바인딩됩니다(`-H localhost`). 로그인 기능이 없으므로 이 상태로 외부에 공개 배포하지 마세요.

## 검사 명령

```bash
npm test
```

```bash
npm run typecheck
```

```bash
npm run build
```
