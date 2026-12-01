import { describe, expect, it } from "vitest";
import { goalLines, parseGoal, yearFraction, formatWordCount } from "../lib/reading-goal";

describe("yearFraction", () => {
  it("is 0 before, 1 after, and counts today", () => {
    expect(yearFraction(2026, new Date(2025, 11, 31))).toBe(0);
    expect(yearFraction(2026, new Date(2027, 0, 2))).toBe(1);
    expect(yearFraction(2026, new Date(2026, 0, 1, 9))).toBeCloseTo(1 / 365);
    expect(yearFraction(2026, new Date(2026, 6, 2, 12))).toBeCloseTo(183 / 365);
  });
});

describe("goalLines", () => {
  const mid = new Date(2026, 6, 2, 12); // day 183 of 365 → ~0.501
  it("reports progress and pace for books", () => {
    const [b] = goalLines({ year: 2026, books: 40 }, { books: 18, words: 0 }, mid);
    expect(b.summary).toBe("18 of 40 books");
    expect(b.pace).toBe("On pace for 36 · 2 behind");
    expect(b.fraction).toBeCloseTo(0.45);
  });
  it("shows words in K/M and says when you're ahead", () => {
    const [, w] = goalLines({ year: 2026, books: 10, words: 3_000_000 }, { books: 9, words: 2_000_000 }, mid);
    expect(w.summary).toBe("2M of 3M words");
    expect(w.pace).toMatch(/ahead$/);
  });
  it("says the goal is reached, and drops pace once the year is over", () => {
    expect(goalLines({ year: 2026, books: 5 }, { books: 6, words: 0 }, mid)[0].pace).toBe("Goal reached");
    expect(goalLines({ year: 2025, books: 50 }, { books: 40, words: 0 }, mid)[0].pace).toBeNull();
  });
  it("no goal → nothing", () => {
    expect(goalLines(null, { books: 1, words: 1 }, mid)).toEqual([]);
  });
});

describe("parseGoal", () => {
  it("keeps only this year's positive whole targets", () => {
    expect(parseGoal({ year: 2026, books: 40.4, words: -1 }, 2026)).toEqual({ year: 2026, books: 40, words: null });
    expect(parseGoal({ year: 2025, books: 40 }, 2026)).toBeNull();
    expect(parseGoal({ year: 2026 }, 2026)).toBeNull();
    expect(parseGoal("40", 2026)).toBeNull();
  });
});

it("formatWordCount", () => {
  expect(formatWordCount(2_400_000)).toBe("2.4M");
  expect(formatWordCount(150_400)).toBe("150K");
});
