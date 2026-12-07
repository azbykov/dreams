# 🌙 Dream Companion

An AI companion in Telegram that helps people remember, understand and **relive**
their dreams — through gentle conversation, psychological reflection, storytelling,
a cinematic image, and a short **film of the dream itself**.

> The core promise: *"I just watched my own dream."*

🎬 [Watch the demo](media/demo.mp4)

<!--
  For an inline player on github.com instead of a download link: after
  pushing, open the README editor (or a new issue) on GitHub, drag
  media/demo.mp4 into the text box, and it will give you a
  https://github.com/user-attachments/assets/... URL — paste that URL on
  its own line here and GitHub renders a native video player around it.
-->

Not a form-filling dream logger, not a fortune teller, not a therapist. A warm,
psychologically literate companion with long-term memory of your inner world.

## How it works

1. Every morning (opt-in, timezone-aware) the companion checks in.
2. You tell a dream — text, **voice message**, or a **photo of your journal page**.
3. It asks 2–4 adaptive follow-up questions (emotions, people, strongest moment,
   ending) — like a thoughtful listener, never like a form.
4. The dream becomes a complete artifact, delivered progressively:
   🔍 gentle interpretation (always hedged, never "truth") → 📖 literary short
   story → 🖼 cinematic image → 🎬 **a short film generated from a real storyboard**
   (scenes → camera → lighting → palette → optimized video prompt).
5. Every dream feeds long-term memory: recurring places, people, emotions, fears,
   symbols, animals, colors, themes, archetypes. Sundays bring gentle pattern
   insights: *"You've dreamed about water 12 times this month."*

## Architecture in one glance

```
Telegram ─▶ CF Worker fetch (webhook, fast conversational path)
                 └▶ CF Queue ─▶ 9-agent pipeline (extract → memory → interpret →
                                story → art direction → storyboard → prompt
                                optimizer → image/video providers)
Supabase Postgres (+pgvector) = source of truth & memory
CF KV = hot session state · CF R2 = media (zero egress) · cron = check-ins/insights
```

One Worker, three entry points, ≈ $0 idle cost, every expensive step queued,
retried and idempotent. Full reasoning with alternatives considered per major
decision: [docs/02-architecture.md](docs/02-architecture.md).

## Documentation map (start here)

| Doc | Contents |
|---|---|
| [01-product-spec](docs/01-product-spec.md) | Vision, personas, core loop, metrics, scope |
| [02-architecture](docs/02-architecture.md) | System design + decision records (D1 vs Supabase, KV vs DO, polling…) |
| [03-data-model](docs/03-data-model.md) | Schema walkthrough + KV keys + retention |
| [04-agents](docs/04-agents.md) | The 10-agent roster, pipeline order, design trade-offs |
| [05-prompt-library](docs/05-prompt-library.md) | Prompt design rules (prompts live in `src/prompts/`) |
| [06-telegram-ux](docs/06-telegram-ux.md) | Flows, microcopy, keyboards, tone rules |
| [07-memory-system](docs/07-memory-system.md) | Entity/semantic/profile memory, canonicalization |
| [08-media-pipeline](docs/08-media-pipeline.md) | Image + video pipelines, provider abstraction |
| [09-api-contracts](docs/09-api-contracts.md) | HTTP routes, queue messages, agent I/O schemas |
| [10-safety](docs/10-safety.md) | Hard rules, distress protocol, layered enforcement |
| [11-testing](docs/11-testing.md) | Test pyramid, smoke checklist, failure injection |
| [12-operations](docs/12-operations.md) | Deployment, monitoring, cost model & levers, runbooks |
| [13-roadmap](docs/13-roadmap.md) | Phases 0–5, premium ideas, monetization sketch |

## Folder structure

```
src/
  index.ts              worker entry: fetch / queue / scheduled
  config.ts             every cost & quality knob
  types.ts              zod schemas = agent contracts (normative)
  agents/index.ts       9 LLM agents as pure functions
  prompts/              production prompts (persona + safety block shared)
  telegram/             api client · webhook router · ingestion · UI copy
  pipeline/             dream pipeline · media jobs · cron jobs
  providers/            openai client · video provider abstraction (+mock)
  db/repo.ts            all Postgres access (supabase-js)
  state/session.ts      KV conversation state + idempotency markers
  lib/                  coverage state machine · json repair · signing · text
supabase/migrations/    0001_init.sql (full schema + pgvector + SQL helpers)
test/                   39 unit tests incl. prompt-safety assertions
docs/                   the 13 documents above
```

## Quickstart

```bash
npm install
npm run typecheck && npm test          # green out of the box

cp .dev.vars.example .dev.vars         # fill in bot token, OpenAI, Supabase
npm run db:migrate                     # or paste the SQL into Supabase editor
npm run dev                            # local worker (mock video provider)
```

Production setup (KV/R2/Queues creation, secrets, webhook registration):
[docs/12-operations.md](docs/12-operations.md).

## Safety, honestly

Interpretations are always framed as possibilities ("this may reflect…") — never
facts, predictions or diagnoses. A distress protocol overrides the product flow
with a fixed supportive template and helpline pointer. Enforced in prompts, in
code, and in CI tests. Details: [docs/10-safety.md](docs/10-safety.md).

## Status

MVP codebase: typechecks clean, 39/39 tests green, bundles via `wrangler deploy
--dry-run`. Needs real credentials + the live smoke checklist
([docs/11-testing.md](docs/11-testing.md)) before public launch.
