import { describe, expect, it } from "vitest";
import { historyBooksByYear, historyHref, historyTimeline, historyYear, historyYearChoices, timelineHistoryView } from "@/lib/reading-history";
import type { TimelineMonthRow, TimelineResponse } from "@/lib/types";

const month = (year: number): TimelineMonthRow => ({
  year, month: 3, books: 5, total_words: 1000, avg_words: 200,
  avg_wa: 8, avg_total_average: 7, genres: 2, authors: 3,
  top_book: "Example", top_wa: 9,
});
const rows = [
  { year: 2024, books: 5, avg_wa: 8, avg_words: 200, story: 8.5 },
  { year: 2026, books: 8, avg_wa: 9, avg_words: 250, story: 9.5 },
];
const book = { title: "Example", author: "Test", wa: 9 };
const timeline: TimelineResponse = {
  rows, months: [month(2024), month(2026)],
  month_books: { "2024-3": [book], "2026-3": [book] },
  categories: ["Story"],
};

describe("Reading History year selection", () => {
  const years = [2024, 2026];
  it("defaults Timeline to all years and the single-year views to the newest year", () => {
    expect(historyYear(null, years, "timeline")).toBeNull();
    expect(historyYear(null, years, "review")).toBe(2026);
    expect(historyYear(null, years, "calendar")).toBe(2026);
  });
  it("prefers the most recent year with known calendar finishes when available", () => {
    expect(historyYear(null, years, "calendar", 2024)).toBe(2024);
    expect(historyYear("2026", years, "calendar", 2024)).toBe(2026);
  });
  it.each(["timeline", "calendar", "review"] as const)("preserves an explicit year in %s", view => {
    expect(historyYear("2024", years, view)).toBe(2024);
  });
  it.each(["all", "garbage", "2025", "2024.0", "0", " 2024"])("handles unsupported year %s", value => {
    expect(historyYear(value, years, "timeline")).toBeNull();
    expect(historyYear(value, years, "review")).toBe(2026);
  });
  it("supports empty libraries", () => {
    expect(historyYear("2024", [], "review")).toBeNull();
    expect(historyYear(null, [], "calendar")).toBeNull();
  });
});

describe("Reading History routes", () => {
  it("preserves year and type across views and keeps original preference paths", () => {
    expect(historyHref("timeline", 2024, "nonfiction")).toBe("/timeline?type=nonfiction&year=2024");
    expect(historyHref("calendar", 2024, "nonfiction")).toBe("/timeline?type=nonfiction&view=calendar&year=2024");
    expect(historyHref("review", 2024, "nonfiction")).toBe("/year-in-review?type=nonfiction&year=2024");
    expect(historyHref("timeline", null, "all")).toBe("/timeline?type=all&year=all");
  });
  it("handles the old Timeline route and invalid views", () => {
    expect(timelineHistoryView(null)).toBe("timeline");
    expect(timelineHistoryView("review")).toBe("timeline");
    expect(timelineHistoryView("calendar")).toBe("calendar");
  });
});

describe("Reading History filters served data without rescoring", () => {
  it("keeps all data intact in All years", () => {
    expect(historyTimeline(timeline, null)).toBe(timeline);
  });
  it("keeps only the year's rows and month shelves, including the exact served values", () => {
    const one = historyTimeline(timeline, 2024);
    expect(one.rows).toEqual([rows[0]]);
    expect(one.rows[0]).toBe(rows[0]);
    expect(one.months).toEqual([timeline.months[0]]);
    expect(one.month_books).toEqual({ "2024-3": [book] });
    expect(one.categories).toBe(timeline.categories);
    expect(timeline.rows).toHaveLength(2);
  });
  it("handles older snapshots without month book details", () => {
    expect(historyTimeline({ ...timeline, month_books: undefined }, 2024).month_books).toBeUndefined();
  });
  it("orders year choices chronologically using the supplied counts", () => {
    expect(historyYearChoices([...rows].reverse())).toEqual([
      { id: "2024", label: "2024", count: 5 },
      { id: "2026", label: "2026", count: 8 },
    ]);
  });
});

describe("Reading History cover strips", () => {
  it("includes an earlier read once per year and retains the latest served rating and shelf", () => {
    const strips = historyBooksByYear([
      { title: "Reread", author: "A", wa: 8, year_read: 2026, earlier_reads: [{ year_read: 2024, read_month: 1 }, { year_read: 2024, read_month: 2 }] },
      { title: "Higher", author: "B", wa: 9, year_read: 2024 },
    ], "fiction");
    expect(strips[2024].map((b) => b.title)).toEqual(["Higher", "Reread"]);
    expect(strips[2024][1]).toMatchObject({ wa: 8, kind: "fiction" });
    expect(strips[2026]).toHaveLength(1);
  });
});
