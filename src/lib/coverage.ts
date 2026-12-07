import type { Coverage } from "../types";

export const EMPTY_COVERAGE: Coverage = {
  emotions: false,
  people: false,
  setting: false,
  peak_moment: false,
  ending: false,
};

/** Merge: once an aspect is covered it stays covered (models can flap). */
export function mergeCoverage(prev: Coverage, next: Coverage): Coverage {
  return {
    emotions: prev.emotions || next.emotions,
    people: prev.people || next.people,
    setting: prev.setting || next.setting,
    peak_moment: prev.peak_moment || next.peak_moment,
    ending: prev.ending || next.ending,
  };
}

export function coveredCount(c: Coverage): number {
  return Object.values(c).filter(Boolean).length;
}

/** Gaps rendered for the conversation prompt, most important first. */
export function describeGaps(c: Coverage): string[] {
  const gaps: string[] = [];
  if (!c.emotions) gaps.push("what the dreamer felt (emotions)");
  if (!c.peak_moment) gaps.push("the strongest / most vivid moment");
  if (!c.people) gaps.push("who appeared, and whether they were familiar");
  if (!c.setting) gaps.push("where it took place, and whether the place was familiar");
  if (!c.ending) gaps.push("how the dream ended");
  return gaps;
}

/**
 * Capture is sufficient when ≥4 of 5 aspects are covered, or the follow-up
 * budget is spent. Code — not the model — owns this transition (docs/04).
 */
export function isSufficient(c: Coverage, questionCount: number, maxQuestions: number): boolean {
  return coveredCount(c) >= 4 || questionCount >= maxQuestions;
}
