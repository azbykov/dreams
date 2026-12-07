import type { Env } from "../env";
import { CONFIG } from "../config";
import { Repo } from "../db/repo";
import { OpenAIClient } from "../providers/openai";
import { runInsightGenerator } from "../agents";
import { once } from "../state/session";
import { TelegramApi } from "../telegram/api";
import { COPY, KB, renderInsight } from "../telegram/ui";
import type { WeeklyInsight } from "../types";

// ------------------------------------------------- hourly morning check-ins

/** Runs every hour; messages users whose *local* time matches their chosen hour. */
export async function runMorningCheckins(env: Env): Promise<void> {
  const repo = new Repo(env);
  const users = await repo.usersWithCheckin();
  const now = new Date();

  for (const user of users) {
    let localHour: number;
    try {
      localHour = Number(
        new Intl.DateTimeFormat("en", { timeZone: user.timezone, hour: "numeric", hour12: false }).format(now),
      );
    } catch {
      localHour = now.getUTCHours();
    }
    if (localHour !== user.prefs.morning_checkin.hour) continue;

    // one check-in per user per day, even if the cron double-fires
    const day = now.toISOString().slice(0, 10);
    if (!(await once(env, `checkin:${user.id}:${day}`))) continue;

    await env.TASKS.send({ type: "checkin.morning", userId: user.id, chatId: user.tg_chat_id });
  }
}

export async function sendMorningCheckin(env: Env, msg: { userId: string; chatId: number }): Promise<void> {
  await TelegramApi.from(env).sendMessage(msg.chatId, COPY.morningCheckin, {
    replyMarkup: KB.morning,
    disableNotification: true,
  });
}

// ------------------------------------------------------- weekly insights

/** Sunday cron: fan out one insight task per user active this week. */
export async function fanOutWeeklyInsights(env: Env): Promise<void> {
  const repo = new Repo(env);
  const end = new Date().toISOString().slice(0, 10);
  const start = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
  const users = await repo.usersActiveBetween(start, end);

  for (const user of users) {
    await env.TASKS.send({
      type: "insights.weekly",
      userId: user.id,
      chatId: user.tg_chat_id,
      periodStart: start,
      periodEnd: end,
    });
  }
}

export async function generateWeeklyInsight(
  env: Env,
  msg: { userId: string; chatId: number; periodStart: string; periodEnd: string },
): Promise<void> {
  const repo = new Repo(env);
  const user = await repo.getUser(msg.userId);
  if (!user) return;

  const stats = (await repo.weeklyStats(msg.userId, msg.periodStart, msg.periodEnd)) as {
    dream_count?: number;
  } | null;

  if (!stats || (stats.dream_count ?? 0) < CONFIG.insights.minDreamsForWeekly) {
    // On-demand /insights with a thin week still deserves a warm answer.
    if (await once(env, `insight-thin:${msg.userId}:${msg.periodStart}`, 6 * 3600)) {
      await TelegramApi.from(env).sendMessage(
        msg.chatId,
        "This week was quiet in your journal — too quiet for patterns. Bring me a dream or two and next Sunday will have more to say. 🌙",
      );
    }
    return;
  }

  const insight: WeeklyInsight = await runInsightGenerator(OpenAIClient.from(env), {
    stats,
    language: user.language,
    firstName: user.first_name,
  });

  // unique(user, kind, period_start) prevents duplicate rows (docs/03); the
  // once-marker (1h TTL) lets an on-demand /insights re-show an existing week
  // without queue retries double-sending.
  await repo.saveInsight(msg.userId, "weekly", msg.periodStart, msg.periodEnd, insight, stats);
  if (await once(env, `insight-sent:${msg.userId}:${msg.periodStart}`, 3600)) {
    await TelegramApi.from(env).sendMessage(msg.chatId, renderInsight(insight));
  }
}
