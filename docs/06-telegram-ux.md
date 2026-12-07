# Telegram UX

Design principle: **a conversation with a thoughtful person, not an app crammed into
chat.** No command memorization required — everything works by just talking. Commands
exist only as shortcuts and for privacy controls (Telegram convention demands them).

## First contact (/start or any first message)

> 🌙 Hi. I'm your dream companion.
>
> Tell me a dream — this morning's, or one you've never forgotten — and we'll
> explore it together. I'll ask a few questions, then turn it into a reflection,
> a story, an image… and a short film of your dream.
>
> You can type, send a voice message, or even a photo of your dream journal.
>
> _One honest note: I offer perspectives for reflection, not facts or medical
> advice. Your dreams stay yours — /privacy anytime._

Then one light preference tap (inline keyboard): "How do you like your dream art?"
`✨ Ethereal` / `🎞 Cinematic` / `🖌 Painterly` / `🌫 Surreal` — skippable, changeable
later with /style.

## Capturing a dream

- **Text**: just type.
- **Voice**: transcribed (user sees "🎙 _listening…_" then the flow continues
  naturally; transcript is not echoed back — that feels robotic).
- **Photo** (journal page, sketch, screenshot of notes): described via vision,
  folded in: "I can see your sketch — that spiral staircase looks important…"

## The follow-up conversation

Rules enforced by the state machine (`src/state/session.ts`):
- ONE question per message. Max **4** follow-ups, fewer if coverage fills early.
- Each question targets the biggest gap among: emotions · people · place ·
  strongest moment · ending.
- Every companion message first *acknowledges* what the user just shared.
- After coverage is sufficient (or the cap), an inline keyboard appears:

  > That's a vivid one. Ready when you are.
  > `✨ Explore this dream` `➕ There's more`

- Typing "that's all" / "interpret it" etc. also triggers processing (the
  conversation agent sets `ready`) — buttons are accelerators, never requirements.

## Progressive artifact delivery

```
(seconds)   🔍 Interpretation  — 2-3 reflective threads + a gentle question
(+~10s)     📖 Story           — "The Lighthouse Keeper's Daughter" …
(+~30s)     🖼 Image           — with a one-line caption from the art director
(minutes)   🎬 Video           — "Your dream-film is ready."
```

While the video renders: "🎬 _Your dream is being filmed — I'll bring it to you in a
few minutes._" On failure: honest apology + `🔁 Try again` button (re-enqueues).

## Morning check-in (opt-in, on by default, hour asked once)

> 🌙 Good morning. Did anything visit you in your sleep?
> `I remember something…` `Nothing today` `⏰ Change time` 

"Nothing today" replies with something warm and *short* — never guilt-trips.
Sent at the user's local hour via the hourly cron + stored timezone.

## Weekly insight (Sunday evening local)

> ✨ **Your week in dreams**
> Five dreams this week. I noticed water again — that's 12 times this month, and
> it's been calmer each time. The train station appeared twice, both times when
> you mentioned the job decision…
> _What do you make of the calm water?_

## Commands (shortcuts only)

`/start` intro · `/history` last 10 dreams (tap to revisit artifacts) ·
`/insights` on-demand summary · `/style` art style · `/time` check-in hour ·
`/pause` `/resume` check-ins · `/cancel` abandon a dream mid-capture, fresh start ·
`/privacy` policy · `/export` JSON archive · `/delete` full erasure (double-confirm).

Registered with Telegram's `setMyCommands` (so they appear in the `/` menu) via
`scripts/set-commands.sh` — run once after each command list change (docs/12).

## Tone & microcopy rules

- Companion voice: warm, unhurried, lightly poetic; emoji as seasoning (≤1/message).
- Never "processing your request", never "as an AI". Errors are in-world: "the film
  studio hit a snag — I'll retry."
- Mirror the user's language automatically (prompt-level rule).

## Decision record: buttons vs pure natural language
Pure NL is elegant but hides affordances (users don't know "make the video again" is
possible); heavy menus feel like an app. ✅ NL-first with inline keyboards at exactly
three moments: onboarding style pick, "ready to explore" confirmation, and error
retries — each one a decision point where a tap is genuinely faster than typing.
