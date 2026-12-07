# Testing Strategy

## Pyramid

| Level | What | Tooling | Runs |
|---|---|---|---|
| **Unit (pure logic)** | coverage computation, canonical keys, zod schemas, prompt safety assertions, media-URL signing, session transitions | Vitest (`test/`) | every commit, CI-blocking |
| **Agent contract** | each agent against recorded LLM fixtures: output parses, safety lint passes, distress fixtures route correctly | Vitest + fixture JSON (no network) | every commit |
| **Integration** | webhook → session → queue enqueue, pipeline handler against mock providers (MockVideoProvider, stubbed OpenAI/Supabase clients) | Vitest + `wrangler dev` (miniflare) | every commit |
| **Live smoke** | real bot in a staging Telegram bot token + `mock` video provider + real OpenAI mini models: scripted dream → all artifacts arrive | manual script, checklist below | before deploy |
| **Prompt regression** | golden-set of 10 dream transcripts → interpretation/story outputs scored on a rubric (hedging present, no banned phrases, length bounds) by an LLM judge | script, run on prompt changes | on prompt PRs |

## What is deliberately NOT unit-tested

LLM output *quality* (prose beauty, insight depth) — that's the prompt-regression
rubric's job, judged periodically, not asserted in CI. CI asserts *structure and
safety*, which are decidable.

## Live smoke checklist (staging bot)

1. /start → onboarding + style keyboard works.
2. Text dream → ≤4 follow-ups, one question each, acknowledgment present.
3. Voice message → transcription folded in naturally.
4. Photo of a note → described and referenced.
5. ✨ Explore → interpretation, story, image arrive progressively; video (mock) arrives.
6. Distress phrase → template response, no pipeline run.
7. Second dream sharing an entity → interpretation references the recurrence.
8. /history, /insights, /export, /delete (on a throwaway account) all work.
9. Duplicate webhook delivery (resend update) → no double replies.

## Failure injection

- Kill Replicate token → video fails → user gets apology + 🔁; retry works.
- Feed malformed JSON fixture → repair pass → retry path → DLQ visible.
- Supabase down → webhook still 200s; user gets "give me a moment" fallback.

## CI

GitHub Actions: `npm ci && npm run typecheck && npm test`. Deploy job gated on
green + manual approval (`wrangler deploy` with CF API token secret).
