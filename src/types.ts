import { z } from "zod";

// ----------------------------------------------------------- entity model

export const ENTITY_TYPES = [
  "person", "place", "symbol", "emotion", "fear",
  "animal", "color", "theme", "archetype", "relationship",
] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

// ----------------------------------------------------------- agent schemas
// These are the normative I/O contracts (docs/09). Every LLM response is
// validated against them before touching state.

export const CoverageSchema = z.object({
  emotions: z.boolean(),
  people: z.boolean(),
  setting: z.boolean(),
  peak_moment: z.boolean(),
  ending: z.boolean(),
});
export type Coverage = z.infer<typeof CoverageSchema>;

export const ConversationTurnSchema = z.object({
  reply: z.string().min(1),
  coverage: CoverageSchema,
  ready: z.boolean(),
  flag: z.enum(["none", "distress", "not_a_dream", "forget_request"]),
});
export type ConversationTurn = z.infer<typeof ConversationTurnSchema>;

export const DreamEntitySchema = z.object({
  type: z.enum(ENTITY_TYPES),
  name: z.string().min(1),
  salience: z.number().min(0).max(1),
  sentiment: z.number().min(-1).max(1),
  note: z.string().optional(),
});

export const DreamStructureSchema = z.object({
  title: z.string().min(1),
  summary: z.string().min(1),
  narrative_arc: z.array(z.string()).min(1).max(8),
  mood: z.string(),
  lucidity: z.number().int().min(0).max(2),
  vividness: z.number().int().min(1).max(5),
  entities: z.array(DreamEntitySchema).max(24),
});
export type DreamStructure = z.infer<typeof DreamStructureSchema>;

export const InterpretationSchema = z.object({
  opening: z.string(),
  threads: z.array(z.object({ title: z.string(), body: z.string() })).min(1).max(3),
  reflection_questions: z.array(z.string()).min(1).max(2),
  closing: z.string(),
});
export type Interpretation = z.infer<typeof InterpretationSchema>;

export const StorySchema = z.object({
  title: z.string().min(1),
  story: z.string().min(100),
});
export type Story = z.infer<typeof StorySchema>;

export const ArtDirectionSchema = z.object({
  style_bible: z.string(),
  palette: z.array(z.string()).min(3).max(6),
  lighting: z.string(),
  character_sheets: z.array(z.object({ name: z.string(), description: z.string() })).max(4),
  key_image_prompt: z.string().min(20),
});
export type ArtDirection = z.infer<typeof ArtDirectionSchema>;

export const StoryboardSchema = z.object({
  logline: z.string(),
  scenes: z
    .array(
      z.object({
        n: z.number().int().min(1),
        action: z.string(),
        camera: z.string(),
        duration_s: z.number().min(1),
        transition: z.string().optional(),
      }),
    )
    .min(1)
    .max(4),
  total_duration_s: z.number().min(2),
});
export type Storyboard = z.infer<typeof StoryboardSchema>;

export const VideoPromptSchema = z.object({
  video_prompt: z.string().min(40),
  negative_prompt: z.string().optional(),
});
export type VideoPrompt = z.infer<typeof VideoPromptSchema>;

export const MemoryUpdateSchema = z.object({
  entity_ops: z.array(
    z.object({
      canonical_key: z.string().min(1),
      type: z.enum(ENTITY_TYPES),
      display_name: z.string().min(1),
      aliases: z.array(z.string()).default([]),
      salience: z.number().min(0).max(1),
      sentiment: z.number().min(-1).max(1),
      note: z.string().optional(),
    }),
  ),
  fact_ops: z.array(
    z.object({
      op: z.enum(["add", "supersede", "retract"]),
      kind: z.enum(["life_event", "relationship", "stressor", "goal", "preference"]),
      content: z.string().min(1),
      confidence: z.number().min(0).max(1),
      supersedes_hint: z.string().optional(),
    }),
  ),
});
export type MemoryUpdate = z.infer<typeof MemoryUpdateSchema>;

export const WeeklyInsightSchema = z.object({
  headline: z.string(),
  observations: z.array(z.string()).min(1).max(5),
  gentle_question: z.string(),
});
export type WeeklyInsight = z.infer<typeof WeeklyInsightSchema>;

// ----------------------------------------------------------- queue messages

export type TaskMessage =
  | { type: "dream.process"; dreamId: string; userId: string; chatId: number }
  | { type: "media.image"; dreamId: string; userId: string; chatId: number }
  | { type: "media.video.start"; dreamId: string; userId: string; chatId: number }
  | {
      type: "media.video.poll";
      dreamId: string;
      userId: string;
      chatId: number;
      assetId: string;
      jobId: string;
    }
  | { type: "insights.weekly"; userId: string; chatId: number; periodStart: string; periodEnd: string }
  | { type: "checkin.morning"; userId: string; chatId: number };

// ----------------------------------------------------------- session state

export type SessionPhase = "idle" | "capturing" | "confirming";

export interface Session {
  phase: SessionPhase;
  dreamId: string | null;
  questionCount: number;
  coverage: Coverage;
  /** rolling window of recent turns for the conversation agent */
  history: Array<{ role: "user" | "companion"; content: string }>;
}

// ----------------------------------------------------------- db row shapes

export interface UserRow {
  id: string;
  tg_user_id: number;
  tg_chat_id: number;
  first_name: string | null;
  username: string | null;
  language: string;
  timezone: string;
  prefs: {
    art_style: string;
    interpretation_style: string;
    morning_checkin: { enabled: boolean; hour: number };
  };
  onboarded_at: string | null;
}

export interface DreamRow {
  id: string;
  user_id: string;
  status: "capturing" | "ready" | "processing" | "delivered" | "failed";
  raw_text: string;
  structured: DreamStructure | null;
  dreamed_on: string;
  created_at: string;
}

export interface MemoryRecall {
  facts: Array<{ kind: string; content: string }>;
  recurring: Array<{
    display_name: string;
    type: string;
    times_seen: number;
    first_seen_at: string;
    avg_sentiment_recent: number | null;
  }>;
  similarDreams: Array<{ title: string; summary: string; dreamed_on: string; similarity: number }>;
}
