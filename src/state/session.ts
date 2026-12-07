import type { Env } from "../env";
import { CONFIG } from "../config";
import { EMPTY_COVERAGE } from "../lib/coverage";
import type { Session } from "../types";

/**
 * Hot conversation state in KV (docs/02, docs/03). Interface is deliberately
 * DO-shaped (load/save around a single chat key) so a Durable Object can be
 * swapped in if write races ever matter.
 */
const key = (chatId: number) => `sess:${chatId}`;

export function emptySession(): Session {
  return {
    phase: "idle",
    dreamId: null,
    questionCount: 0,
    coverage: { ...EMPTY_COVERAGE },
    history: [],
  };
}

export async function loadSession(env: Env, chatId: number): Promise<Session> {
  const raw = await env.KV.get(key(chatId), "json");
  return (raw as Session) ?? emptySession();
}

export async function saveSession(env: Env, chatId: number, session: Session): Promise<void> {
  session.history = session.history.slice(-CONFIG.conversation.historyWindow);
  await env.KV.put(key(chatId), JSON.stringify(session), {
    expirationTtl: CONFIG.conversation.sessionTtlSeconds,
  });
}

export async function clearSession(env: Env, chatId: number): Promise<void> {
  await env.KV.delete(key(chatId));
}

// --------------------------------------------------------- idempotency keys

/** True if this marker was newly set (i.e. the action should proceed). */
export async function once(env: Env, marker: string, ttlSeconds = 86_400): Promise<boolean> {
  const k = `once:${marker}`;
  const existing = await env.KV.get(k);
  if (existing) return false;
  await env.KV.put(k, "1", { expirationTtl: ttlSeconds });
  return true;
}

/**
 * Un-claim a `once()` marker. Callers that claim a marker and then fail to
 * complete the guarded action (e.g. a Telegram send throws after `once()`
 * already returned true) must call this so a future retry can try again —
 * otherwise the marker permanently looks "already done" even though nothing
 * was ever delivered.
 */
export async function clearOnce(env: Env, marker: string): Promise<void> {
  await env.KV.delete(`once:${marker}`);
}

/**
 * Runs `send` at most once per marker — the safe form of the once()-guarded
 * delivery pattern used throughout the pipeline (send an artifact to
 * Telegram exactly once). If `send` throws, the claim is rolled back so a
 * future retry can actually attempt delivery again, instead of the marker
 * permanently reading "already sent" for something that never arrived.
 */
export async function sendOnce(
  env: Env,
  marker: string,
  send: () => Promise<unknown>,
  ttlSeconds = 86_400,
): Promise<void> {
  if (!(await once(env, marker, ttlSeconds))) return;
  try {
    await send();
  } catch (err) {
    await clearOnce(env, marker);
    throw err;
  }
}
