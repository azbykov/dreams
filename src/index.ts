import type { Env } from "./env";
import { CONFIG } from "./config";
import type { TaskMessage } from "./types";
import { verifyMediaSig } from "./lib/sign";
import { routeUpdate } from "./telegram/router";
import { notifyDreamFailed, processDream } from "./pipeline/dreamPipeline";
import { generateImage, pollVideo, startVideo } from "./pipeline/media";
import {
  fanOutWeeklyInsights,
  generateWeeklyInsight,
  runMorningCheckins,
  sendMorningCheckin,
} from "./pipeline/scheduled";

export default {
  // ------------------------------------------------------------------ fetch
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/healthz") {
      const ok = Boolean(env.KV && env.MEDIA && env.TASKS && env.TELEGRAM_BOT_TOKEN);
      return new Response(ok ? "ok" : "misconfigured", { status: ok ? 200 : 500 });
    }

    if (url.pathname === "/telegram/webhook" && request.method === "POST") {
      if (request.headers.get("x-telegram-bot-api-secret-token") !== env.TELEGRAM_WEBHOOK_SECRET) {
        return new Response("forbidden", { status: 403 });
      }
      let update: { update_id: number };
      try {
        update = await request.json();
      } catch {
        return new Response("ok"); // never make Telegram retry a poison body
      }

      // Dedupe webhook redeliveries (docs/02)
      const dedupeKey = `upd:${update.update_id}`;
      if (await env.KV.get(dedupeKey)) return new Response("ok");
      await env.KV.put(dedupeKey, "1", { expirationTtl: 600 });

      try {
        await routeUpdate(env, ctx, update);
      } catch (err) {
        // Always 200: Telegram retries would re-run the failure verbatim.
        console.error("webhook error", err);
      }
      return new Response("ok");
    }

    // Signed R2 media serving (docs/08)
    if (url.pathname.startsWith("/media/") && request.method === "GET") {
      const key = decodeURIComponent(url.pathname.slice("/media/".length));
      const valid = await verifyMediaSig(
        env.TELEGRAM_WEBHOOK_SECRET,
        key,
        url.searchParams.get("exp"),
        url.searchParams.get("sig"),
      );
      if (!valid) return new Response("forbidden", { status: 403 });
      const obj = await env.MEDIA.get(key);
      if (!obj) return new Response("not found", { status: 404 });
      return new Response(obj.body, {
        headers: {
          "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream",
          "cache-control": "private, max-age=3600",
        },
      });
    }

    return new Response("not found", { status: 404 });
  },

  // ------------------------------------------------------------------ queue
  async queue(batch: MessageBatch<TaskMessage>, env: Env): Promise<void> {
    for (const message of batch.messages) {
      const task = message.body;
      try {
        switch (task.type) {
          case "dream.process":
            await processDream(env, task);
            break;
          case "media.image":
            await generateImage(env, task);
            break;
          case "media.video.start":
            await startVideo(env, task);
            break;
          case "media.video.poll": {
            const { stillRunning } = await pollVideo(env, task);
            if (stillRunning) {
              // Cloudflare Queues lets the LAST call on a message win — an
              // unconditional ack() below would silently cancel this retry.
              message.retry({ delaySeconds: CONFIG.media.videoPollDelaySeconds });
              continue;
            }
            break;
          }
          case "insights.weekly":
            await generateWeeklyInsight(env, task);
            break;
          case "checkin.morning":
            await sendMorningCheckin(env, task);
            break;
        }
        message.ack();
      } catch (err) {
        console.error(`task ${task.type} attempt ${message.attempts} failed`, err);
        if (message.attempts >= 3 && "dreamId" in task) {
          // Terminal for any dream-artifact task (structure, memory, image,
          // video start/poll): apologize with a retry button and stop
          // retrying — surprise artifacts arriving after an apology are
          // worse than the user tapping 🔁 (which resumes idempotently).
          try {
            await notifyDreamFailed(env, task.dreamId, task.chatId);
          } catch (notifyErr) {
            console.error("failed to notify user of pipeline failure", notifyErr);
          }
          message.ack();
          continue;
        }
        message.retry({ delaySeconds: Math.min(60 * message.attempts, 300) });
      }
    }
  },

  // -------------------------------------------------------------- scheduled
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    if (controller.cron === "0 * * * *") {
      ctx.waitUntil(runMorningCheckins(env));
    } else if (controller.cron === "0 17 * * SUN") {
      ctx.waitUntil(fanOutWeeklyInsights(env));
    }
  },
} satisfies ExportedHandler<Env, TaskMessage>;
