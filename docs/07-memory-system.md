# Long-Term Memory System

The memory system is the product's moat: interpretations that know *you*, and
insights that only months of history make possible.

## Three memory layers

| Layer | Store | Answers | Written by | Read by |
|---|---|---|---|---|
| **Entity memory** | `entities` + `dream_entities` | "How often? Since when? Trending how?" — recurring places, people, emotions, fears, symbols, animals, colors, themes, relationships, archetypes | Memory Manager after every dream | Interpreter, Weekly Insights, Conversation |
| **Semantic memory** | `dreams.embedding` (pgvector) | "Which past dreams *feel* like this one?" | pipeline (embedding of structured summary) | Interpreter ("this echoes your dream from May…"), Conversation hints |
| **Profile memory** | `user_facts` | "What's going on in this person's life?" — events, relationships, stressors, goals, style preferences | Memory Manager (from dream conversations), onboarding | Conversation, Interpreter, Weekly Insights |

## Write path (after each dream)

1. Extractor emits typed entities with salience + sentiment + note.
2. Memory Manager receives the user's **existing entity index** (canonical keys +
   aliases, capped at 200 most-seen) and must *merge, not duplicate*: "the sea" maps
   to existing `water` via aliases; genuinely new entities get a new canonical key.
3. Upserts bump `times_seen`, `last_seen_at`; per-dream rows keep salience/sentiment/
   note so trends are reconstructible.
4. Durable personal facts mentioned during conversation ("since my brother moved
   away…") become `user_facts` with confidence; contradicted facts are marked
   `superseded`, never silently overwritten.
5. The structured summary is embedded (`text-embedding-3-small`, 1536d) → pgvector.

## Read path

- **Conversation**: top 10 facts + top 10 recurring entities → the companion can say
  "the lighthouse again?" mid-conversation. One KV-cached recall per session start.
- **Interpretation**: facts + recurrence stats for entities present in *this* dream
  ("water: 12 occurrences, sentiment trend -0.4 → +0.2") + top-3 similar dreams by
  cosine similarity with their one-line summaries.
- **Weekly insights**: pure SQL aggregates over the week/month + entity deltas —
  the LLM narrates *provided numbers only* (anti-hallucination rule, docs/05).

## Emotional trend detection

`dream_entities.sentiment` per occurrence gives a time series per entity and per
emotion. "Fear has slowly been replaced by curiosity" = declining share of
`fear`-type entity salience + rising `curiosity`, computed in SQL
(`repo.entityTrends`), narrated by the insight agent.

## Decision records

### LLM-canonicalization vs string normalization vs embedding clustering
- Pure string slugs can't merge "sea"→"water". Embedding clustering merges too
  eagerly ("mother" and "grandmother" cosine-close but must stay distinct).
- ✅ **LLM merge against the provided index** with slug normalization as fallback:
  the model sees existing canonical keys and is instructed to reuse them; code
  normalizes whatever comes back (`lib/text.ts: canonicalKey`) and guards with a
  unique index so a race produces a conflict-update, not a duplicate.

### Facts as rows vs one profile blob
A single "profile summary" text blob (periodically rewritten) is cheap and common,
but rewriting loses provenance and gradually distorts (LLM telephone game). ✅ Facts
as rows with `source_dream_id` + status; the prompt-time "profile" is just the
active facts rendered as bullets. A cached rendering can be added later if token
cost demands it.

### When memory writes happen: inline vs after delivery
Memory extraction runs *inside* the pipeline but its failure never blocks artifact
delivery (step is isolated; errors logged, message not retried for memory alone).
The user came for the interpretation and the film — memory is the house's
investment, and the house shouldn't make the guest wait.

## Forgetting

- "Forget that I mentioned X" → conversation agent flags → fact `retracted`.
- `/delete` → hard cascade (docs/03).
- Entities are never auto-pruned; a symbol dormant for a year returning *is* signal.
