import type { Env } from "../env";
import { OpenAIClient } from "../providers/openai";
import { TelegramApi } from "./api";

// Input media → text (docs/08): voice is transcribed, photos are described.
// Both are stored in R2 for the journal and folded into the dream's raw text.

export async function ingestVoice(
  env: Env,
  input: { fileId: string; userId: string; dreamId: string },
): Promise<{ text: string; r2Key: string }> {
  const tg = TelegramApi.from(env);
  const url = await tg.getFileUrl(input.fileId, env.TELEGRAM_BOT_TOKEN);
  const audio = await (await fetch(url)).arrayBuffer();

  const r2Key = `u/${input.userId}/d/${input.dreamId}/voice-${Date.now()}.oga`;
  await env.MEDIA.put(r2Key, audio, { httpMetadata: { contentType: "audio/ogg" } });

  const text = await OpenAIClient.from(env).transcribe(audio, "voice.ogg");
  return { text, r2Key };
}

export async function ingestPhoto(
  env: Env,
  input: { fileId: string; userId: string; dreamId: string; caption?: string },
): Promise<{ text: string; r2Key: string }> {
  const tg = TelegramApi.from(env);
  const url = await tg.getFileUrl(input.fileId, env.TELEGRAM_BOT_TOKEN);
  const bytes = await (await fetch(url)).arrayBuffer();

  const r2Key = `u/${input.userId}/d/${input.dreamId}/upload-${Date.now()}.jpg`;
  await env.MEDIA.put(r2Key, bytes, { httpMetadata: { contentType: "image/jpeg" } });

  // Data URL rather than the Telegram file URL — the file URL embeds the bot token.
  const b64 = arrayBufferToBase64(bytes);
  const description = await OpenAIClient.from(env).describeImage(
    `data:image/jpeg;base64,${b64}`,
    "This is a note, sketch or screenshot related to someone's dream. Describe faithfully what it contains — transcribe any legible text, describe any drawing. Be concise.",
  );
  const caption = input.caption ? `The dreamer wrote with it: "${input.caption}". ` : "";
  return { text: `[from the dreamer's sketch/notes] ${caption}${description}`, r2Key };
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
