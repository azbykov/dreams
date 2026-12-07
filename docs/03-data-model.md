# Data Model

Source of truth: Supabase Postgres. DDL lives in `supabase/migrations/0001_init.sql`
— this document explains the shape and the reasoning. Hot session state (KV) is
documented at the bottom; it is *not* part of the durable model.

## Entity-relationship overview

```
users ─┬─< dreams ─┬─< conversation_messages
       │           ├─< dream_entities >── entities (user-scoped, canonical)
       │           ├─ 1 interpretation
       │           ├─ 1 story
       │           ├─ 1 storyboard
       │           └─< media_assets (image | video | voice | upload)
       ├─< user_facts        (profile memory: life events, stressors, prefs…)
       └─< insights          (weekly / monthly / pattern observations)
```

## Tables

### users
Telegram identity + preferences. `prefs` JSONB holds `art_style`,
`interpretation_style` (`gentle | analytical | jungian-flavored`), `morning_checkin`
(bool + local hour), `language`. `timezone` drives the hourly check-in cron.

### dreams
One row per dream. Lifecycle `status`:
`capturing → ready → processing → delivered` (+ `failed`).
Holds `raw_text` (verbatim + transcripts + photo descriptions, concatenated in
capture order), the extractor's `structured` JSONB (title, summary, narrative_arc,
mood, lucidity, vividness), and `embedding vector(1536)` for semantic recall.

### conversation_messages
Full transcript per dream (`role`: user | companion | system-note). Media messages
store the R2 key + the transcription/description that was folded into `raw_text`.
Kept forever — it *is* the journal.

### entities & dream_entities
The heart of long-term memory. `entities` is **user-scoped and canonical**: one row
per (user, type, canonical_key). `type` enum covers the required recurrence axes:
`person | place | symbol | emotion | fear | animal | color | theme | archetype |
relationship`. `canonical_key` is a normalized slug (lowercased, trimmed, singular-
ized by the memory agent — "the ocean", "sea", "waves" → `water`, with original
surface forms kept in `aliases`). Counters (`times_seen`, `first_seen_at`,
`last_seen_at`) are updated on every dream, making "you've dreamed about water 12
times" a trivial indexed query rather than an LLM job.

`dream_entities` links a dream to an entity with `salience` (0–1), `sentiment`
(-1..1) and a free-text `note` ("the water was calm this time") — the note sequence
is what lets insights say "fear has slowly been replaced by curiosity."

### user_facts
Profile memory extracted by the Memory Manager: `kind` = `life_event | relationship
| stressor | goal | preference`. Each fact has `confidence`, `source_dream_id`,
`status` (`active | superseded | retracted`) and free-text `content`. Facts are
injected into conversation/interpretation prompts. Users can say "forget that" —
facts are soft-retracted, not deleted (auditability), except via `/delete`.

### interpretations / stories / storyboards
One-to-one with dreams (UNIQUE on dream_id — idempotency anchor for the pipeline).
`storyboards.spec` JSONB stores the full film plan: logline, palette, lighting,
character sheets, and 2–4 scenes each with action, camera and duration. The final
optimized video prompt is stored alongside (`video_prompt`) for reproducibility.

### media_assets
`kind` = `image | video | voice | upload`; `status` = `pending → generating → ready
| failed`; `provider`, `provider_job_id` (for polling), `r2_key`, `prompt`, `meta`
JSONB (dimensions, seconds, model). One dream may have several assets.

### insights
`kind` = `weekly | monthly | pattern`. `stats` JSONB keeps the raw aggregates the
narrative was written from (dream count, top entities with counts, emotion trend) so
the UI and future features can render numbers without re-parsing prose.

## Decision records

### Normalized entity tables vs JSONB-only vs embeddings-only
- **JSONB on dreams** (extractor output only): simplest, but recurrence queries
  become full-table JSON scans and canonicalization never happens — "sea" and
  "ocean" stay different symbols.
- **Embeddings only**: great for "find similar dreams", useless for exact counts
  ("12 times this month") which the product explicitly promises.
- **Normalized entities + embeddings** ✅: counts and trends are cheap SQL; vibes
  and thematic recall come from pgvector. The extra write cost (an upsert per
  entity) is trivial at journal cadence.

### Per-dream artifact tables vs one `artifacts` table
A generic `artifacts(kind, content)` table is DRY but every reader immediately
switches on `kind` and casts JSON. Interpretation/story/storyboard have different
shapes and different UNIQUE/idempotency needs. ✅ Three small typed tables; media
(which really is homogeneous: R2 key + provider job) gets the one generic table.

### Conversation transcript in Postgres vs KV-only
KV-only would lose the journal on TTL expiry. ✅ KV holds the *working* window for
latency; every message is also appended to Postgres via `waitUntil`. Postgres is
authoritative; KV is a cache with a state machine attached.

## KV keys (ephemeral)

| Key | Value | TTL |
|---|---|---|
| `sess:{chatId}` | `{ phase, dreamId, questionCount, coverage, history[≤12] }` | 6 h |
| `upd:{update_id}` | `1` (webhook dedupe) | 10 min |
| `sent:{dreamId}:{artifact}` | `1` (Telegram send idempotency) | 24 h |
| `cron:{name}:{bucket}` | lock marker | 2 h |

## Retention & privacy

Dreams and memory live forever by design ("personal subconscious journal") — until
the user runs `/delete`, which cascades: dreams, messages, entities, facts, insights
rows deleted; R2 objects removed by prefix `u/{userId}/`. Export (`/export`) ships a
JSON archive before deletion if requested.
