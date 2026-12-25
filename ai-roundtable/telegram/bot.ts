import { Bot, GrammyError, HttpError } from "grammy";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { hasKey } from "../lib/reply.ts";
import { AI_NAME } from "../lib/types.ts";
import { parseAllowedIds } from "./access.ts";
import { COMMANDS } from "./commands.ts";
import { createHandlers } from "./handlers.ts";
import { log } from "./log.ts";
import { Outbox } from "./outbox.ts";
import { Rooms } from "./rooms.ts";
import { Runner } from "./runner.ts";

const DATA_DIR = fileURLToPath(new URL("../data/telegram/", import.meta.url));
const SHUTDOWN_LIMIT = 8000;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const token =
  process.env.TELEGRAM_BOT_TOKEN?.trim() ||
  fail("TELEGRAM_BOT_TOKEN이 없습니다. 텔레그램의 @BotFather에서 봇을 만들고 받은 토큰을 .env.local에 넣으세요.");

const { ids: allowed, invalid } = parseAllowedIds(process.env.TELEGRAM_ALLOWED_IDS);
if (invalid.length > 0) console.warn("TELEGRAM_ALLOWED_IDS에 숫자가 아닌 값이 있어 건너뜁니다. @이름이 아니라 숫자 ID를 넣으세요.");
if (allowed.size === 0)
  console.warn("TELEGRAM_ALLOWED_IDS가 비어 있어 아무에게도 답하지 않습니다. 봇에게 메시지를 보내면 넣어야 할 ID를 알려 줍니다.");
for (const ai of ["claude", "gemini"] as const)
  if (!hasKey(ai)) console.warn(`${AI_NAME[ai]} API 키가 없어 ${AI_NAME[ai]}는 답하지 않습니다.`);

const bot = new Bot(token, {
  // 응답 없는 연결에 묶이지 않게 한다. 새 메시지를 기다리는 요청(30초)보다는 길어야 한다.
  client: { apiRoot: process.env.TELEGRAM_API_ROOT?.trim().replace(/\/+$/, "") || undefined, timeoutSeconds: 60 },
});
const out = new Outbox(bot.api);
const rooms = new Rooms(DATA_DIR);
const runner = new Runner(rooms, out);

/** 다시 시도해도 풀리지 않는 텔레그램 오류의 안내. 나머지는 undefined */
function explain(error: unknown): string | undefined {
  if (!(error instanceof GrammyError)) return undefined;
  if (error.error_code === 401 || error.error_code === 404)
    return "텔레그램이 토큰을 거부했습니다. .env.local의 TELEGRAM_BOT_TOKEN이 @BotFather에서 받은 토큰과 같은지 확인하세요.";
  if (error.error_code === 409)
    return "같은 토큰을 쓰는 봇이 이미 실행 중입니다. 그 프로그램을 끄거나 @BotFather에서 이 앱에만 쓸 새 봇을 만드세요. 토큰 하나로는 한 프로그램만 메시지를 받을 수 있습니다.";
}

let stoppingSince = 0;
async function shutdown(code: number) {
  // 기다리는 중에 다시 Ctrl+C를 누르면 바로 끝낸다. npm이 같은 신호를 한 번 더 전달하므로 곧바로 온 것은 무시한다.
  if (stoppingSince) {
    if (Date.now() - stoppingSince > 1000) process.exit(1);
    return;
  }
  stoppingSince = Date.now();
  const settled = Promise.allSettled([runner.stopAll(), bot.stop()]);
  await Promise.race([settled, sleep(SHUTDOWN_LIMIT)]);
  process.exit(code);
}

for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    if (!stoppingSince) console.log("답변을 멈추고 저장한 뒤 종료합니다.");
    void shutdown(0);
  });
// Node의 기본 출력은 오류 객체에 든 토큰과 대화 내용까지 찍으므로 직접 줄여서 남긴다.
process.on("unhandledRejection", (error) => log("처리하지 못한 오류", error));
process.on("uncaughtException", (error) => {
  log("예상하지 못한 오류로 종료합니다", error);
  void shutdown(1);
});

/** 인터넷이 끊겨 있으면 연결될 때까지 기다린다. */
async function connect() {
  for (let told = false; ; ) {
    try {
      return await bot.api.getMe();
    } catch (error) {
      const reason = explain(error);
      if (reason) fail(reason);
      if (!told) log("텔레그램에 연결하지 못했습니다. 인터넷 연결을 확인하세요. 연결될 때까지 계속 시도합니다", error);
      told = true;
      await sleep(error instanceof HttpError ? 5000 : 10_000);
    }
  }
}

bot.botInfo = await connect();
const { id, username = String(id) } = bot.botInfo;
const handlers = createHandlers({ me: { id, username }, allowed, rooms, runner, out });

// 답변을 기다리는 동안에도 다른 방의 메시지와 중지 요청을 받아야 하므로 처리가 끝나기를 기다리지 않는다.
bot.on("message", (ctx) => {
  handlers.message(ctx.message).catch((error) => log("메시지 처리 오류", error));
});
bot.on("callback_query", (ctx) => {
  handlers.callback(ctx.callbackQuery).catch((error) => log("버튼 처리 오류", error));
});
bot.catch(({ error }) => log("업데이트 처리 오류", error));

bot.api.setMyCommands(COMMANDS).catch((error) => log("명령 목록을 등록하지 못했습니다", error));

try {
  await bot.start({
    allowed_updates: ["message", "callback_query"],
    onStart: (me) => console.log(`@${me.username} 봇이 실행 중입니다. 텔레그램에서 메시지를 보내 보세요. 끝내려면 Ctrl+C를 누르세요.`),
  });
} catch (error) {
  const reason = explain(error);
  if (reason) console.error(reason);
  else log("텔레그램 연결이 끊겨 종료합니다", error);
  await shutdown(1);
}
