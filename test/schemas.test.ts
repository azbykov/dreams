import { describe, expect, it } from "vitest";
import { AgentOutputError, extractJson, parseAgentJson } from "../src/lib/json";
import {
  ConversationTurnSchema,
  DreamStructureSchema,
  MemoryUpdateSchema,
  StoryboardSchema,
} from "../src/types";

const validTurn = {
  reply: "That sounds intense. What did you feel as the water rose?",
  coverage: { emotions: false, people: true, setting: true, peak_moment: false, ending: false },
  ready: false,
  flag: "none",
};

describe("parseAgentJson", () => {
  it("parses clean JSON", () => {
    const turn = parseAgentJson(ConversationTurnSchema, JSON.stringify(validTurn));
    expect(turn.flag).toBe("none");
  });

  it("tolerates markdown fences", () => {
    const raw = "```json\n" + JSON.stringify(validTurn) + "\n```";
    expect(parseAgentJson(ConversationTurnSchema, raw).ready).toBe(false);
  });

  it("tolerates leading prose", () => {
    const raw = "Here is the JSON you asked for:\n" + JSON.stringify(validTurn);
    expect(parseAgentJson(ConversationTurnSchema, raw).reply).toContain("water");
  });

  it("throws AgentOutputError on schema violation", () => {
    const bad = { ...validTurn, flag: "panic" };
    expect(() => parseAgentJson(ConversationTurnSchema, JSON.stringify(bad))).toThrow(AgentOutputError);
  });

  it("throws AgentOutputError on non-JSON", () => {
    expect(() => parseAgentJson(ConversationTurnSchema, "I cannot do that")).toThrow(AgentOutputError);
  });

  it("extractJson finds the outermost object", () => {
    expect(extractJson('noise {"a": {"b": 1}} trailing')).toBe('{"a": {"b": 1}}');
  });
});

describe("agent contracts", () => {
  it("DreamStructure accepts a realistic extraction", () => {
    const result = DreamStructureSchema.safeParse({
      title: "Поезд без машиниста",
      summary: "A driverless train through a flooded city.",
      narrative_arc: ["boarding", "flooding", "rooftop escape"],
      mood: "anxious wonder",
      lucidity: 1,
      vividness: 4,
      entities: [
        { type: "symbol", name: "train", salience: 0.9, sentiment: -0.2, note: "no driver this time" },
        { type: "emotion", name: "fear", salience: 0.7, sentiment: -0.8 },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("Storyboard rejects more than 4 scenes", () => {
    const scenes = Array.from({ length: 5 }, (_, i) => ({
      n: i + 1,
      action: "x",
      camera: "push-in",
      duration_s: 2,
    }));
    expect(StoryboardSchema.safeParse({ logline: "l", scenes, total_duration_s: 10 }).success).toBe(false);
  });

  it("MemoryUpdate defaults aliases and validates ops", () => {
    const parsed = MemoryUpdateSchema.parse({
      entity_ops: [
        { canonical_key: "water", type: "symbol", display_name: "вода", salience: 0.8, sentiment: 0.1 },
      ],
      fact_ops: [
        { op: "add", kind: "stressor", content: "job decision pending", confidence: 0.8 },
      ],
    });
    expect(parsed.entity_ops[0]!.aliases).toEqual([]);
  });
});
