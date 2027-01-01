import { describe, expect, it } from "vitest";
import {
  buildWrapped, daysUntilWrapped, splitAuthors, wrappedOpen, wrappedSeason, wrappedYears,
} from "../lib/wrapped";
import type { YearBook } from "../lib/year-review";
import type { Book, DeltaLogEntry, TimelineRow } from "../lib/types";

const book = (title: string, wa: number, extra: Partial<Book> = {}): Book => ({
  rank: 0, title, author: "A", genre: "Epic Fantasy", series: "Standalone", series_number: null,
  words: 100_000, year: null, year_read: 2026, wa, components: {}, category_avgs: {}, ...extra,
});
const fic = (b: Book): YearBook => ({ kind: "fiction", book: b });
const timed = (start: string, end: string) => ({
  started_on: start, finished_on: end,
  reading_days: Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1,
});

describe("when Wrapped opens", () => {
  it("opens past years always and the current year only on Dec 31", () => {
    expect(wrappedOpen(2025, new Date(2026, 4, 1))).toBe(true);
    expect(wrappedOpen(2026, new Date(2026, 11, 30))).toBe(false);
    expect(wrappedOpen(2026, new Date(2026, 11, 31))).toBe(true);
    expect(wrappedOpen(2026, new Date(2027, 0, 1))).toBe(true);
    expect(wrappedOpen(2027, new Date(2026, 11, 31))).toBe(false);
  });
  it("counts down to Dec 31", () => {
    expect(daysUntilWrapped(new Date(2026, 11, 15, 22))).toBe(16);
    expect(daysUntilWrapped(new Date(2026, 11, 31, 9))).toBe(0);
  });
  it("lists only open years, newest first", () => {
    const lib = [fic(book("X", 8, { year_read: 2026 })), fic(book("Y", 8, { year_read: 2025 }))];
    expect(wrappedYears(lib, new Date(2026, 11, 15))).toEqual([2025]);
    expect(wrappedYears(lib, new Date(2026, 11, 31))).toEqual([2026, 2025]);
  });
  it("is in season from Dec 31 through January", () => {
    expect(wrappedSeason(new Date(2026, 11, 31))).toBe(2026);
    expect(wrappedSeason(new Date(2027, 0, 20))).toBe(2026);
    expect(wrappedSeason(new Date(2027, 1, 1))).toBeNull();
    expect(wrappedSeason(new Date(2026, 11, 30))).toBeNull();
  });
});

describe("building a Wrapped", () => {
  const lib: YearBook[] = [
    fic(book("Old", 7, { year_read: 2025, author: "Old Hand", genre: "Horror", words: 50_000 })),
    fic(book("S1", 9.1, { series: "Saga", series_number: 1, read_month: 1, words: 400_000, author: "Old Hand",
      category_avgs: { Story: 9.5, Character: 8 }, components: { Story: { Plot: 9.6, Ending: 9.8 } },
      ...timed("2026-01-01", "2026-01-10") })),
    fic(book("S2", 8.2, { series: "Saga", series_number: 2, read_month: 1, words: 300_000, author: "Old Hand",
      category_avgs: { Story: 8, Character: 9.2 }, ...timed("2026-01-08", "2026-01-12") })),
    fic(book("S3", 7.9, { series: "Saga", series_number: 3, read_month: 2, author: "Old Hand",
      ...timed("2026-01-20", "2026-02-03") })),
    fic(book("Solo", 6.0, { read_month: 4, genre: "Mystery", author: "Jo & Bo", words: 60_000,
      ...timed("2026-04-01", "2026-04-03") })),
    { kind: "nonfiction", book: book("Facts", 7.5, { genre: "History", words: null, read_month: 4 }) },
  ];
  const rows: TimelineRow[] = [
    { year: 2025, books: 1, avg_wa: 7, avg_words: null, story: 7, character: 8 },
    { year: 2026, books: 4, avg_wa: 7.8, avg_words: null, story: 8, character: 7.5 },
  ];
  const d = (title: string, pred: number, act: number): DeltaLogEntry => ({
    id: 1, title, logged_at: "", read_year: 2026, read_month: 1, pred_wa: pred, act_wa: act, d_wa: act - pred,
  });
  const w = buildWrapped(2026, lib, {
    tierOf: new Map([["S1", "S"], ["S2", "B"], ["S3", "B"], ["Solo", "D"]]),
    timelineRows: rows,
    deltas: [d("S1", 8, 9.1), d("Solo", 7.2, 6.0), d("S2", 8.1, 8.2)],
  });

  it("counts the year and its volume", () => {
    expect(w.books.map((b) => b.book.title)).toEqual(["S1", "S2", "S3", "Facts", "Solo"]);
    expect([w.fiction, w.nonfiction]).toEqual([4, 1]);
    expect(w.words).toBe(860_000);
    expect(w.hours).toBeCloseTo(860_000 / 250 / 60);
    expect(w.longest?.book.title).toBe("S1");
    expect(w.shortest?.book.title).toBe("Solo");
    expect(w.doorstoppers.map((b) => b.book.title)).toEqual(["S1", "S2"]);
  });
  it("orders by finish day and finds the binge", () => {
    expect(w.ordered.map((b) => b.book.title)).toEqual(["S1", "S2", "S3", "Solo", "Facts"]);
    expect(w.first?.book.title).toBe("S1");
    expect(w.binge?.series).toBe("Saga");
    expect(w.binge?.books).toHaveLength(3);
    expect(w.seriesStarted).toEqual(["Saga"]);
  });
  it("reads the months and the exact days", () => {
    expect(w.months.slice(0, 4)).toEqual([2, 1, 0, 2]);
    expect(w.busiestMonth).toBe(1);
    expect(w.monthStreak).toBe(2);
    expect(w.fastest?.b.book.title).toBe("Solo");
    expect(w.slowest?.b.book.title).toBe("S3");
    expect(w.mostAtOnce).toBe(2);           // S1 and S2 overlap Jan 8–10
    expect(w.daysWithBook).toBe(12 + 15 + 3);
    expect(w.longestBreak).toBe(56);        // Feb 4 – Mar 31 (Jan 13–19 is only 7)
  });
  it("picks champions, tiers and top marks", () => {
    expect(w.champions.map((c) => [c.category, c.b.book.title])).toEqual([["Story", "S1"], ["Character", "S2"]]);
    expect(w.tiers).toEqual([{ key: "S", count: 1 }, { key: "B", count: 2 }, { key: "D", count: 1 }]);
    expect(w.topMarks).toBe(2);
    expect(w.mostTopMarks?.b.book.title).toBe("S1");
  });
  it("a quick-rated book earns one top mark per category", () => {
    const quick = fic(book("Quick", 9, { components: { Story: { Plot: 9.5, Ending: 9.5 }, Theme: { Insights: 8, "Thought-Provokingness": 8 } } }));
    expect(buildWrapped(2026, [quick], { tierOf: new Map(), timelineRows: [], deltas: [] }).topMarks).toBe(1);
  });
  it("splits co-authors and spots new ones", () => {
    expect(splitAuthors("Robert Jordan & Brandon Sanderson")).toEqual(["Robert Jordan", "Brandon Sanderson"]);
    expect(w.authors[0]).toEqual({ key: "Old Hand", count: 3 });
    expect(w.newAuthors).toBe(3);           // Jo, Bo, and the nonfiction "A"
    expect(w.newGenres).toEqual(["Epic Fantasy", "History", "Mystery"]);
    expect(w.firstYear).toBe(false);
  });
  it("compares with last year from the server's own averages", () => {
    expect(w.prev).toEqual({ year: 2025, books: 1, words: 50_000, avgWa: 7 });
    expect(w.shifts.map((s) => s.category)).toEqual(["Story", "Character"]);
  });
  it("scores the predictions", () => {
    expect(w.predicted).toBe(3);
    expect(w.beat).toBe(2);
    expect(w.close).toBe(1);
    expect(w.surprise?.title).toBe("S1");
    expect(w.letdown?.title).toBe("Solo");
    expect(w.closest?.title).toBe("S2");
  });
  it("names the reader", () => {
    expect(w.badges.length).toBeGreaterThan(0);
    expect(w.badges.map((b) => b.id)).toContain("series");
  });
});

describe("annual highlights", () => {
  it("keeps category winners on their own shelf and omits unscored categories", () => {
    const w = buildWrapped(2026, [
      fic(book("Novel", 9, { category_avgs: { Aesthetics: 9 } })),
      { kind: "nonfiction", book: book("Essay", 8, { category_avgs: { Aesthetics: 7, Impact: 0, Reasoning: 8 } }) },
      { kind: "nonfiction", book: book("History", 7, { category_avgs: { Reasoning: 9 } }) },
    ]);
    expect(w.nonfictionChampions.map(c => [c.category, c.b.book.title])).toEqual([
      ["Reasoning", "History"], ["Aesthetics", "Essay"],
    ]);
    expect(w.champions[0].b.book.title).toBe("Novel");
  });
  it("preserves partial pages without word counts, including earlier reads", () => {
    const w = buildWrapped(2025, [
      fic(book("A", 8, { words: null, pages: 210, earlier_reads: [{year_read: 2025, read_month: 2}] })),
      fic(book("B", 7, { year_read: 2025, words: null })),
    ]);
    expect(w).toMatchObject({ pages: 210, pagesCounted: 1, words: null, longest: null });
  });
});
