import { describe, expect, it } from "vitest";
import { EMPTY_COVERAGE, coveredCount, describeGaps, isSufficient, mergeCoverage } from "../src/lib/coverage";

describe("coverage state machine", () => {
  it("merge is monotonic: once covered, stays covered", () => {
    const a = { ...EMPTY_COVERAGE, emotions: true };
    const b = { ...EMPTY_COVERAGE, ending: true }; // model "forgot" emotions
    const merged = mergeCoverage(a, b);
    expect(merged.emotions).toBe(true);
    expect(merged.ending).toBe(true);
    expect(coveredCount(merged)).toBe(2);
  });

  it("sufficient at 4 of 5 aspects even with question budget left", () => {
    const c = { emotions: true, people: true, setting: true, peak_moment: true, ending: false };
    expect(isSufficient(c, 1, 4)).toBe(true);
  });

  it("not sufficient with sparse coverage and budget remaining", () => {
    const c = { ...EMPTY_COVERAGE, emotions: true };
    expect(isSufficient(c, 2, 4)).toBe(false);
  });

  it("question cap forces sufficiency regardless of coverage", () => {
    expect(isSufficient(EMPTY_COVERAGE, 4, 4)).toBe(true);
  });

  it("gaps are ordered by importance: emotions first", () => {
    const gaps = describeGaps(EMPTY_COVERAGE);
    expect(gaps).toHaveLength(5);
    expect(gaps[0]).toContain("emotions");
  });
});
