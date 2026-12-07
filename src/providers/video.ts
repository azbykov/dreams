import type { Env } from "../env";
import { CONFIG } from "../config";

// Provider abstraction (docs/08): swapping video vendors touches this file only.

export interface VideoConstraints {
  maxPromptChars: number;
  maxDurationSeconds: number;
  supportsNegativePrompt: boolean;
  styleHints?: string;
}

export type VideoPollResult =
  | { status: "running" }
  | { status: "done"; videoUrl: string }
  | { status: "failed"; error: string };

export interface VideoProvider {
  readonly name: string;
  readonly constraints: VideoConstraints;
  start(prompt: string, negativePrompt?: string): Promise<{ jobId: string }>;
  poll(jobId: string): Promise<VideoPollResult>;
}

export function videoProviderFrom(env: Env): VideoProvider {
  if (env.VIDEO_PROVIDER === "replicate" && env.REPLICATE_API_TOKEN) {
    return new ReplicateProvider(env.REPLICATE_API_TOKEN, env.REPLICATE_VIDEO_MODEL);
  }
  return new MockVideoProvider();
}

// ---------------------------------------------------------------- Replicate

/**
 * Tuned for prunaai/p-video. Input fields below (prompt, duration,
 * resolution, aspect_ratio, fps, save_audio, disable_safety_filter, draft,
 * no_op, prompt_upsampling) are confirmed from Replicate's own quickstart
 * example for this model — not guessed.
 *
 * `save_audio: false` — this product's video is a silent short film, no
 * dialogue or sound design in MVP (docs/08, docs/10). `disable_safety_filter`
 * is deliberately left false (Replicate's own example sets it true, but we
 * keep the platform's safety layer on as a defensive default — docs/10).
 * `draft`/`no_op` are false (full-quality, real generation); `prompt_upsampling`
 * is false so the provider doesn't silently rewrite our own Prompt Optimizer
 * output.
 *
 * p-video also accepts an `image` input (it supports image-to-video, not
 * just text-to-video) — intentionally unused here. Feeding it the dream's
 * own Art-Director-generated image would improve image/video continuity, but
 * requires media.video.start to wait on the image asset being ready first
 * (currently the two jobs run independently) — worth doing as a deliberate
 * follow-up, not bundled into this swap.
 *
 * negative_prompt is NOT sent — not present in Replicate's own example, so
 * treated as unconfirmed for this model (constraints.supportsNegativePrompt
 * stays false; flip it once verified and wire the field back in below).
 */
export class ReplicateProvider implements VideoProvider {
  readonly name = "replicate";
  readonly constraints: VideoConstraints = {
    maxPromptChars: 2000,
    maxDurationSeconds: CONFIG.media.videoDurationSeconds,
    supportsNegativePrompt: false,
    styleHints: "cinematic, coherent motion, filmic grain, shallow depth of field, natural continuity",
  };

  constructor(
    private token: string,
    private model: string,
  ) {}

  async start(prompt: string): Promise<{ jobId: string }> {
    const res = await fetch(`https://api.replicate.com/v1/models/${this.model}/predictions`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify({
        input: {
          prompt,
          duration: CONFIG.media.videoDurationSeconds,
          resolution: CONFIG.media.videoResolution,
          aspect_ratio: CONFIG.media.videoAspectRatio,
          fps: CONFIG.media.videoFps,
          save_audio: false,
          disable_safety_filter: false,
          draft: false,
          no_op: false,
          prompt_upsampling: false,
        },
      }),
    });
    if (!res.ok) throw new Error(`replicate start ${res.status}: ${(await res.text()).slice(0, 500)}`);
    const data = (await res.json()) as { id: string };
    return { jobId: data.id };
  }

  async poll(jobId: string): Promise<VideoPollResult> {
    const res = await fetch(`https://api.replicate.com/v1/predictions/${jobId}`, {
      headers: { authorization: `Bearer ${this.token}` },
    });
    if (!res.ok) throw new Error(`replicate poll ${res.status}`);
    const data = (await res.json()) as {
      status: "starting" | "processing" | "succeeded" | "failed" | "canceled";
      output?: string | string[];
      error?: string;
    };
    if (data.status === "succeeded") {
      const url = Array.isArray(data.output) ? data.output[0] : data.output;
      if (!url) return { status: "failed", error: "no output url" };
      return { status: "done", videoUrl: url };
    }
    if (data.status === "failed" || data.status === "canceled") {
      return { status: "failed", error: data.error ?? data.status };
    }
    return { status: "running" };
  }
}

// --------------------------------------------------------------------- Mock

/** Dev/test provider: completes instantly with a tiny placeholder MP4. */
export class MockVideoProvider implements VideoProvider {
  readonly name = "mock";
  readonly constraints: VideoConstraints = {
    maxPromptChars: 1500,
    maxDurationSeconds: 8,
    supportsNegativePrompt: true,
  };

  async start(): Promise<{ jobId: string }> {
    return { jobId: `mock-${crypto.randomUUID()}` };
  }

  async poll(): Promise<VideoPollResult> {
    // Public sample clip; in tests this is stubbed, in `wrangler dev` it lets
    // the full pipeline run without a video vendor.
    return {
      status: "done",
      videoUrl: "https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/360/Big_Buck_Bunny_360_10s_1MB.mp4",
    };
  }
}
