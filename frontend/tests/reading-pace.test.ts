import { describe, expect, it } from "vitest";
import { paceLine, readingPace, readingTimeLabel } from "@/lib/reading-pace";

const b = (title: string, days: number | null, words: number | null, fin = "2026-05-01") => ({
  title, author: "", words, finished_on: days == null ? null : fin, reading_days: days,
});

describe("reading pace", () => {
  it("labels reading time", () => {
    expect(readingTimeLabel(9)).toBe("Read in 9 days");
    expect(readingTimeLabel(1)).toBe("Read in 1 day");
    expect(readingTimeLabel(null)).toBeNull();
  });
  it("summarises timed books only", () => {
    const p = readingPace([b("A", 10, 100000), b("B", 2, null), b("C", null, 50000), b("D", 6, 80000)], 2026)!;
    expect(p.books).toBe(3);
    expect(p.avgDays).toBe(6);
    expect(p.wordsPerDay).toBe(180000 / 16);
  });
  it("folds into one line", () => {
    expect(paceLine([b("A", 10, 100000), b("B", 2, null), b("D", 6, 80000)], 2026)).toBe("6 days a book · 11,250 words a day");
    expect(paceLine([b("A", 12, null)], 2026)).toBe("12 days a book");
    expect(paceLine([b("A", 1, null)], 2026)).toBe("1 day a book");
    expect(paceLine([b("A", 2, null), b("B", 3, null)], 2026)).toBe("2.5 days a book");
    expect(paceLine([], 2026)).toBeNull();
  });
  it("filters by finish year and returns null when none", () => {
    expect(readingPace([b("A", 3, 1, "2025-12-31")], 2026)).toBeNull();
    expect(readingPace([b("A", 3, 1, "2025-12-31")], null)?.books).toBe(1);
  });
});

import { dateSpanLabel, finishBounds } from "@/lib/reading-pace";

describe("finish bounds", () => {
  const today = new Date(2026, 11, 14);
  it("bounds the finish to the read month", () => {
    expect(finishBounds(2026, 3, today)).toEqual({ min: "2026-03-01", max: "2026-03-31" });
  });
  it("bounds to the read year, capped at today", () => {
    expect(finishBounds(2026, null, today)).toEqual({ min: "2026-01-01", max: "2026-12-14" });
    expect(finishBounds(2024, 2, today)).toEqual({ min: "2024-02-01", max: "2024-02-29" });
  });
});

describe("date spans", () => {
  it("labels spans", () => {
    expect(dateSpanLabel("2026-03-03", "2026-03-11")).toBe("Mar 3 – Mar 11, 2026");
    expect(dateSpanLabel("2025-12-28", "2026-01-04")).toBe("Dec 28, 2025 – Jan 4, 2026");
    expect(dateSpanLabel(null, "2026-03-11")).toBe("Finished Mar 11, 2026");
    expect(dateSpanLabel(null, null)).toBeNull();
  });
});
