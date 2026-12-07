# Roadmap & Development Phases

## Phase 0 — Foundation (week 1)
Repo, CI, Cloudflare resources, Supabase schema, webhook skeleton, /start
onboarding, session state machine with hardcoded replies. **Exit:** echo-level bot
deployed, staging + prod bots exist.

## Phase 1 — The conversation (week 2)
Conversation agent + coverage state machine, voice transcription, photo ingestion,
distress protocol, message persistence. **Exit:** capturing a dream feels like
talking to a thoughtful person (smoke checklist items 1–4, 6, 9).

## Phase 2 — The artifacts (weeks 3–4)
Queue pipeline: extractor → interpreter → story → art director → image. Progressive
delivery, retry UX. **Exit:** a dream reliably becomes interpretation + story +
image in < 90 s, cost per dream within budget.

## Phase 3 — The film (week 5)
Film Director + Prompt Optimizer + Replicate adapter + poll loop + R2 serving.
**Exit:** "I just watched my own dream" moment works end-to-end, p95 < 10 min.

## Phase 4 — Memory & insights (week 6)
Memory Manager, entity canonicalization, pgvector recall in interpretation, weekly
insight cron, morning check-ins, /history /insights. **Exit:** second dream about
water gets "water again — third time this month" treatment.

## Phase 5 — Polish & beta (weeks 7–8)
Prompt regression golden set, microcopy pass in top user languages, /export /delete,
rate limiting, 50-user closed beta, iterate on the two retention metrics.
**Launch gate:** D7 dreamer retention ≥ 35% in beta; DLQ quiet for 2 weeks.

## Premium ideas (post-launch, roughly ordered by value/effort)

1. **Dream Films+** — longer multi-scene stitched videos (per-scene rendering already
   supported by the storyboard format), Sora-tier provider, chosen aspect ratios.
2. **Narrated dreams** — story read by a chosen voice (TTS) over the film.
3. **Monthly "Dream Atlas"** — beautiful PDF/web page: the month's dreams, symbol
   map, emotional weather chart.
4. **Dream series** — the companion notices serialized dreams and cuts a "season
   recap" film.
5. **Couples/friends spaces** — share selected dreams into a shared channel.
6. **Lucidity training** — reality-check reminders + dream-sign alerts built from
   the user's own recurring entities.
7. **Print editions** — annual hardcover dream journal.
8. **API/export integrations** — Obsidian/Notion sync of the journal.

Monetization sketch: free = 3 videos/mo + unlimited text artifacts; Plus ($6–9/mo) =
daily videos, narration, Atlas; one-off "film packs" for spikes. Video cost
(~$0.10–0.25) is the marginal unit — pricing stays honest against it.

## Explicit non-goals for v1
Web/mobile apps (Telegram *is* the app), social feeds, dream-sharing virality
mechanics, multi-provider chat platforms (WhatsApp etc. — the router is thin enough
to add later), real-time voice conversations.
