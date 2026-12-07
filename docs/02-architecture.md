# Architecture

## System overview

```
Telegram ──webhook──▶ Cloudflare Worker (fetch)
                        │  verify secret · dedupe update_id (KV)
                        │  route: text / voice / photo / callback / command
                        │
                        ├─ fast path (in-request, ctx.waitUntil):
                        │    conversation agent reply, session state (KV)
                        │
                        └─ heavy path ──▶ Cloudflare Queue "dream-tasks"
                                            │
                              queue() consumer (same Worker)
                                            │
                    ┌───────────────┬───────┴───────┬────────────────┐
              dream.process    media.image    media.video.*    insights.weekly
                    │               │               │                │
              OpenAI (LLM)    OpenAI images   video provider    SQL aggregates
                    │               │          (Replicate)         + LLM
                    ▼               ▼               ▼                ▼
              Supabase PG        R2 bucket      R2 bucket       Telegram
              (source of truth)  (media)        (media)

scheduled(): hourly → tz-aware morning check-ins · Sunday → weekly insight fan-out
```

One Worker, three entry points (`fetch`, `queue`, `scheduled`). No servers, no
containers, nothing to keep warm. Idle cost ≈ $0.

## Storage roles

| Store | Role | Why |
|---|---|---|
| **Supabase Postgres** | Source of truth: users, dreams, conversations, entities, memory, insights. pgvector for semantic dream recall. | Relational pattern queries ("how often has *water* appeared since March?") and vector search in one place. |
| **Cloudflare KV** | Hot conversation session (6h TTL), Telegram `update_id` dedupe, cron locks. | Sub-ms reads on every message; data is disposable. |
| **Cloudflare R2** | Generated images/videos, voice files, user uploads. Served back to Telegram via a signed Worker route. | Zero egress fees — decisive for video. |
| **Cloudflare Queues** | Pipeline steps + video-job polling (via delayed retries). | Retries, DLQ, backpressure for the multi-minute video pipeline. |
| **D1** | **Not used.** | See decision record below. |

## Decision records (alternatives considered)

### D1 vs Supabase vs both
- **A. D1 only.** Cheapest, zero external deps. But: no pgvector (semantic memory
  would need a separate vector store), weaker analytical SQL, 10 GB cap, and the
  memory system is *the* long-term moat — it deserves a real Postgres.
- **B. Supabase + D1 split** (D1 for sessions/logs). Two relational stores means two
  schemas, two migration tools, and cross-store joins that don't exist. Complexity
  with no capability gained over KV.
- **C. Supabase only + KV for hot state.** ✅ Chosen. One schema, pgvector built in,
  free tier covers MVP, KV covers the latency-sensitive session reads. The task spec
  says "D1 where appropriate" — after evaluation, it is appropriate *nowhere*: every
  candidate workload is better served by KV (ephemeral) or Postgres (durable).

### Session state: KV vs Durable Objects vs Postgres-only
- **Durable Objects** give per-chat serialization and strong consistency — the
  "correct" tool, but the most expensive and operationally heaviest option, and dream
  conversations are slow human-paced exchanges where write races are rare.
- **Postgres-only** adds ~100–300 ms per message and burns Supabase connection quota
  on every keystroke.
- **KV + last-write-wins + `update_id` dedupe** ✅. A user typing two messages within
  KV's propagation window worst-case loses one *session annotation*, never the dream
  text itself (messages are also persisted to Postgres async). Acceptable trade for
  cost ≈ 0. If races ever matter, the session module's interface is DO-shaped so a
  Durable Object can be swapped in behind it (documented in `src/state/session.ts`).

### Webhook processing: everything queued vs hybrid
- **Everything through the queue** is uniform and maximally reliable, but adds a
  queue hop to every conversational reply — the companion should feel *present*.
- **Everything in-request** risks Telegram's timeout on slow LLM calls and loses
  retries for the expensive pipeline.
- **Hybrid** ✅: conversational replies run in-request (LLM call ~1–3 s, fine), with
  `ctx.waitUntil` for state persistence; the artifact pipeline (extract → interpret →
  story → image → video) goes through the queue with retries + DLQ.

### Video job tracking: polling via queue vs Durable Object alarms vs webhooks
- Provider **webhooks** are ideal but not all providers offer them and they add an
  auth surface. **DO alarms** work but drag in Durable Objects for one feature.
- **Queue message with `retry({ delaySeconds })`** ✅: `media.video.poll` re-enqueues
  itself every ~20 s up to `max_retries`; failure lands in the DLQ and the user gets
  an honest "the film studio hit a snag" message. Zero extra infrastructure.

### One Worker vs service-per-concern
Multiple Workers (webhook / pipeline / cron) give independent deploys but triple the
config, secrets and bindings for a codebase this size. ✅ One Worker with three entry
points; the module layout (`telegram/`, `pipeline/`, `agents/`) keeps concerns
separable so a split later is mechanical.

## Request lifecycle (happy path)

1. `POST /telegram/webhook` — verify `X-Telegram-Bot-Api-Secret-Token`, dedupe
   `update_id` in KV, ack 200 immediately after routing.
2. Router loads session from KV + user from Postgres (created on first contact).
3. Conversation agent (gpt mini-tier) produces `{ reply, coverage, ready, flag }`.
   Reply is sent; session + messages persisted via `waitUntil`.
4. User taps **✨ Explore this dream** → `dream.process` enqueued; dream status →
   `processing`.
5. Consumer runs the agent pipeline (docs/04), sending each artifact as it's ready,
   then enqueues `media.image` and `media.video.start`.
6. `media.video.poll` re-enqueues until the provider finishes; video lands in R2 and
   is sent via `sendVideo` with a caption from the storyboard's logline.
7. Memory manager upserts entities/facts and the dream embedding — future
   conversations recall them.

## Failure & idempotency

- Every queue handler is idempotent: keyed on `dreamId` + step, checked against the
  dream's status/artifact rows before doing work. Telegram sends are the only
  non-idempotent effect; each is guarded by a KV `sent:{dreamId}:{artifact}` marker.
- Telegram webhook retries are dropped by the `update_id` dedupe key.
- LLM JSON output is zod-validated; one automatic repair attempt (re-prompt with the
  validation error) before the message is retried by the queue.
- DLQ messages page the operator (visible in dashboard); the user is never left
  silent — terminal failures send an apology message with a retry button.

## Scaling & cost posture

Designed to cost ≈ $0 at zero usage and pennies per active user. The only meaningful
marginal costs are OpenAI tokens, image generation and video seconds — all bounded
per dream (hard caps in `src/config.ts`) and all on the *paid-value* path. Full cost
model in docs/12-operations.md.
