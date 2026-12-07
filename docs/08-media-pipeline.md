# Media Pipelines (Image & Video)

## Image pipeline

```
DreamStructure + Story
   → Art Director (style bible, palette, lighting, character sheets, key_image_prompt)
   → queue: media.image
   → OpenAI Images (gpt-image-1, 1024×1024 → configurable)
   → R2  u/{userId}/d/{dreamId}/image-{assetId}.png
   → Telegram sendPhoto (served via GET /media/{key} with HMAC signature)
```

The Art Director — not a raw prompt from the dream text — writes the image prompt so
the image and the later video share one visual identity (same palette, same
character descriptions).

## Video pipeline (hero feature)

The spec's required chain, mapped to concrete steps:

```
Dream → Conversation → DreamStructure            (extractor)
      → Storyboard: logline, 2–4 scenes           (Film Director)
        · scene breakdown: action + duration
        · camera directions per scene
        · lighting plan                            (Art Director, reused)
        · color palette                            (Art Director, reused)
        · character descriptions (continuity)      (Art Director, reused)
      → Final optimized video prompt               (Prompt Optimizer)
      → Video generation                           (provider adapter)
```

**Raw prompts are never generated directly from the dream.** The storyboard step is
where dream logic (teleporting, impossible spaces) is translated into *filmable*
continuous motion — the single biggest quality lever found while designing this.

### Async job handling

```
media.video.start → provider.start(prompt) → asset.provider_job_id, status=generating
media.video.poll  → provider.poll(jobId)
                     running → msg.retry({ delaySeconds: 20 })   (max_retries=10)
                     done    → fetch video → R2 → sendVideo 🎬
                     failed  → asset.failed → apology + 🔁 retry button
```

Polling rides Cloudflare Queues' delayed retry — no timers, no Durable Objects, and
the DLQ catches pathological cases. Idempotent: poll checks asset status first.

### Provider abstraction

`src/providers/video.ts` defines `VideoProvider { start, poll }` with adapters:
- **ReplicateProvider** — default real provider; model id is config
  (`REPLICATE_VIDEO_MODEL`, e.g. `minimax/video-01`, kling, wan). One HTTP surface,
  many models, pay-per-run — ideal while the video-model market shifts monthly.
- **MockProvider** — dev/test: "renders" instantly with a placeholder, so the whole
  pipeline is exercisable locally with zero spend.

Constraints (max duration, prompt char limit, aspect ratio) live in the provider's
`constraints` object and are fed to the Prompt Optimizer — the storyboard never
needs to know which vendor is active.

### Decision records

**Multi-clip stitched film vs single continuous shot.** True per-scene clips +
stitching needs ffmpeg (containers — breaks the Workers-only architecture) or a paid
stitching API, triples video spend, and multiplies failure modes. ✅ MVP renders **one
continuous 6–10 s shot** whose prompt encodes the storyboard's emotional arc (the
optimizer compresses scenes into evolving motion: "…the corridor dissolves into open
water as the camera rises…"). The storyboard format already supports per-scene
rendering, so multi-clip becomes a premium upgrade (docs/13), not a redesign.

**Replicate vs direct vendor APIs vs OpenAI Sora.** Direct vendor APIs save a few
percent margin but each has bespoke auth/polling/limits; Sora-class quality is
premium-tier pricing. ✅ Replicate adapter now; the interface makes adding
`SoraProvider` for premium a one-file change.

**R2 + signed Worker route vs Telegram-hosted only.** Telegram re-hosts uploads,
but keeping masters in R2 (zero egress) enables /history replays, future web
gallery, and regeneration without re-spend. Media URLs are HMAC-signed with expiry
(`lib/sign.ts`) so the bucket needs no public access.

## Voice & photo ingestion (input media)

- Voice: `getFile` → download (≤ 20 MB Telegram cap) → OpenAI transcription
  (`whisper-1` / `gpt-4o-mini-transcribe` via config) → text joins the transcript;
  audio stored in R2 for the journal.
- Photos: largest size → vision description (mini model, "describe what this dream
  note/sketch contains") → folded into `raw_text` with a `[from your sketch]` marker.
