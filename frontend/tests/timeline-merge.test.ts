import { describe, expect, it } from "vitest";
import { mergeTimelines } from "@/lib/timeline-merge";
import type { TimelineResponse } from "@/lib/types";

const month = (year: number, m: number, books: number, avg_wa: number, top: string, top_wa: number, words: number | null) => ({
  year, month: m, books, total_words: words, avg_words: words != null ? words / books : null, avg_wa,
  avg_total_average: avg_wa - 0.5, genres: 1, authors: 1, top_book: top, top_wa,
});

const fiction: TimelineResponse = {
  rows: [{ year: 2025, books: 3, avg_wa: 8, avg_words: 100000, story: 8 }, { year: 2026, books: 1, avg_wa: 7, avg_words: 50000 }],
  months: [month(2026, 3, 1, 7, "F1", 7, 50000)],
  month_books: { "2026-3": [{ title: "F1", author: "A", wa: 7 }] },
  categories: ["Story"],
};
const nonfiction: TimelineResponse = {
  rows: [{ year: 2026, books: 3, avg_wa: 9, avg_words: null }, { year: 2027, books: 1, avg_wa: 6, avg_words: null }],
  months: [month(2026, 3, 1, 9, "N1", 9, null), month(2026, 4, 2, 6, "N2", 6.5, null)],
  month_books: { "2026-3": [{ title: "N1", author: "B", wa: 9 }] },
  categories: ["Substance"],
};

describe("mergeTimelines", () => {
  const m = mergeTimelines(fiction, nonfiction);

  it("adds book counts per year and keeps every year, oldest first", () => {
    expect(m.rows.map((r) => [r.year, r.books])).toEqual([[2025, 3], [2026, 4], [2027, 1]]);
  });

  it("averages are book-weighted means of each track's own average", () => {
    expect(m.rows.find((r) => r.year === 2026)!.avg_wa).toBe(8.5); // (7×1 + 9×3) / 4
    expect(m.rows.find((r) => r.year === 2025)!.avg_wa).toBe(8);
  });

  it("drops category averages (the tracks score different categories)", () => {
    expect(m.rows[0]).not.toHaveProperty("story");
  });

  it("merges a month read in both tracks, with the higher standout", () => {
    const mar = m.months.find((x) => x.month === 3)!;
    expect(mar.books).toBe(2);
    expect(mar.avg_wa).toBe(8);
    expect(mar.top_book).toBe("N1");
    expect(mar.total_words).toBe(50000);
    expect(m.months.map((x) => x.month)).toEqual([3, 4]);
  });

  it("tags each month-shelf book with its track, best first", () => {
    expect(m.month_books["2026-3"]).toEqual([
      { title: "N1", author: "B", wa: 9, kind: "nonfiction" },
      { title: "F1", author: "A", wa: 7, kind: "fiction" },
    ]);
  });
});
