# API Contracts

Three contract surfaces: HTTP routes, queue messages, and agent I/O schemas.
TypeScript types in `src/types.ts` are normative; this doc summarizes.

## HTTP routes (Worker `fetch`)

| Route | Auth | Purpose |
|---|---|---|
| `POST /telegram/webhook` | `X-Telegram-Bot-Api-Secret-Token` must equal `TELEGRAM_WEBHOOK_SECRET` | All Telegram updates. Always 200 (Telegram retries non-200s; poison updates are logged + dropped). |
| `GET /media/{r2Key}?exp=&sig=` | HMAC-SHA256 over `key:exp` with webhook secret; expiry checked | Serves R2 media to Telegram/user. |
| `GET /healthz` | none | liveness + config sanity (bindings present). |

No other public surface. Admin operations = `wrangler` + Supabase dashboard (MVP).

## Queue messages (`dream-tasks`) — discriminated union `TaskMessage`

```ts
{ type: "dream.process",     dreamId, userId, chatId }
{ type: "media.image",       dreamId, userId, chatId }            // prompt read from storyboard row
{ type: "media.video.start", dreamId, userId, chatId }
{ type: "media.video.poll",  dreamId, userId, chatId, assetId, jobId }
{ type: "insights.weekly",   userId, chatId, periodStart, periodEnd }
{ type: "checkin.morning",   userId, chatId }
```

Rules: every payload is self-sufficient for routing (no session dependency);
handlers are idempotent (status checks before side effects); `media.video.poll`
uses `retry({ delaySeconds })` for polling; DLQ = `dream-tasks-dlq`.

## Agent I/O (zod schemas in `src/agents/*`)

### ConversationTurn (out)
```ts
{ reply: string,                     // ≤ 2 short paragraphs, ONE question max
  coverage: { emotions, people, setting, peak_moment, ending }: boolean,
  ready: boolean,                    // enough captured to process
  flag: "none" | "distress" | "not_a_dream" | "forget_request" }
```

### DreamStructure (extractor out — the pipeline's lingua franca)
```ts
{ title, summary,                    // 1-line + ≤120-word faithful summary
  narrative_arc: string[],           // 3–6 beats
  mood: string, lucidity: 0|1|2, vividness: 1..5,
  entities: [{ type: EntityType, name, salience: 0..1,
               sentiment: -1..1, note?: string }] }
```
`EntityType = person|place|symbol|emotion|fear|animal|color|theme|archetype|relationship`

### Interpretation (out)
`{ opening, threads: [{ title, body }]≤3, reflection_questions: string[]≤2, closing }`

### Story (out) — `{ title, story }` (350–600 words)

### ArtDirection (out)
`{ style_bible, palette: string[]4..6, lighting, character_sheets: [{name, description}], key_image_prompt }`

### Storyboard (out)
```ts
{ logline, scenes: [{ n, action, camera, duration_s, transition? }]2..4,
  total_duration_s ≤ provider cap }
```

### VideoPrompt (out) — `{ video_prompt (≤ provider char limit), negative_prompt? }`

### MemoryUpdate (out)
```ts
{ entity_ops: [{ canonical_key, type, display_name, aliases: string[],
                 salience, sentiment, note? }],
  fact_ops:   [{ op: "add"|"supersede"|"retract", kind, content,
                 confidence: 0..1, supersedes_hint?: string }] }
```

### WeeklyInsight (out)
`{ headline, observations: string[]2..5, gentle_question }`

## Error contract

- Agent JSON invalid → one repair pass → throw → queue retry (backoff) → DLQ.
- Terminal pipeline failure → dream `status=failed` + user message with `🔁` button
  (callback `retry:{dreamId}` re-enqueues `dream.process`; completed steps are
  skipped via idempotency checks, so retries only pay for what failed).
- Telegram API 429 → honor `retry_after`, single re-attempt, then queue retry.
