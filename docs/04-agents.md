# Agent Architecture

No single mega-prompt. Ten specialized agents, each a pure function
`(typed input) → (zod-validated typed output)` living in `src/agents/`. Agents never
call Telegram or the database — orchestration code (webhook router, queue pipeline)
owns all I/O, which keeps agents unit-testable with recorded fixtures.

## Roster

| # | Agent | Model tier | Input | Output (zod) | File |
|---|---|---|---|---|---|
| 1 | **Conversation** | mini | session history, coverage state, profile facts, related-dream hints | `{ reply, coverage, ready, flag }` | `agents/conversation.ts` |
| 2 | **Dream Analyzer** (extractor) | mini | full transcript | `DreamStructure` (title, summary, arc, mood, entities[], lucidity, vividness) | `agents/extractor.ts` |
| 3 | **Memory Manager** | mini | `DreamStructure`, existing entity index, existing facts | entity upserts (canonical keys, aliases, salience, sentiment, notes) + new/updated facts | `agents/memoryManager.ts` |
| 4 | **Psychological Interpreter** | full | `DreamStructure`, profile facts, recurring-entity stats, similar past dreams | `{ opening, threads[], reflection_questions[], closing }` | `agents/interpreter.ts` |
| 5 | **Story Writer** | full | `DreamStructure`, user language & tone prefs | `{ title, story }` (350–600 words) | `agents/storyWriter.ts` |
| 6 | **Art Director** | mini | `DreamStructure`, story, user `art_style` | `{ style_bible, palette[], lighting, character_sheets[], key_image_prompt }` | `agents/artDirector.ts` |
| 7 | **Film Director** | full | `DreamStructure`, story, art direction | `Storyboard`: logline + 2–4 scenes (action, camera, duration_s, transition) | `agents/filmDirector.ts` |
| 8 | **Prompt Optimizer** | mini | storyboard + art direction + target model constraints | `{ video_prompt, negative_prompt? }` — one continuous-shot prompt tuned to the provider | `agents/promptOptimizer.ts` |
| 9 | **Weekly Insight Generator** | full | SQL aggregates (counts, trends, entity deltas), prior insight | `{ headline, observations[], gentle_question }` | `agents/insights.ts` |
| 10 | **Video Generator** | — (not an LLM) | optimized prompt | provider job → R2 asset | `providers/video.ts` |

Model tiers are config (`src/config.ts`): `mini` for high-frequency/structural work,
`full` where prose quality is the product (interpretation, story, storyboard,
insights).

## Pipeline (queue consumer, per dream)

```
dream.process
  1 extractor        → dreams.structured, embedding
  2 memoryManager    → entities/facts upserts        (parallel with 3)
  3 recall           → similar dreams (pgvector) + recurrence stats (SQL)
  4 interpreter      → send 🔍 interpretation
  5 storyWriter      → send 📖 story
  6 artDirector      → storyboards.art JSONB
  7 enqueue media.image   (Art Director's key_image_prompt)
  8 filmDirector     → storyboards.spec
  9 promptOptimizer  → storyboards.video_prompt
 10 enqueue media.video.start
media.image        → OpenAI image → R2 → send 🖼
media.video.start  → provider.start → asset.provider_job_id
media.video.poll   → provider.poll (retry w/ delay) → R2 → send 🎬
```

Progressive delivery is deliberate UX: interpretation lands in ~15 s, story +10 s,
image ~+30 s, video minutes later as a second dopamine hit ("your dream-film is
ready 🎬").

## Decision records

### Why Art Director and Film Director are separate agents
One "media director" agent was prototyped on paper: it conflates *look* (style,
palette, character continuity — reused by both image and video) with *motion*
(scenes, camera, pacing — video only). Splitting means the image can be generated
early from art direction alone while the storyboard is still being written, and the
style bible guarantees the image and the video look like the same dream.

### Why Prompt Optimizer exists at all
Video models want one dense continuous-motion paragraph with camera vocabulary;
storyboards are structured multi-scene plans. Baking provider quirks into the Film
Director would couple creative direction to whichever model is cheapest this month.
The optimizer is the only agent that knows provider constraints (duration cap,
prompt length, style keywords), so swapping Replicate→Luma→Sora touches one prompt
+ one adapter.

### Conversation: adaptive agent vs scripted question list
- **Scripted** (fixed 5 questions): predictable, cheap, feels like a form — the spec
  explicitly forbids that feeling.
- **Fully free agent**: delightful until it rambles or interrogates.
- **Adaptive with structural guardrails** ✅: the agent sees a *coverage checklist*
  (emotions, people, setting, peak moment, ending) computed into the session, asks
  about the most meaningful gap, and code — not the model — enforces the max-question
  cap and the ready transition. The model supplies warmth; the state machine supplies
  discipline.

### Structured output strategy
All agents return JSON validated by zod. On validation failure: one repair pass
(same conversation + the zod error as a user message), then the queue's retry takes
over. This two-layer approach caught every malformed-output case in fixture testing
without needing provider-specific "JSON mode" guarantees.
