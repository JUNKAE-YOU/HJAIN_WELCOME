# AI 원탁

Claude와 Gemini를 하나의 채팅방에 초대해 과제를 맡기는 앱입니다. 두 AI는 서로의 발언을 읽고 답하거나, 지정한 턴 수만큼 번갈아 토론하며 결과물을 만듭니다.

웹 앱과 텔레그램 봇 두 가지로 쓸 수 있습니다. 두 인터페이스는 같은 핵심 로직(`lib/`)을 공유하지만, 대화 기록은 서로 따로 저장됩니다.

## 시작하기

Node.js 22.18 이상이 필요합니다.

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

두 키 중 하나만 넣어도 실행됩니다. 이 경우 키가 있는 AI만 답변합니다. 키가 없는 AI를 호출하면 키를 넣으라는 안내가 나옵니다.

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

## 텔레그램 봇

텔레그램에서도 같은 AI를 부를 수 있습니다. 봇은 `npm run telegram`으로 실행하는 동안에만 답합니다.

1. 텔레그램에서 @BotFather에게 `/newbot`을 보내 새 봇을 만듭니다. 받은 토큰을 `.env.local`의 `TELEGRAM_BOT_TOKEN`에 넣습니다. 저장소 루트의 `main.py`가 쓰는 토큰은 넣지 마세요. 토큰 하나로는 한 프로그램만 메시지를 받을 수 있어 둘 중 하나가 멈춥니다.

2. 봇을 실행합니다.

```bash
npm run telegram
```

3. 텔레그램에서 봇에게 아무 메시지나 보냅니다. 허용되지 않은 사용자에게 봇은 사용자 ID를 알려 줍니다. 이 번호를 `.env.local`의 `TELEGRAM_ALLOWED_IDS`에 넣고 봇을 다시 시작합니다.

`TELEGRAM_ALLOWED_IDS`는 쉼표로 구분하며, 사용자 ID와 그룹 채팅 ID(음수)를 함께 넣을 수 있습니다. 비워 두면 아무에게도 답하지 않습니다. 사용자 ID를 넣은 사람은 1:1 대화와 봇이 있는 모든 그룹에서 쓸 수 있고, 그룹 ID를 넣으면 그 그룹의 모든 참여자가 쓸 수 있습니다.

| 명령 | 동작 |
| --- | --- |
| `/claude 질문` | Claude만 답변합니다. |
| `/gemini 질문` | Gemini만 답변합니다. |
| `/all 질문` | 둘 다 답변합니다. |
| `/debate 4 주제` | 4턴 동안 번갈아 토론합니다(2~6턴). 턴 수를 빼면 방 설정의 턴 수를 씁니다. |
| `/stop` | 진행 중인 답변을 중지합니다. |
| `/new` | 새 과제를 시작합니다. 현재 대화는 삭제되므로 필요하면 먼저 `/export`로 받으세요. 설정은 유지됩니다. |
| `/settings` | 응답 순서, 역할, 모델, 토론 턴 수를 버튼으로 바꿉니다. |
| `/role claude 역할` | 역할을 직접 씁니다. `/role claude`만 보내면 지금 역할을 보여 줍니다. |
| `/export` | 대화를 `.md` 파일로 받습니다. |
| `/help` | 사용법을 보여 줍니다. |

그룹에서는 `/claude@봇이름 질문`처럼 명령에 봇 이름을 붙이거나, 봇의 메시지에 답장하세요. 개인정보 보호 모드가 켜져 있으면 `@봇이름`만 넣은 메시지는 봇에게 전달되지 않을 수 있습니다. 이때는 명령을 쓰거나 봇을 그룹 관리자로 지정하세요.

- 긴 연결(롱 폴링) 방식으로 메시지를 받으므로, Vercel에서는 지금 구조로 돌릴 수 없습니다.
- 웹과 텔레그램의 대화는 따로 저장됩니다. 웹에서 나눈 대화는 텔레그램에 보이지 않습니다.
- 글만 읽을 수 있습니다. 사진, 음성, 파일은 답변에 쓰이지 않습니다.
- 답변 중에 보낸 메시지는 대기열에 쌓이지 않습니다. 안내를 받으면 답변이 끝난 뒤 다시 보내세요.

## Vercel에 배포하기

이 앱은 Vercel Hobby 요금제의 시간 제한(함수 최대 300초)에 맞춰 설정되어 있습니다. 배포는 웹 화면만 대상으로 하며, 텔레그램 봇은 배포하지 않습니다.

1. Vercel에서 이 저장소를 가져옵니다(Add New, Project). Root Directory는 `ai-roundtable`로 지정합니다. 프로덕션 주소에는 기본 브랜치(`main`)의 코드가 올라가므로, 이 폴더가 `main`에 합쳐져 있어야 합니다.
2. 환경 변수 없이 처음 배포합니다. 키가 없어도 배포는 완료됩니다.
3. 프로젝트의 Settings, Deployment Protection에서 Vercel Authentication을 All Deployments로 켭니다.
4. 프로덕션 주소를 개인 정보 보호 창(시크릿 창)에서 엽니다. 로그인을 요구하는지 확인합니다. 로그인을 요구하지 않는다면 키를 넣지 말고 3번을 다시 확인하세요.
5. Settings, Environment Variables에 `ANTHROPIC_API_KEY`와 `GEMINI_API_KEY`를 넣고 다시 배포(Redeploy)합니다.

배포 후 확인할 점은 다음과 같습니다.

- 한 번의 답변은 최대 약 5분입니다. 285초에 도달하면 서버가 멈추고, 그때까지 받은 글을 남기며 시간 제한 안내를 보여 줍니다.
- 요청 본문이 약 4.5MB를 넘으면 거절됩니다. 대화가 아주 길어지면 새 방에서 이어 가세요.
- 대화는 브라우저와 주소별로 저장됩니다. 항상 고정된 프로덕션 주소로 접속하세요. 다른 주소로 들어가면 다른 대화가 보입니다.
- 이 배포 방식은 아직 Vercel에서 직접 시험하지 않았습니다.

## 모델 바꾸기

모델 목록은 `CLAUDE_MODELS`와 `GEMINI_MODELS`로 덮어쓸 수 있습니다. 형식은 `모델ID|표시이름`이며, 여러 개는 쉼표로 구분합니다. `|표시이름`은 생략할 수 있습니다.

```bash
CLAUDE_MODELS=claude-opus-5-6|Claude Opus 5.6,claude-sonnet-5-6|Claude Sonnet 5.6
GEMINI_MODELS=gemini-4-hydrogen|Gemini 4 Hydrogen,gemini-4-neon|Gemini 4 Neon
```

- 목록의 첫 번째 모델이 기본값입니다. 두 변수를 비워 두면 `lib/models.ts`의 `DEFAULT_MODELS`를 씁니다.
- 로컬에서는 `.env.local`에 넣고, 개발 서버와 텔레그램 봇을 껐다가 다시 실행합니다. 환경 변수는 시작할 때 읽습니다.
- Vercel에서는 같은 변수를 프로젝트의 Environment Variables에 넣고 다시 배포합니다. 변수를 바꾸기만 하고 다시 배포하지 않으면 적용되지 않습니다.

## 구조

```
ai-roundtable/
├── app/
│   ├── api/
│   │   ├── chat/claude/route.ts  Claude 요청 처리 (maxDuration 300초)
│   │   ├── chat/gemini/route.ts  Gemini 요청 처리 (maxDuration 300초)
│   │   └── config/route.ts       모델 목록, 키 설정 여부, Vercel 실행 여부 (키 값은 내보내지 않음)
│   └── layout.tsx, page.tsx      레이아웃과 채팅 화면 진입점
├── components/
│   ├── chat-app.tsx              화면 조립 (사이드바, 대화, 입력창, 설정)
│   ├── composer.tsx              입력창, 호출 방식, @멘션 자동완성, 중지 버튼
│   ├── settings-panel.tsx        순서, 역할 조합, 모델, 역할 문구
│   ├── message-item.tsx, markdown.tsx  발언 표시, 마크다운과 코드 블록 렌더링
│   └── sidebar.tsx               방 목록, 추가, 이름 변경, 삭제
├── lib/
│   ├── reply.ts                  키 확인, 모델 확인, 프롬프트 조립, AI 호출 (웹과 텔레그램 공용)
│   ├── providers/                claude.ts, gemini.ts: SDK 호출 / provider.ts: 공통 오류 처리와 Vercel 판별
│   ├── chat-route.ts             /api/chat/* 요청 검증, NDJSON 스트리밍, Vercel 시간 제한 처리
│   ├── orchestrator.ts           호출 순서 계획 (planReplies, debateSteps, runPlan)
│   ├── use-roundtable.ts         방 상태와 답변 실행을 묶는 React 훅
│   ├── chat-client.ts            /api/chat/* 호출과 NDJSON 읽기
│   ├── context.ts                발언 표기, 시스템 프롬프트, 차례별 안내문
│   ├── split-markdown.ts         긴 답변을 나눠 그릴 때 쓰는 마크다운 분할
│   ├── mentions.ts               @멘션 파싱과 자동완성 후보
│   ├── models.ts                 기본 모델 목록과 환경 변수 덮어쓰기
│   ├── presets.ts                역할 조합 프리셋
│   ├── storage.ts                LocalStorage 저장과 복원
│   ├── export.ts                 Markdown 내보내기
│   └── types.ts                  공용 타입과 턴 수 범위(2~6)
├── telegram/                     텔레그램 봇 (bot.ts 진입점, handlers.ts 명령 처리 외)
├── tests/                        핵심 로직과 텔레그램 봇 테스트
├── vercel.json                   Vercel 함수 설정 (연결 취소 지원)
└── .env.local.example            키와 텔레그램 설정 입력 가이드
```

메시지는 다음 순서로 흐릅니다. 사용자가 보내면 `planReplies`가 입력 내용과 방 설정으로 호출할 AI와 차례를 정합니다. 각 차례마다 브라우저는 `/api/chat/claude` 또는 `/api/chat/gemini`에 모델, 역할, 발언 기록, 차례 정보를 보냅니다. 서버는 `lib/reply.ts`에서 키와 모델을 확인하고 `buildPrompt`로 발언마다 `[User]: `, `[Claude]: `, `[Gemini]: ` 이름표를 붙인 기록을 만든 뒤 AI를 호출합니다. 응답은 NDJSON 한 줄씩(`delta`, `done`, `error`) 브라우저로 흘러와 실시간으로 표시됩니다. 텔레그램 봇도 같은 `lib/reply.ts`를 호출합니다.

## 데이터와 보안

- API 키는 서버에서만 읽습니다. 브라우저와 텔레그램 채팅에는 키 값이 나가지 않습니다. `/api/config`는 키 설정 여부만 알려 줍니다.
- 웹의 대화는 브라우저의 LocalStorage에 방마다 저장됩니다. 새로고침해도 남지만, 다른 브라우저나 컴퓨터와는 공유되지 않습니다.
- 텔레그램의 대화는 봇을 실행한 컴퓨터의 `data/telegram/` 폴더에 채팅방마다 JSON 파일로 저장됩니다.
- AI를 호출할 때 대화 기록 전체가 Anthropic(Claude)과 Google(Gemini)로 전송됩니다. 민감한 내용은 이 점을 감안해 입력하세요.
- Gemini 호출은 `store: false`로 보내 대화를 Google 서버에 저장하지 않도록 요청합니다.
- 개발 서버와 `npm start`는 localhost에만 열립니다. 이 앱에는 자체 로그인이 없으므로, 배포는 Vercel Authentication으로 모든 배포를 보호한 상태에서만 하세요.
- 텔레그램 봇은 `TELEGRAM_ALLOWED_IDS`에 있는 사용자와 그룹에만 답합니다. 목록이 비어 있으면 아무에게도 답하지 않습니다.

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
