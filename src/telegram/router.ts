import type { Env } from "../env";
import { CONFIG } from "../config";
import { Repo } from "../db/repo";
import { OpenAIClient } from "../providers/openai";
import { runConversationAgent } from "../agents";
import { isSufficient, mergeCoverage } from "../lib/coverage";
import { escapeHtml, truncate } from "../lib/text";
import { clearSession, loadSession, saveSession } from "../state/session";
import { TelegramApi } from "./api";
import { ingestPhoto, ingestVoice } from "./ingest";
import { COPY, KB } from "./ui";
import type { Session, UserRow } from "../types";

// Telegram update shapes (only the fields we read)
interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: {
    id: string;
    data?: string;
    from: TgFrom;
    message?: { chat: { id: number }; message_id: number };
  };
}
interface TgFrom {
  id: number;
  first_name?: string;
  username?: string;
  language_code?: string;
}
interface TgMessage {
  message_id: number;
  from?: TgFrom;
  chat: { id: number };
  text?: string;
  caption?: string;
  voice?: { file_id: string; duration: number };
  photo?: Array<{ file_id: string; width: number }>;
}

export async function routeUpdate(env: Env, ctx: ExecutionContext, update: TgUpdate): Promise<void> {
  if (update.callback_query) return handleCallback(env, ctx, update.callback_query);
  if (update.message) return handleMessage(env, ctx, update.message);
}

// ---------------------------------------------------------------- messages

async function handleMessage(env: Env, ctx: ExecutionContext, msg: TgMessage): Promise<void> {
  const from = msg.from;
  if (!from) return;
  const chatId = msg.chat.id;
  const tg = TelegramApi.from(env);
  const repo = new Repo(env);

  const { user, isNew } = await repo.getOrCreateUser({
    id: from.id,
    chatId,
    firstName: from.first_name,
    username: from.username,
    language: from.language_code,
  });

  const text = msg.text?.trim() ?? "";

  if (text === "/start") {
    await tg.sendMessage(chatId, COPY.welcome(user.first_name));
    await tg.sendMessage(chatId, COPY.stylePrompt, { replyMarkup: KB.styles });
    return;
  }
  if (isNew) {
    // First contact without /start — often already a dream. Welcome them,
    // then fall through and honor whatever they shared.
    await tg.sendMessage(chatId, COPY.welcome(user.first_name));
  }

  if (text.startsWith("/")) return handleCommand(env, tg, repo, user, chatId, text);

  await tg.sendChatAction(chatId, "typing");

  // --- resolve message content (text / voice / photo) --------------------
  const session = await loadSession(env, chatId);
  const needsDream = !session.dreamId;

  // Media ingestion needs a dreamId for R2 pathing; create eagerly for media,
  // lazily (post-agent) for plain text so small talk doesn't mint dream rows.
  let dreamId = session.dreamId;
  let userText = text;
  let media: { kind: "voice" | "photo"; r2Key: string } | undefined;

  try {
    if (msg.voice) {
      if (msg.voice.duration > CONFIG.limits.maxVoiceSeconds) {
        await tg.sendMessage(chatId, "That voice note is a little long for me — could you split it up?");
        return;
      }
      if (!dreamId) dreamId = (await repo.createDream(user.id)).id;
      const v = await ingestVoice(env, { fileId: msg.voice.file_id, userId: user.id, dreamId });
      userText = v.text;
      media = { kind: "voice", r2Key: v.r2Key };
    } else if (msg.photo?.length) {
      if (!dreamId) dreamId = (await repo.createDream(user.id)).id;
      const largest = msg.photo[msg.photo.length - 1]!;
      const p = await ingestPhoto(env, {
        fileId: largest.file_id,
        userId: user.id,
        dreamId,
        caption: msg.caption,
      });
      userText = p.text;
      media = { kind: "photo", r2Key: p.r2Key };
    }
  } catch (err) {
    console.error("ingest failed", err);
    await tg.sendMessage(chatId, "I couldn't quite catch that — could you tell me in words?");
    return;
  }

  if (!userText) return;

  // --- conversation agent -------------------------------------------------
  const history = [...session.history, { role: "user" as const, content: userText }];
  const recall = await repo.recallForUser(user.id);

  let turn;
  try {
    turn = await runConversationAgent(OpenAIClient.from(env), {
      history,
      coverage: session.coverage,
      questionCount: session.questionCount,
      recall,
      firstName: user.first_name,
    });
  } catch (err) {
    console.error("conversation agent failed", err);
    await tg.sendMessage(chatId, "Give me just a moment — my thoughts scattered. Tell me again?");
    return;
  }

  // --- safety: distress overrides everything (docs/10) --------------------
  if (turn.flag === "distress") {
    await tg.sendMessage(chatId, COPY.distress);
    await clearSession(env, chatId);
    return;
  }

  // --- small talk: reply without creating a dream -------------------------
  if (turn.flag === "not_a_dream" && needsDream && !media) {
    await tg.sendMessage(chatId, turn.reply);
    return;
  }

  // --- it's dream material: ensure the dream exists and persist -----------
  if (!dreamId) dreamId = (await repo.createDream(user.id)).id;
  const did = dreamId;

  const coverage = mergeCoverage(session.coverage, turn.coverage);
  const askedQuestion = !turn.ready;
  const questionCount = session.questionCount + (askedQuestion ? 1 : 0);
  const ready =
    turn.ready || isSufficient(coverage, questionCount, CONFIG.conversation.maxFollowUpQuestions);

  const next: Session = {
    phase: ready ? "confirming" : "capturing",
    dreamId: did,
    questionCount,
    coverage,
    history: [...history, { role: "companion", content: turn.reply }],
  };

  ctx.waitUntil(
    (async () => {
      await repo.appendRawText(did, userText);
      await repo.addMessage(did, "user", userText, media);
      await repo.addMessage(did, "companion", turn.reply);
      if (turn.flag === "forget_request") {
        await repo.addMessage(did, "system", `The dreamer asked to forget something in their last message — retract the matching fact.`);
      }
      if (ready) await repo.setDreamStatus(did, "ready");
      await saveSession(env, chatId, next);
    })(),
  );

  await tg.sendMessage(chatId, turn.reply, ready ? { replyMarkup: KB.explore(did) } : undefined);
}

// ---------------------------------------------------------------- commands

async function handleCommand(
  env: Env,
  tg: TelegramApi,
  repo: Repo,
  user: UserRow,
  chatId: number,
  text: string,
): Promise<void> {
  const [cmd, ...args] = text.split(/\s+/);

  switch (cmd) {
    case "/privacy":
      await tg.sendMessage(chatId, COPY.privacy);
      return;

    case "/style":
      await tg.sendMessage(chatId, COPY.stylePrompt, { replyMarkup: KB.styles });
      return;

    case "/cancel": {
      const session = await loadSession(env, chatId);
      if (!session.dreamId) {
        await tg.sendMessage(chatId, "There's nothing mid-thought right now — go ahead, tell me a dream. 🌙");
        return;
      }
      await clearSession(env, chatId);
      await tg.sendMessage(chatId, "Set aside. Whenever you're ready, tell me what you remember — it'll be a fresh start. 🌙");
      return;
    }

    case "/history": {
      const dreams = await repo.recentDreams(user.id);
      if (!dreams.length) {
        await tg.sendMessage(chatId, "Your journal is still empty — tell me a dream and we'll begin it. 🌙");
        return;
      }
      const lines = dreams.map((d) => {
        const title = d.structured?.title ?? truncate(d.raw_text, 40);
        return `🌙 <b>${escapeHtml(d.dreamed_on)}</b> — ${escapeHtml(title)}`;
      });
      await tg.sendMessage(chatId, `<b>Your recent dreams</b>\n\n${lines.join("\n")}`);
      return;
    }

    case "/insights": {
      const end = new Date().toISOString().slice(0, 10);
      const start = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
      await env.TASKS.send({ type: "insights.weekly", userId: user.id, chatId, periodStart: start, periodEnd: end });
      await tg.sendMessage(chatId, "Let me look back over your week… one moment. ✨");
      return;
    }

    case "/pause":
    case "/resume": {
      const prefs = { ...user.prefs, morning_checkin: { ...user.prefs.morning_checkin, enabled: cmd === "/resume" } };
      await repo.updatePrefs(user.id, prefs);
      await tg.sendMessage(
        chatId,
        cmd === "/pause" ? "I'll stop the morning check-ins. Come find me whenever a dream does. 🌙" : "Morning check-ins are back on. See you at sunrise. 🌙",
      );
      return;
    }

    case "/time": {
      const hour = Number(args[0]);
      if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
        await tg.sendMessage(chatId, "Tell me the hour like this: <code>/time 8</code> — and optionally your timezone: <code>/time 8 Europe/Berlin</code>");
        return;
      }
      const prefs = { ...user.prefs, morning_checkin: { enabled: true, hour } };
      await repo.updatePrefs(user.id, prefs);
      const tz = args[1];
      if (tz) {
        try {
          new Intl.DateTimeFormat("en", { timeZone: tz }); // throws on invalid tz
          await repo.updateTimezone(user.id, tz);
        } catch {
          await tg.sendMessage(chatId, `I don't recognize the timezone "${escapeHtml(tz)}" — I kept your current one.`);
        }
      }
      await tg.sendMessage(chatId, `I'll knock gently at ${hour}:00. 🌙`);
      return;
    }

    case "/export": {
      const dreams = await repo.recentDreams(user.id, 500);
      const archive = JSON.stringify({ exported_at: new Date().toISOString(), dreams }, null, 2);
      await tg.sendDocument(chatId, "dream-journal.json", archive);
      return;
    }

    case "/delete":
      await tg.sendMessage(chatId, COPY.confirmDelete, { replyMarkup: KB.confirmDelete });
      return;

    default:
      await tg.sendMessage(chatId, "I don't know that one — but you can always just tell me a dream. 🌙");
  }
}

// --------------------------------------------------------------- callbacks

async function handleCallback(
  env: Env,
  ctx: ExecutionContext,
  cq: NonNullable<TgUpdate["callback_query"]>,
): Promise<void> {
  const tg = TelegramApi.from(env);
  const repo = new Repo(env);
  const chatId = cq.message?.chat.id;
  const data = cq.data ?? "";
  if (!chatId) {
    await tg.answerCallbackQuery(cq.id);
    return;
  }
  const { user } = await repo.getOrCreateUser({ id: cq.from.id, chatId, firstName: cq.from.first_name });
  const [action, arg] = data.split(":", 2);

  switch (action) {
    case "explore": {
      if (!arg) break;
      await tg.answerCallbackQuery(cq.id, "✨");
      if (cq.message) ctx.waitUntil(tg.editMessageReplyMarkup(chatId, cq.message.message_id).catch(() => {}));
      const dream = await repo.getDream(arg);
      if (!dream || dream.status === "processing" || dream.status === "delivered") return; // double-tap guard
      await repo.setDreamStatus(arg, "processing");
      await env.TASKS.send({ type: "dream.process", dreamId: arg, userId: user.id, chatId });
      await clearSession(env, chatId);
      await tg.sendMessage(chatId, COPY.processingStarted);
      return;
    }

    case "more": {
      await tg.answerCallbackQuery(cq.id);
      const session = await loadSession(env, chatId);
      if (session.dreamId === arg) {
        session.phase = "capturing";
        await saveSession(env, chatId, session);
      }
      await tg.sendMessage(chatId, "I'm listening.");
      return;
    }

    case "retry": {
      if (!arg) break;
      await tg.answerCallbackQuery(cq.id, "🔁");
      await repo.setDreamStatus(arg, "processing");
      await env.TASKS.send({ type: "dream.process", dreamId: arg, userId: user.id, chatId });
      await tg.sendMessage(chatId, COPY.processingStarted);
      return;
    }

    case "style": {
      if (!arg) break;
      await repo.updatePrefs(user.id, { ...user.prefs, art_style: arg });
      await tg.answerCallbackQuery(cq.id, `${arg} it is ✨`);
      await tg.sendMessage(chatId, `Your dreams will be rendered in a <b>${escapeHtml(arg)}</b> style. Change it anytime with /style.\n\nNow — tell me a dream.`);
      return;
    }

    case "checkin":
      await tg.answerCallbackQuery(cq.id);
      await tg.sendMessage(chatId, COPY.nothingToday);
      return;

    case "delete": {
      await tg.answerCallbackQuery(cq.id);
      if (arg === "confirm") {
        await repo.deleteUserData(user.id);
        await clearSession(env, chatId);
        // Purge R2 media by prefix
        ctx.waitUntil(
          (async () => {
            let cursor: string | undefined;
            do {
              const list = await env.MEDIA.list({ prefix: `u/${user.id}/`, cursor });
              if (list.objects.length) await env.MEDIA.delete(list.objects.map((o) => o.key));
              cursor = list.truncated ? list.cursor : undefined;
            } while (cursor);
          })(),
        );
        await tg.sendMessage(chatId, COPY.deleted);
      } else {
        await tg.sendMessage(chatId, "Good. They're safe with me. 🌙");
      }
      return;
    }
  }
  await tg.answerCallbackQuery(cq.id);
}
