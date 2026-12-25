import { InputFile } from "grammy";
import type { CallbackQuery, Message } from "grammy/types";
import { exportFilename, roomToMarkdown } from "../lib/export.ts";
import { debateSteps, planReplies, type Plan } from "../lib/orchestrator.ts";
import { AI_NAME, otherAi, type AiId } from "../lib/types.ts";
import { Cooldown, isAllowed, refusal } from "./access.ts";
import {
  COMMANDS,
  displayName,
  mentionsBot,
  parseCommand,
  parseDebate,
  parseRole,
  repliedMessage,
  stripBotMention,
  withReply,
  type Command,
} from "./commands.ts";
import { join, plain, render, styled } from "./format.ts";
import { placeKey, type Outbox, type Place } from "./outbox.ts";
import type { Rooms } from "./rooms.ts";
import type { Runner } from "./runner.ts";
import { chooseSetting, modelLabel, parseSettings, settingsView } from "./settings.ts";

const REFUSAL_INTERVAL = 10 * 60_000;
/** 이보다 오래된 메시지는 봇이 꺼져 있던 동안 쌓인 것으로 본다. */
const STALE_SECONDS = 120;
/** 텔레그램 앱은 4096자가 넘는 글을 여러 메시지로 나눠 보낸다. 이만큼 길면 이어지는 글이 있는지 잠시 기다린다. */
const LONG_TEXT = 3000;
const LONG_TEXT_WAIT = 1500;

const HELP = `**Claude와 Gemini가 함께 과제를 푸는 방입니다**

**부르기**
- 메시지를 보내면 둘 다 답합니다.
- 메시지에 @claude 또는 @gemini를 넣으면 그 AI만 답합니다.
- 그룹에서는 명령을 쓰거나, 봇을 @멘션하거나, 봇의 메시지에 답장하세요.

**명령**
/claude 질문: Claude만 답변
/gemini 질문: Gemini만 답변
/all 질문: 둘 다 답변
/debate 4 주제: 4턴 동안 번갈아 토론 (2~6턴)
/debate: 지금까지의 대화를 이어서 토론
/stop: 진행 중인 답변 중지
/new: 새 과제 시작 (설정은 유지)
/settings: 응답 순서, 역할, 모델, 토론 턴 수
/role claude 역할: 역할을 직접 쓰기
/export: 대화를 .md 파일로 받기

다른 메시지에 답장하면서 /claude, /gemini, /all, /debate만 보내면 그 메시지를 과제로 씁니다.`;

const USAGE: Record<string, string> = {
  claude: "질문을 함께 보내세요.\n예: /claude 이 계획의 약점은?",
  gemini: "질문을 함께 보내세요.\n예: /gemini 이 계획의 약점은?",
  all: "질문을 함께 보내세요.\n예: /all 주 4일제의 장단점은?",
  debate: "토론할 주제를 함께 보내세요.\n예: /debate 4 주 4일제를 도입해야 할까?",
  role: "역할을 함께 보내세요.\n예: /role claude 스타트업 투자 심사역입니다.\n/role claude만 보내면 지금 역할을 보여 줍니다.",
};

const KNOWN = new Set(["start", ...COMMANDS.map((c) => c.command)]);

interface Pending {
  parts: string[];
  timer: NodeJS.Timeout;
  send: (text: string) => void;
}

interface Deps {
  me: { id: number; username: string };
  allowed: Set<number>;
  rooms: Rooms;
  runner: Runner;
  out: Outbox;
}

export function createHandlers({ me, allowed, rooms, runner, out }: Deps) {
  const cooldown = new Cooldown();
  const pending = new Map<string, Pending>();

  const placeOf = (msg: Message): Place => ({
    chatId: msg.chat.id,
    // 토픽이 없는 그룹도 답장 묶음에 message_thread_id를 붙이므로 토픽 메시지일 때만 쓴다.
    threadId: msg.is_topic_message ? msg.message_thread_id : undefined,
  });

  /** 대신 말한 채널이나 익명 관리자의 from은 모두가 함께 쓰는 계정이라 권한 확인에 쓰지 않는다. */
  const userIdOf = (msg: Message) => (msg.sender_chat ? undefined : msg.from?.id);

  async function message(msg: Message): Promise<void> {
    if (msg.is_automatic_forward || (msg.from?.is_bot && !msg.sender_chat)) return;
    const place = placeOf(msg);
    const isGroup = msg.chat.type !== "private";
    const raw = msg.text ?? msg.caption ?? "";
    const sender = `${placeKey(place)}:${msg.sender_chat?.id ?? msg.from?.id}`;
    const command = parseCommand(raw);

    const waiting = pending.get(sender);
    if (waiting && msg.text && !command) {
      waiting.parts.push(msg.text);
      waiting.timer.refresh();
      return;
    }

    const targeted = command?.target === me.username.toLowerCase();
    if (command?.target && !targeted) return;
    if (isGroup) {
      const known = command && (targeted || KNOWN.has(command.name));
      const replied = !command && raw && repliedMessage(msg)?.from?.id === me.id;
      if (!known && !replied && !(!command && mentionsBot(raw, me.username))) return;
    }

    const replyTo = isGroup ? msg.message_id : undefined;
    const userId = userIdOf(msg);
    if (!isAllowed(allowed, userId, msg.chat.id)) {
      if (cooldown.ready(`refusal:${msg.chat.id}`, REFUSAL_INTERVAL))
        await out.say(place, render(refusal(userId, msg.chat.id)), { replyTo });
      return;
    }

    // 봇이 꺼져 있던 동안 쌓인 메시지에 한꺼번에 답하면 뜻하지 않은 비용이 든다. 대기 메시지를 모두 버리지 않고
    // 보낸 시각으로 거르면 방금 보낸 메시지는 살고, 컴퓨터가 절전에서 깨어났을 때도 같은 규칙이 적용된다.
    if (Date.now() / 1000 - msg.date > STALE_SECONDS) {
      if (cooldown.ready(`stale:${placeKey(place)}`, STALE_SECONDS * 1000))
        await out.say(place, plain("봇이 꺼져 있던 동안 받은 메시지에는 답하지 않습니다. 필요하면 다시 보내 주세요."), { replyTo });
      return;
    }

    if (!msg.text) {
      const media = msg.photo ?? msg.document ?? msg.voice ?? msg.audio ?? msg.video ?? msg.video_note ?? msg.sticker;
      if (media && cooldown.ready(`media:${placeKey(place)}`, 10_000))
        await out.say(place, plain("글만 읽을 수 있습니다. 내용을 글로 보내 주세요."), { replyTo });
      return;
    }

    const run = (text: string) => dispatch(place, msg, command && { ...command, args: text }, text, replyTo);
    const text = command ? command.args : stripBotMention(raw, me.username);
    if (raw.length < LONG_TEXT) return run(text);
    const entry: Pending = {
      parts: [text],
      timer: setTimeout(() => {
        pending.delete(sender);
        entry.send(entry.parts.join("\n"));
      }, LONG_TEXT_WAIT),
      send: (joined) => void run(joined),
    };
    pending.set(sender, entry);
  }

  async function dispatch(place: Place, msg: Message, command: Command | null, text: string, replyTo?: number): Promise<void> {
    const say = (content: string) => out.say(place, plain(content), { replyTo });
    const room = rooms.get(place);

    if (!command) {
      const body = withReply(msg, text, me.id);
      if (!body) return say(USAGE.all);
      return ask(place, msg, body, body, () => planReplies(text, { ...rooms.get(place), mode: "reply" }), replyTo);
    }

    switch (command.name) {
      case "start":
      case "help":
        return out.say(place, render(HELP), { replyTo });

      case "claude":
      case "gemini":
      case "all": {
        const body = withReply(msg, command.args, me.id);
        if (!body) return say(USAGE[command.name]);
        // 다음 차례의 AI도 누구에게 한 말인지 알 수 있도록 지목한 이름을 남긴다.
        const said = command.name === "all" ? body : `@${command.name} ${body}`;
        return ask(place, msg, said, body, () => planReplies(`@${command.name}`, { ...rooms.get(place), mode: "reply" }), replyTo);
      }

      case "debate": {
        const parsed = parseDebate(command.args);
        if ("error" in parsed) return say(parsed.error);
        const turnsOf = () => parsed.turns ?? rooms.get(place).debateTurns;
        const body = withReply(msg, parsed.text, me.id);
        if (body) {
          const plan = () => planReplies(parsed.text, { ...rooms.get(place), mode: "debate", debateTurns: turnsOf() });
          return ask(place, msg, body, body, plan, replyTo);
        }
        if (!room.messages.some((m) => m.text.trim())) return say(USAGE.debate);
        return ask(place, msg, "", "", () => continueDebate(place, turnsOf()), replyTo);
      }

      case "stop":
        return say(runner.stop(place) ? "중지했습니다." : "진행 중인 답변이 없습니다.");

      case "new":
        runner.stop(place);
        rooms.reset(place);
        return say("새 과제를 시작합니다. AI는 이전 대화를 보지 않으며, 설정은 그대로입니다.");

      case "settings": {
        const { content, keyboard } = settingsView(room, {});
        return out.say(place, content, { keyboard, replyTo });
      }

      case "role":
        return role(place, command.args, replyTo);

      case "export": {
        if (!room.messages.some((m) => m.text.trim())) return say("아직 내보낼 대화가 없습니다.");
        const markdown = roomToMarkdown(room, (ai) => modelLabel(room, ai));
        // grammY는 파일 이름을 따옴표 없이 보내므로 이름이 잘릴 수 있는 문자를 바꾼다.
        const filename = exportFilename(room.title).replace(/[\s;]+/g, "_");
        return out.file(place, new InputFile(Buffer.from(markdown, "utf8"), filename), replyTo);
      }

      default:
        return say("모르는 명령입니다. /help를 보내면 쓸 수 있는 명령을 보여 줍니다.");
    }
  }

  /** 마지막으로 말한 AI의 상대부터 이어 간다. */
  function continueDebate(place: Place, turns: number): Plan {
    const room = rooms.get(place);
    const last = room.messages.findLast((m) => m.text.trim());
    if (!last || last.speaker === "user")
      return planReplies(last?.text ?? "", { ...room, mode: "debate", debateTurns: turns });
    return { steps: debateSteps(otherAi(last.speaker), turns), parallel: false, stopOnError: true };
  }

  /** 사용자의 말을 대화에 더하고 답변을 시작한다. said가 비어 있으면 지금까지의 대화로 시작한다. */
  async function ask(place: Place, msg: Message, said: string, title: string, plan: () => Plan, replyTo?: number): Promise<void> {
    for (let run = runner.current(place); run; run = runner.current(place)) {
      if (!run.controller.signal.aborted)
        return out.say(
          place,
          plain("아직 답변하는 중이라 이 메시지는 전달하지 않았습니다. 답변이 끝난 뒤 다시 보내거나, /stop으로 중지하세요."),
          { replyTo },
        );
      // 방금 중지한 답변이 대화에 정리될 때까지 기다린다.
      await run.done;
    }
    const isGroup = msg.chat.type !== "private";
    if (said) rooms.addUserMessage(place, isGroup ? `${displayName(msg)}: ${said}` : said, title);
    runner.start(place, plan());
  }

  function role(place: Place, args: string, replyTo?: number): Promise<void> {
    const room = rooms.get(place);
    const show = (ai: AiId) =>
      join(styled("bold", `${AI_NAME[ai]}의 역할`), plain(`\n${room.ai[ai].systemPrompt.trim() || "지정 안 함"}`));
    if (!args)
      return out.say(place, join(show("claude"), plain("\n\n"), show("gemini"), plain(`\n\n${USAGE.role}`)), { replyTo });
    const parsed = parseRole(args);
    if (!parsed) return out.say(place, plain(USAGE.role), { replyTo });
    if (!parsed.role) return out.say(place, show(parsed.ai), { replyTo });
    room.ai[parsed.ai].systemPrompt = parsed.role;
    rooms.save(place);
    return out.say(place, join(plain("바꿨습니다. 다음 답변부터 적용됩니다.\n\n"), show(parsed.ai)), { replyTo });
  }

  async function callback(query: CallbackQuery): Promise<void> {
    // 버튼을 누른 지 오래되면 텔레그램이 답을 거부하지만, 표시만 안 될 뿐이라 무시한다.
    const answer = (text?: string, alert = false) =>
      void out.api.answerCallbackQuery(query.id, { text, show_alert: alert }).catch(() => {});
    const msg = query.message;
    if (!msg || !isAllowed(allowed, query.from.id, msg.chat.id)) return answer("이 봇을 쓸 권한이 없습니다.", true);
    if (msg.date === 0) return answer("오래된 버튼입니다. 명령을 다시 보내세요.");
    const place = placeOf(msg);
    const data = query.data ?? "";

    if (data.startsWith("stop:")) {
      if (runner.stop(place, data.slice(5))) return answer("중지했습니다.");
      answer("이미 끝난 답변입니다.");
      // 봇이 갑자기 꺼져 버튼이 남은 메시지를 정리한다. 진행 중인 다른 답변의 버튼과는 상관없다.
      await out.attempt(place.chatId, () => out.api.editMessageReplyMarkup(place.chatId, msg.message_id));
      return;
    }

    const action = parseSettings(data);
    if (!action) return answer("오래된 버튼입니다. /settings를 다시 보내세요.");
    if (action.menu !== undefined && action.choice !== undefined) {
      chooseSetting(rooms.get(place), action.menu, action.choice);
      rooms.save(place);
      answer("바꿨습니다.");
      return out.edit(place, msg.message_id, () => settingsView(rooms.get(place), {}));
    }
    answer();
    return out.edit(place, msg.message_id, () => settingsView(rooms.get(place), action));
  }

  return { message, callback };
}
