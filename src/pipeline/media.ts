import type { Env } from "../env";
import { Repo } from "../db/repo";
import { signMediaUrl } from "../lib/sign";
import { OpenAIClient } from "../providers/openai";
import { videoProviderFrom } from "../providers/video";
import { sendOnce } from "../state/session";
import { TelegramApi } from "../telegram/api";
import { COPY, KB } from "../telegram/ui";
import type { ArtDirection, Storyboard } from "../types";

// ------------------------------------------------------------------- image

export async function generateImage(
  env: Env,
  msg: { dreamId: string; userId: string; chatId: number },
): Promise<void> {
  const repo = new Repo(env);
  const existing = await repo.findAsset(msg.dreamId, "image");

  const board = await repo.getStoryboard(msg.dreamId);
  let r2Key = existing?.status === "ready" ? existing.r2_key : null;

  if (!r2Key) {
    const art = board?.art as ArtDirection | undefined;
    if (!art) throw new Error(`media.image: no art direction for ${msg.dreamId}`);

    const assetId =
      existing?.id ??
      (await repo.createAsset({
        dreamId: msg.dreamId,
        userId: msg.userId,
        kind: "image",
        status: "generating",
        provider: "openai",
        prompt: art.key_image_prompt,
      }));

    const bytes = await OpenAIClient.from(env).generateImage(art.key_image_prompt);
    r2Key = `u/${msg.userId}/d/${msg.dreamId}/image-${assetId}.png`;
    await env.MEDIA.put(r2Key, bytes, { httpMetadata: { contentType: "image/png" } });
    await repo.updateAsset(assetId, { status: "ready", r2_key: r2Key });
  }

  // Decoupled from the "ready" check above (docs/09 incident): a Telegram
  // send that fails after the image is already in R2 must still be retried.
  const key = r2Key;
  await sendOnce(env, `sent:${msg.dreamId}:image`, async () => {
    const url = await signMediaUrl(env.PUBLIC_BASE_URL, env.TELEGRAM_WEBHOOK_SECRET, key);
    const spec = board?.spec as Storyboard | undefined;
    await TelegramApi.from(env).sendPhoto(msg.chatId, url, spec?.logline ?? undefined);
  });
}

// ------------------------------------------------------------------- video

export async function startVideo(
  env: Env,
  msg: { dreamId: string; userId: string; chatId: number },
): Promise<void> {
  const repo = new Repo(env);
  const existing = await repo.findAsset(msg.dreamId, "video");
  if (existing) return; // started already (queue retry / duplicate)

  const board = await repo.getStoryboard(msg.dreamId);
  const prompt = board?.video_prompt;
  if (!prompt) throw new Error(`media.video.start: no video prompt for ${msg.dreamId}`);

  const provider = videoProviderFrom(env);
  const { jobId } = await provider.start(prompt, board?.negative_prompt ?? undefined);
  const assetId = await repo.createAsset({
    dreamId: msg.dreamId,
    userId: msg.userId,
    kind: "video",
    status: "generating",
    provider: provider.name,
    providerJobId: jobId,
    prompt,
  });

  await env.TASKS.send({
    type: "media.video.poll",
    dreamId: msg.dreamId,
    userId: msg.userId,
    chatId: msg.chatId,
    assetId,
    jobId,
  });
}

/**
 * Poll loop rides the queue's delayed retry (docs/08): "running" → caller
 * retries with a delay; exhausted retries land in the DLQ and the catch-all
 * notifies the user. Returns true while the job is still running so the
 * caller (src/index.ts) can call message.retry() — it must NOT also call
 * message.ack() in that case, since Cloudflare Queues lets the last call on
 * a message win, and an ack() would silently cancel the scheduled retry.
 */
export async function pollVideo(
  env: Env,
  msg: { dreamId: string; userId: string; chatId: number; assetId: string; jobId: string },
): Promise<{ stillRunning: boolean }> {
  const repo = new Repo(env);
  const asset = await repo.getAsset(msg.assetId);
  if (!asset) return { stillRunning: false };

  // Skip straight to delivery if the file is already in R2 from a previous
  // attempt — this branch matters when THIS call is itself a retry of a
  // prior attempt that reached R2 but then failed to reach Telegram (see
  // below): status="ready" must not be read as "nothing left to do".
  let r2Key = asset.r2_key;

  if (asset.status !== "ready") {
    const provider = videoProviderFrom(env);
    const result = await provider.poll(msg.jobId);

    if (result.status === "running") {
      return { stillRunning: true };
    }

    if (result.status === "failed") {
      await repo.updateAsset(msg.assetId, { status: "failed", meta: { error: result.error } });
      await TelegramApi.from(env).sendMessage(msg.chatId, COPY.videoFailed, {
        replyMarkup: KB.retry(msg.dreamId),
      });
      return { stillRunning: false };
    }

    // done: pull the video into R2
    const videoRes = await fetch(result.videoUrl);
    if (!videoRes.ok) throw new Error(`video download failed: ${videoRes.status}`);
    r2Key = `u/${msg.userId}/d/${msg.dreamId}/video-${msg.assetId}.mp4`;
    await env.MEDIA.put(r2Key, videoRes.body, { httpMetadata: { contentType: "video/mp4" } });
    await repo.updateAsset(msg.assetId, { status: "ready", r2_key: r2Key });
  }

  // Deliver — deliberately decoupled from the "ready" check above (see
  // sendOnce's doc comment): a Telegram send that fails after the file is
  // already in R2 must still be retried, not permanently marked "sent". This
  // is a real incident: three paid Kling renders got stuck exactly this way.
  if (r2Key) {
    const key = r2Key;
    await sendOnce(env, `sent:${msg.dreamId}:video`, async () => {
      const url = await signMediaUrl(env.PUBLIC_BASE_URL, env.TELEGRAM_WEBHOOK_SECRET, key);
      await TelegramApi.from(env).sendVideo(msg.chatId, url, `🎬 ${COPY.videoReady}`);
    });
  }
  return { stillRunning: false };
}
