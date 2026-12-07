# Operations: Deployment, Monitoring, Cost

## Deployment

### One-time setup
```bash
# 1. Cloudflare resources
wrangler kv namespace create KV            # paste id into wrangler.toml
wrangler r2 bucket create dream-companion-media
wrangler queues create dream-tasks
wrangler queues create dream-tasks-dlq

# 2. Secrets — fill in .dev.vars (copy from .dev.vars.example), then push:
npm run secrets:push            # reads .dev.vars, runs `wrangler secret put` per key
npm run secrets:push -- --dry-run   # preview which keys would be pushed, no values shown
# (equivalent to running `wrangler secret put NAME` once per secret by hand)

# 3. Database
npm run db:migrate                             # or paste SQL into Supabase editor

# 4. Deploy + point Telegram at the worker
npm run deploy
curl "https://api.telegram.org/bot$TOKEN/setWebhook" \
  -d url="https://<worker-url>/telegram/webhook" \
  -d secret_token="$TELEGRAM_WEBHOOK_SECRET" \
  -d allowed_updates='["message","callback_query"]'
```

### Environments
`development` (local `wrangler dev` + `.dev.vars` + staging bot token + mock video)
and `production`. Staging bot = separate BotFather bot; same code path.

## Monitoring

- **Workers observability** (enabled in wrangler.toml): logs, errors, invocations.
- **`wrangler tail`** for live debugging.
- **DLQ depth** is the single most important alert: anything in `dream-tasks-dlq`
  means a user was told "snag, retrying" and automation gave up.
- Structured logs: every pipeline step logs `{ dreamId, step, ms, ok }` — queryable
  in the CF dashboard.
- Weekly operator ritual (MVP-scale): DLQ empty? p95 video delivery < 10 min?
  OpenAI spend vs dream count sane?

## Cost model (MVP settings, per fully processed dream)

| Item | Est. |
|---|---|
| Conversation (4–6 mini-tier turns) | ~$0.002 |
| Extraction + memory + art dir + optimizer (mini) | ~$0.004 |
| Interpretation + story + storyboard (full tier) | ~$0.02–0.04 |
| Embedding | <$0.001 |
| Image (1024², standard quality) | ~$0.04 |
| Video 6 s (Replicate minimax/kling tier) | ~$0.10–0.25 |
| Voice transcription (2 min) | ~$0.01 |
| **Total** | **≈ $0.18–0.35** |

Infra: Workers paid plan $5/mo (queues require it); KV/R2/Queues usage at MVP scale
rounds to ~$0; Supabase free tier → $25/mo Pro past ~500 MB. **Fixed floor ≈
$5–30/mo; everything else scales with dreams processed** — which is exactly the
unit a future subscription prices against.

### Cost levers (in `src/config.ts`)
- Model tiers per agent (mini everywhere except prose agents).
- Video seconds + provider model; image quality/size.
- History window in conversation context (12 messages) + capped memory recall
  (10 facts / 10 entities / 3 similar dreams).
- Free-tier ceilings when payments arrive: N videos/month, then image-only.

## Runbooks

- **Video provider degraded**: set `VIDEO_PROVIDER=mock` (users get image +
  "film studio is closed today" copy) or swap `REPLICATE_VIDEO_MODEL`; redeploy.
- **OpenAI outage**: webhook responds with in-world "give me a few minutes" copy;
  queue retries absorb the gap.
- **Poison message in DLQ**: inspect via dashboard, fix, re-send with
  `wrangler queues` or a one-off script; user-facing 🔁 button also re-enqueues.
- **Key leak**: rotate via `wrangler secret put`, revoke at provider, redeploy —
  no code change.
