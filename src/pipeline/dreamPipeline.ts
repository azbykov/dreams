import type { Env } from "../env";
import { Repo } from "../db/repo";
import { OpenAIClient } from "../providers/openai";
import { videoProviderFrom } from "../providers/video";
import {
  runArtDirector,
  runExtractor,
  runFilmDirector,
  runInterpreter,
  runMemoryManager,
  runPromptOptimizer,
  runStoryWriter,
} from "../agents";
import { once, sendOnce } from "../state/session";
import { TelegramApi } from "../telegram/api";
import { COPY, KB, renderInterpretation, renderStory } from "../telegram/ui";
import type { ArtDirection, DreamStructure, Story } from "../types";

/**
 * The heart of the product (docs/04): transcript → structure → memory →
 * interpretation → story → art direction → (image job) → storyboard →
 * optimized prompt → (video job). Artifacts are sent progressively; every
 * step is idempotent so queue retries only redo what failed.
 */
export async function processDream(
  env: Env,
  msg: { dreamId: string; userId: string; chatId: number },
): Promise<void> {
  const { dreamId, userId, chatId } = msg;
  const repo = new Repo(env);
  const ai = OpenAIClient.from(env);
  const tg = TelegramApi.from(env);

  const dream = await repo.getDream(dreamId);
  const user = await repo.getUser(userId);
  if (!dream || !user) {
    console.warn(`dream.process: missing dream/user ${dreamId}`);
    return;
  }
  if (dream.status === "delivered") return;

  const transcriptRows = await repo.getTranscript(dreamId);
  const transcript =
    transcriptRows.map((m) => `${m.role}: ${m.content}`).join("\n") || dream.raw_text;

  // 1. Structure ------------------------------------------------------------
  let structure: DreamStructure;
  let embedding: number[];
  if (dream.structured) {
    structure = dream.structured;
    embedding = await ai.embed(`${structure.title}\n${structure.summary}\n${structure.mood}`);
  } else {
    structure = await runExtractor(ai, transcript);
    embedding = await ai.embed(`${structure.title}\n${structure.summary}\n${structure.mood}`);
    await repo.saveStructured(dreamId, structure, embedding);
  }

  // 2. Memory write (isolated: never blocks artifact delivery — docs/07) ----
  try {
    if (await once(env, `mem:${dreamId}`)) {
      const [entityIndex, recall] = await Promise.all([
        repo.entityIndex(userId),
        repo.recallForUser(userId),
      ]);
      const update = await runMemoryManager(ai, {
        structure,
        transcript,
        entityIndex,
        activeFacts: recall.facts,
      });
      await repo.applyMemoryUpdate(userId, dreamId, update);
    }
  } catch (err) {
    console.error(`memory update failed for ${dreamId} (continuing)`, err);
  }

  // 3. Recall for interpretation --------------------------------------------
  const recall = await repo.recallForUser(userId, { embedding, excludeDreamId: dreamId });
  recall.recurring = await repo.entityStatsForDream(dreamId); // scoped stats beat generic ones

  // 4. Interpretation --------------------------------------------------------
  let interpretationDraft = await repo.getInterpretation(dreamId);
  if (!interpretationDraft) {
    interpretationDraft = await runInterpreter(ai, {
      structure,
      recall,
      interpretationStyle: user.prefs.interpretation_style,
    });
    await repo.saveInterpretation(dreamId, interpretationDraft);
  }
  const interpretation = interpretationDraft;
  await sendOnce(env, `sent:${dreamId}:interpretation`, () =>
    tg.sendMessage(chatId, renderInterpretation(interpretation)),
  );

  // 5. Story ------------------------------------------------------------------
  let storyDraft: Story | null = await repo.getStory(dreamId);
  if (!storyDraft) {
    storyDraft = await runStoryWriter(ai, structure, dream.raw_text);
    await repo.saveStory(dreamId, storyDraft);
  }
  const story = storyDraft;
  await sendOnce(env, `sent:${dreamId}:story`, () => tg.sendMessage(chatId, renderStory(story)));

  // 6. Art direction → image job ----------------------------------------------
  const board = await repo.getStoryboard(dreamId);
  let art = board?.art as ArtDirection | undefined;
  if (!art) {
    art = await runArtDirector(ai, { structure, story, artStyle: user.prefs.art_style });
    await repo.upsertStoryboard(dreamId, { art });
  }
  if (!(await repo.findAsset(dreamId, "image"))) {
    await env.TASKS.send({ type: "media.image", dreamId, userId, chatId });
  }

  // 7. Storyboard → optimized prompt → video job --------------------------------
  const provider = videoProviderFrom(env);
  let spec = board?.spec as Awaited<ReturnType<typeof runFilmDirector>> | undefined;
  if (!spec) {
    spec = await runFilmDirector(ai, {
      structure,
      story,
      art,
      maxDurationSeconds: provider.constraints.maxDurationSeconds,
    });
    await repo.upsertStoryboard(dreamId, { spec });
  }
  let videoPrompt = board?.video_prompt;
  if (!videoPrompt) {
    const optimized = await runPromptOptimizer(ai, {
      storyboard: spec,
      art,
      constraints: provider.constraints,
    });
    videoPrompt = optimized.video_prompt;
    await repo.upsertStoryboard(dreamId, {
      video_prompt: videoPrompt,
      ...(optimized.negative_prompt ? { negative_prompt: optimized.negative_prompt } : {}),
    });
  }
  if (!(await repo.findAsset(dreamId, "video"))) {
    await env.TASKS.send({ type: "media.video.start", dreamId, userId, chatId });
    await sendOnce(env, `sent:${dreamId}:filming`, () => tg.sendMessage(chatId, COPY.filming));
  }

  await repo.setDreamStatus(dreamId, "delivered");
}

/** Terminal failure path: honest apology + retry button (docs/09). */
export async function notifyDreamFailed(env: Env, dreamId: string, chatId: number): Promise<void> {
  const repo = new Repo(env);
  await repo.setDreamStatus(dreamId, "failed");
  await TelegramApi.from(env).sendMessage(chatId, COPY.pipelineFailed, {
    replyMarkup: KB.retry(dreamId),
  });
}
