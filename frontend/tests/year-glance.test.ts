/** The year-at-a-glance strip atop Stats (`lib/year-glance`). */
import { describe, expect, it } from "vitest";
import { bestOfYear, biggestYearLine, countDelta, glanceTrack, percentDelta, scoreDelta, yearFigures } from "@/lib/year-glance";

const book = (author: string, wa: number, words: number | null, year_read: number, earlier: number[] = []) => ({
  author, wa, words, year_read, earlier_reads: earlier.map((y) => ({ year_read: y, read_month: null })),
});

const fiction = [
  book("Steven Erikson", 9.7, 390_000, 2026),
  book("steven  erikson", 8.0, 300_000, 2026),
  book("Frank Herbert", 9.0, 188_000, 2026, [2025]),
  book("Ursula K. Le Guin", 7.0, null, 2025),
  book("Unscored", 0, 50_000, 2026),
];
const nonfiction = [book("Mary Beard", 8.0, 120_000, 2026), book("Robert Caro", 9.0, 500_000, 2024)];

describe("year figures", () => {
  it("counts both tracks and every read's year", () => {
    expect(yearFigures(fiction, nonfiction, 2026, "fiction").words).toBe(390_000 + 300_000 + 188_000 + 50_000 + 120_000);
    // A reread counts in its earlier year too.
    expect(yearFigures(fiction, nonfiction, 2025, "fiction").words).toBe(188_000);
    expect(yearFigures(fiction, nonfiction, 2025, "fiction").authors).toBe(2);
  });
  it("averages one track's scored books only", () => {
    expect(yearFigures(fiction, nonfiction, 2026, "fiction").avg).toBeCloseTo((9.7 + 8.0 + 9.0) / 3);
    expect(yearFigures(fiction, nonfiction, 2026, "nonfiction").avg).toBe(8.0);
    expect(yearFigures(fiction, nonfiction, 2023, "fiction").avg).toBeNull();
  });
  it("counts an author once, whatever the case or spacing", () => {
    expect(yearFigures(fiction, nonfiction, 2026, "fiction").authors).toBe(4);
  });
  it("picks fiction when the year has scored fiction, else nonfiction", () => {
    expect(glanceTrack(fiction, 2026)).toBe("fiction");
    expect(glanceTrack(fiction, 2024)).toBe("nonfiction");
  });
});

describe("deltas", () => {
  it("states a count's change on the year before", () => {
    expect(countDelta(82, 74, 2025)).toEqual({ text: "+8 on 2025", dir: "up" });
    expect(countDelta(70, 74, 2025)).toEqual({ text: "−4 on 2025", dir: "down" });
    expect(countDelta(74, 74, 2025)).toEqual({ text: "Same as 2025", dir: "same" });
    expect(countDelta(5, 0, 2025)).toBeNull();
  });
  it("states a total's change as a whole percent", () => {
    expect(percentDelta(99, 100, 2025)).toEqual({ text: "−1% on 2025", dir: "down" });
    expect(percentDelta(150, 100, 2025)).toEqual({ text: "+50% on 2025", dir: "up" });
    expect(percentDelta(1004, 1000, 2025)).toEqual({ text: "Same as 2025", dir: "same" });
    expect(percentDelta(10, 0, 2025)).toBeNull();
    // No word counts this year: the tile shows "—", never a −100% drop.
    expect(percentDelta(0, 100, 2025)).toBeNull();
  });
  it("states a score's change to two places", () => {
    expect(scoreDelta(7.72, 7.5, 2025)).toEqual({ text: "+0.22 on 2025", dir: "up" });
    expect(scoreDelta(7.5, 7.72, 2025)).toEqual({ text: "−0.22 on 2025", dir: "down" });
    expect(scoreDelta(7.721, 7.719, 2025)).toEqual({ text: "Same as 2025", dir: "same" });
    expect(scoreDelta(null, 7.5, 2025)).toBeNull();
  });
});

describe("the chart's headline", () => {
  it("says when the latest year is the biggest", () => {
    expect(biggestYearLine([{ year: 2026, books: 82 }, { year: 2025, books: 74 }])).toBe("2026 is your biggest year yet: 82 books.");
    expect(biggestYearLine([{ year: 2025, books: 82 }, { year: 2026, books: 82 }])).toBe("2026 ties your biggest year: 82 books.");
  });
  it("names the biggest year otherwise (the latest of any tie)", () => {
    expect(biggestYearLine([{ year: 2023, books: 90 }, { year: 2024, books: 90 }, { year: 2026, books: 1 }]))
      .toBe("Your biggest year is 2024, with 90 books.");
  });
  it("handles one year and none", () => {
    expect(biggestYearLine([{ year: 2026, books: 1 }])).toBe("1 book in 2026.");
    expect(biggestYearLine([])).toBeNull();
  });
});

describe("the year's best", () => {
  const lib = [
    { title: "A", rank: 4, year_read: 2026 },
    { title: "B", rank: 1, year_read: 2024, earlier_reads: [] },
    { title: "C", rank: 2, year_read: 2025, earlier_reads: [{ year_read: 2026, read_month: 2 }] },
    { title: "D", rank: 0, year_read: 2026 },
  ];
  it("takes the highest-ranked book read that year, rereads included", () => {
    expect(bestOfYear(lib, 2026)?.title).toBe("C");
    expect(bestOfYear(lib, 2024)?.title).toBe("B");
  });
  it("is null for a year with no ranked book", () => {
    expect(bestOfYear(lib, 2020)).toBeNull();
  });
});
