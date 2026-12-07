// Safety is enforced in prompts; these tests keep it that way (docs/10).
import { describe, expect, it } from "vitest";
import { SAFETY_BLOCK } from "../src/prompts/persona";
import { conversationSystemPrompt } from "../src/prompts/conversation";
import { interpretationSystemPrompt } from "../src/prompts/interpretation";
import { weeklySystemPrompt } from "../src/prompts/weekly";
import { storySystemPrompt } from "../src/prompts/story";
import { storyboardSystemPrompt } from "../src/prompts/storyboard";
import { videoPromptSystemPrompt } from "../src/prompts/videoPrompt";
import { memorySystemPrompt } from "../src/prompts/memory";
import { EMPTY_COVERAGE } from "../src/lib/coverage";

const emptyRecall = { facts: [], recurring: [], similarDreams: [] };

const interpretive = {
  conversation: conversationSystemPrompt({
    coverage: EMPTY_COVERAGE,
    questionCount: 0,
    maxQuestions: 4,
    recall: emptyRecall,
  }),
  interpretation: interpretationSystemPrompt({ interpretationStyle: "gentle", recall: emptyRecall }),
  weekly: weeklySystemPrompt(),
};

describe("safety block", () => {
  it.each(Object.entries(interpretive))("is present verbatim in %s prompt", (_name, prompt) => {
    expect(prompt).toContain(SAFETY_BLOCK);
  });

  it("bans presenting interpretation as fact and requires hedging", () => {
    expect(SAFETY_BLOCK).toContain("Never present an interpretation as objective truth");
    expect(SAFETY_BLOCK).toContain("this may reflect");
    expect(SAFETY_BLOCK).toContain("it might be connected to");
  });

  it("bans supernatural claims, diagnosis and magical thinking", () => {
    expect(SAFETY_BLOCK).toContain("Never claim supernatural knowledge");
    expect(SAFETY_BLOCK).toContain("Never diagnose");
    expect(SAFETY_BLOCK).toContain("Never encourage magical thinking");
  });
});

describe("conversation prompt", () => {
  it("enforces one question at a time and no premature interpretation", () => {
    expect(interpretive.conversation).toContain("AT MOST ONE question");
    expect(interpretive.conversation).toContain("Do NOT interpret the dream yet");
  });

  it("distinguishes dark dream content from real distress", () => {
    expect(interpretive.conversation).toContain('flag="distress"');
    expect(interpretive.conversation).toMatch(/dark dream content alone is normal/i);
  });

  it("surfaces coverage gaps to the model", () => {
    expect(interpretive.conversation).toContain("what the dreamer felt (emotions)");
  });
});

describe("interpretation prompt", () => {
  it("explicitly bans verdict language", () => {
    expect(interpretive.interpretation).toContain('Never write "this means"');
  });

  it("injects memory recall sections", () => {
    const withMemory = interpretationSystemPrompt({
      interpretationStyle: "gentle",
      recall: {
        facts: [{ kind: "stressor", content: "job decision pending" }],
        recurring: [
          { display_name: "water", type: "symbol", times_seen: 12, first_seen_at: "2026-03-01T00:00:00Z", avg_sentiment_recent: 0.2 },
        ],
        similarDreams: [],
      },
    });
    expect(withMemory).toContain("job decision pending");
    expect(withMemory).toContain("seen 12×");
  });
});

describe("weekly prompt", () => {
  it("forbids inventing statistics", () => {
    expect(interpretive.weekly).toContain("ONLY the statistics provided");
    expect(interpretive.weekly).toContain("Never invent counts");
  });
});

describe("story prompt", () => {
  it("preserves the dream's real ending and bans moralizing", () => {
    const p = storySystemPrompt();
    expect(p).toContain("Keep the dream's ACTUAL ending");
    expect(p).toContain("Do not moralize");
  });
});

describe("video chain prompts", () => {
  it("storyboard prompt embeds the duration cap and continuous-motion rule", () => {
    const p = storyboardSystemPrompt(6);
    expect(p).toContain("at most 6 seconds");
    expect(p).toContain("CONTINUOUS MOTION");
    expect(p).toContain("No dialogue");
  });

  it("video prompt embeds provider constraints", () => {
    const p = videoPromptSystemPrompt({
      maxPromptChars: 1500,
      maxDurationSeconds: 6,
      supportsNegativePrompt: false,
    });
    expect(p).toContain("1500 characters");
    expect(p).toContain("No negative prompt support");
    expect(p).toContain("Front-load the subject");
  });
});

describe("memory prompt", () => {
  it("instructs merging against the existing index", () => {
    const p = memorySystemPrompt({
      entityIndex: [{ canonical_key: "water", type: "symbol", display_name: "вода", aliases: ["sea"] }],
      activeFacts: [],
    });
    expect(p).toContain("MERGE, don't duplicate");
    expect(p).toContain("water");
  });
});
