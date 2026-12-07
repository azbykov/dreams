# Dream Companion — Product Specification

## One-liner

An AI companion in Telegram that helps people remember, understand and *relive* their
dreams — through gentle conversation, psychological reflection, storytelling and a
cinematic video of the dream itself.

## What it is not

- Not a form-filling dream logger.
- Not a fortune teller. It never claims supernatural knowledge or predictive power.
- Not a therapist. It never diagnoses, never makes medical claims, and says so.

## The core promise

> "I just watched my own dream."

Every dream a user shares becomes a complete artifact:

1. **A conversation** — the companion asks 2–4 thoughtful follow-up questions
   (emotions, people, strongest moment, ending) so the dream is captured richly,
   the way a good listener would draw it out.
2. **A gentle interpretation** — always framed as *possible* perspectives
   ("this may reflect…", "one way to look at it…"), grounded in the user's own life
   context from long-term memory. Never presented as truth.
3. **A short story** — the dream rewritten as an atmospheric piece of prose.
4. **A cinematic image** — a high-quality illustration in the user's preferred style.
5. **A cinematic video (hero feature)** — a short film generated from a proper
   storyboard (scenes → camera → lighting → palette → optimized prompt), delivered
   a few minutes later as the emotional payoff.

Over weeks and months, the companion notices patterns — recurring places, people,
symbols, animals, colors, fears, archetypes — and shares them as weekly observations:
"You've dreamed about water 12 times this month."

## Target users

| Persona | Need | What hooks them |
|---|---|---|
| The reflective journaler | Wants to understand themselves | Interpretations that reference *their* history |
| The vivid dreamer | Has cinematic dreams, forgets them by lunch | Morning check-in + the video |
| The anxious processor | Recurring stress dreams | Pattern insights, gentle reframing |
| The sharer | Loves telling dreams to friends | Story + video are inherently shareable |

## The daily loop

1. **Morning check-in** (opt-in, timezone-aware): "Good morning 🌙 Did anything visit
   you in your sleep last night?" One tap to dismiss, or just start typing/talking.
2. User tells the dream — text, **voice message** (transcribed), or photos of notes
   and sketches (described via vision and folded into the record).
3. Companion asks follow-up questions — *adaptive*, not a fixed script; it asks only
   about what's missing (emotion, people, place, peak moment, ending), max 4 questions,
   then offers: **✨ Explore this dream** / **➕ I want to add more**.
4. Artifacts arrive progressively: interpretation → story → image → video.
   Progressive delivery keeps the user engaged instead of staring at a spinner.
5. Sunday evening: weekly insight message with patterns and gentle observations.

## Success metrics (MVP)

- **D7 retention of dreamers** (users who logged ≥1 dream): target ≥ 35%.
- **Dreams per active user per week**: target ≥ 2.
- **Video completion**: ≥ 90% of videos generated & delivered within 10 minutes.
- **Conversation depth**: median 3 follow-up answers per dream.
- Cost per fully processed dream ≤ $0.30 at MVP quality settings (see docs/12).

## Feature scope

**MVP (this repo):** Telegram bot; text/voice/photo capture; adaptive conversation;
interpretation + story + image + video; long-term entity memory; user profile facts;
weekly insights; morning check-in; style preferences; history & privacy commands.

**Explicitly out of MVP:** payments, mobile app, dream sharing pages, multi-language
localization beyond mirroring the user's language, social features, audio narration.
See docs/13-roadmap.md.

## Safety posture (summary — full policy in docs/10-safety.md)

- Interpretations are framed as reflective possibilities, never facts or predictions.
- No diagnosis, no medical claims, no encouragement of magical thinking.
- Distress protocol: if a user expresses acute distress or self-harm intent, the
  companion drops the dream flow, responds with warmth, and points to professional
  help lines — this is enforced in prompts *and* checked in the conversation agent's
  structured output (`flag: "distress"`).
- Privacy: dreams are intimate data. `/delete` erases everything; no data is used
  beyond serving the user.
