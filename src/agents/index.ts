// Agent layer (docs/04): each agent is a pure function (typed input) →
// (zod-validated output) over the OpenAI client. No Telegram, no database.

import { CONFIG } from "../config";
import type { OpenAIClient } from "../providers/openai";
import type { VideoConstraints } from "../providers/video";
import {
  ArtDirectionSchema,
  ConversationTurnSchema,
  DreamStructureSchema,
  InterpretationSchema,
  MemoryUpdateSchema,
  StoryboardSchema,
  StorySchema,
  VideoPromptSchema,
  WeeklyInsightSchema,
  type ArtDirection,
  type ConversationTurn,
  type Coverage,
  type DreamStructure,
  type Interpretation,
  type MemoryRecall,
  type MemoryUpdate,
  type Story,
  type Storyboard,
  type VideoPrompt,
  type WeeklyInsight,
} from "../types";
import { conversationSystemPrompt } from "../prompts/conversation";
import { extractionSystemPrompt } from "../prompts/extraction";
import { interpretationSystemPrompt } from "../prompts/interpretation";
import { storySystemPrompt } from "../prompts/story";
import { artDirectionSystemPrompt } from "../prompts/artDirection";
import { storyboardSystemPrompt } from "../prompts/storyboard";
import { videoPromptSystemPrompt } from "../prompts/videoPrompt";
import { memorySystemPrompt } from "../prompts/memory";
import { weeklySystemPrompt } from "../prompts/weekly";

const M = CONFIG.models;

// 1. Conversation Agent
export async function runConversationAgent(
  ai: OpenAIClient,
  input: {
    history: Array<{ role: "user" | "companion"; content: string }>;
    coverage: Coverage;
    questionCount: number;
    recall: Pick<MemoryRecall, "facts" | "recurring">;
    firstName?: string | null;
  },
): Promise<ConversationTurn> {
  const system = conversationSystemPrompt({
    coverage: input.coverage,
    questionCount: input.questionCount,
    maxQuestions: CONFIG.conversation.maxFollowUpQuestions,
    recall: input.recall,
    firstName: input.firstName,
  });
  const messages = [
    { role: "system" as const, content: system },
    ...input.history.map((m) => ({
      role: m.role === "user" ? ("user" as const) : ("assistant" as const),
      content: m.content,
    })),
  ];
  return ai.chatJson(M.mini, ConversationTurnSchema, messages, 800);
}

// 2. Dream Analyzer
export async function runExtractor(ai: OpenAIClient, transcript: string): Promise<DreamStructure> {
  return ai.chatJson(M.mini, DreamStructureSchema, [
    { role: "system", content: extractionSystemPrompt() },
    { role: "user", content: `Full dream conversation transcript:\n\n${transcript}` },
  ]);
}

// 3. Memory Manager
export async function runMemoryManager(
  ai: OpenAIClient,
  input: {
    structure: DreamStructure;
    transcript: string;
    entityIndex: Array<{ canonical_key: string; type: string; display_name: string; aliases: string[] }>;
    activeFacts: Array<{ kind: string; content: string }>;
  },
): Promise<MemoryUpdate> {
  return ai.chatJson(M.mini, MemoryUpdateSchema, [
    { role: "system", content: memorySystemPrompt({ entityIndex: input.entityIndex, activeFacts: input.activeFacts }) },
    {
      role: "user",
      content: `Structured dream:\n${JSON.stringify(input.structure, null, 2)}\n\nConversation transcript:\n${input.transcript}`,
    },
  ]);
}

// 4. Psychological Interpreter
export async function runInterpreter(
  ai: OpenAIClient,
  input: { structure: DreamStructure; recall: MemoryRecall; interpretationStyle: string },
): Promise<Interpretation> {
  return ai.chatJson(M.full, InterpretationSchema, [
    { role: "system", content: interpretationSystemPrompt({ interpretationStyle: input.interpretationStyle, recall: input.recall }) },
    { role: "user", content: `The dream:\n${JSON.stringify(input.structure, null, 2)}` },
  ]);
}

// 5. Story Writer
export async function runStoryWriter(
  ai: OpenAIClient,
  structure: DreamStructure,
  rawText: string,
): Promise<Story> {
  return ai.chatJson(M.full, StorySchema, [
    { role: "system", content: storySystemPrompt() },
    {
      role: "user",
      content: `Structured dream:\n${JSON.stringify(structure, null, 2)}\n\nThe dreamer's own words:\n${rawText}`,
    },
  ], 2000);
}

// 6. Art Director
export async function runArtDirector(
  ai: OpenAIClient,
  input: { structure: DreamStructure; story: Story; artStyle: string },
): Promise<ArtDirection> {
  return ai.chatJson(M.mini, ArtDirectionSchema, [
    { role: "system", content: artDirectionSystemPrompt(input.artStyle) },
    {
      role: "user",
      content: `Dream:\n${JSON.stringify(input.structure, null, 2)}\n\nStory:\n${input.story.title}\n${input.story.story}`,
    },
  ]);
}

// 7. Film Director
export async function runFilmDirector(
  ai: OpenAIClient,
  input: { structure: DreamStructure; story: Story; art: ArtDirection; maxDurationSeconds: number },
): Promise<Storyboard> {
  return ai.chatJson(M.full, StoryboardSchema, [
    { role: "system", content: storyboardSystemPrompt(input.maxDurationSeconds) },
    {
      role: "user",
      content:
        `Dream:\n${JSON.stringify(input.structure, null, 2)}\n\n` +
        `Story:\n${input.story.story}\n\n` +
        `Art direction:\n${JSON.stringify(input.art, null, 2)}`,
    },
  ]);
}

// 8. Prompt Optimizer
export async function runPromptOptimizer(
  ai: OpenAIClient,
  input: { storyboard: Storyboard; art: ArtDirection; constraints: VideoConstraints },
): Promise<VideoPrompt> {
  const result = await ai.chatJson(M.mini, VideoPromptSchema, [
    { role: "system", content: videoPromptSystemPrompt(input.constraints) },
    {
      role: "user",
      content: `Storyboard:\n${JSON.stringify(input.storyboard, null, 2)}\n\nArt direction:\n${JSON.stringify(input.art, null, 2)}`,
    },
  ]);
  // Hard-enforce the provider's char limit regardless of model obedience.
  return { ...result, video_prompt: result.video_prompt.slice(0, input.constraints.maxPromptChars) };
}

// 9. Weekly Insight Generator
export async function runInsightGenerator(
  ai: OpenAIClient,
  input: { stats: unknown; language: string; firstName?: string | null },
): Promise<WeeklyInsight> {
  return ai.chatJson(M.full, WeeklyInsightSchema, [
    { role: "system", content: weeklySystemPrompt() },
    {
      role: "user",
      content:
        `Dreamer's language: ${input.language}${input.firstName ? `, name: ${input.firstName}` : ""}\n\n` +
        `Pre-computed statistics for the period:\n${JSON.stringify(input.stats, null, 2)}`,
    },
  ]);
}
