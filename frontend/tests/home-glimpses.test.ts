import { describe, expect, it } from "vitest";
import {
  accuracyOf, readingPicks, latestYear, seriesInHand, seriesToContinue, titlesToSkip, topSeries, topRanked,
} from "@/lib/home-glimpses";
import type { Book, CombinedStatsResponse, ReadingStatusResponse, Recommendation, SeriesEntry, TrackRecord } from "@/lib/types";

const book = (title: string, series: string, n: number | null, year: number, month: number, finished?: string) =>
  ({ title, author: "A", series, series_number: n, year_read: year, read_month: month, finished_on: finished ?? null }) as unknown as Book;
const rec = (title: string, wa: number, series = "Standalone", n: number | null = null, rank = 1) =>
  ({ title, author: "A", series, series_number: n, wa, predicted_rank: rank }) as unknown as Recommendation;
const slot = (title: string) => ({ title }) as unknown as ReadingStatusResponse["reading_next"];

describe("home glimpses", () => {
  it("skips books already read and what the Reading panel shows, however the title is spelled", () => {
    const status = { last_read: slot("Dune"), currently_reading: slot("Now"), reading_now: [slot("Also now")], reading_next: slot("Next") } as unknown as ReadingStatusResponse;
    const read = [book("The Hitchhiker’s Guide to the Galaxy", "Hitchhiker", 1, 2026, 10)];
    expect([...titlesToSkip(read, status, null)].sort()).toEqual(["also now", "hitchhikers guide to the galaxy", "next", "now"]);
  });

  it("picks the best bet by predicted WA, ties to the better rank", () => {
    const skip = titlesToSkip([], { reading_next: slot("Top") } as unknown as ReadingStatusResponse);
    expect(readingPicks([rec("Top", 9.5), rec("B", 8.9, undefined, null, 4), rec("C", 8.9, undefined, null, 2), rec("D", 7)], skip, new Set())[0]?.title).toBe("C");
    expect(readingPicks([], skip, new Set())).toEqual([]);
  });

  it("uses the supplied range and matches a real author from the ledger", () => {
    const [pick] = readingPicks([{...rec("Next", 8), wa_low: 7, wa_high: 9}], new Set(), new Set(), [book("Earlier", "Standalone", null, 2025, 1)]);
    expect(pick.reason).toContain("You also read Earlier");
    expect(pick.range).toEqual([7, 9]);
    expect(readingPicks([rec("New", 8)], new Set(), new Set())[0].range).toBeUndefined();
  });

  it("keeps earlier volumes, skips active series and favors different authors", () => {
    const rows = [
      rec("Later", 10, "Saga", 2), rec("First", 9, "Saga", 1),
      rec("In progress", 10, "Ongoing", 2), rec("Repeat", 8),
      { ...rec("Fresh", 7), author: "B" }, rec("Missing", NaN),
    ];
    expect(readingPicks(rows, new Set(), new Set(["Ongoing"])).map(p => p.title))
      .toEqual(["First", "Fresh", "Repeat"]);
  });

  it("deduplicates normalized titles and limits the shortlist to three", () => {
    const rows = [rec("The Moon", 9), rec("Moon!", 8), rec("Sun", 7), rec("Stars", 6), rec("Sky", 5)];
    expect(readingPicks(rows, new Set(), new Set()).map(p => p.title)).toEqual(["The Moon", "Sun", "Stars"]);
  });

  it("finds the next book of each started series, newest series first", () => {
    const books = [
      book("Black Company", "Black Company", 1, 2026, 11),
      book("Shadows Linger", "Black Company", 2, 2026, 12),
      book("Dune", "Dune", 1, 2026, 10, "2026-10-20"),
      book("Solo", "Standalone", null, 2026, 12),
    ];
    const recs = [
      rec("The Silver Spike", 7.5, "Black Company", 4),
      rec("The White Rose", 8, "Black Company", 3),
      rec("Dune Messiah", 7.8, "Dune", 2),
      rec("Dune", 9, "Dune", 1), // already read: never "next"
      rec("Unstarted #1", 9, "Other", 1),
      rec("Solo 2", 9, "Standalone", null),
    ];
    const rows = seriesToContinue(books, recs, titlesToSkip(books));
    expect(rows.map((r) => [r.series, r.next.title, r.read])).toEqual([
      ["Black Company", "The White Rose", 2],
      ["Dune", "Dune Messiah", 1],
    ]);
    // Up Next already shows The White Rose, so the series offers the one after.
    const skipRose = titlesToSkip(books, { reading_next: slot("The White Rose") } as unknown as ReadingStatusResponse);
    expect(seriesToContinue(books, recs, skipRose)[0].next.title).toBe("The Silver Spike");
  });

  it("leaves out a series the Reading panel already has in hand", () => {
    const books = [book("Dune", "Dune", 1, 2026, 10), book("Dune: Messiah", "Dune", 2, 2026, 12)];
    const recs = [rec("Children of Dune", 7.9, "Dune", 3), rec("God Emperor of Dune", 7.7, "Dune", 4), rec("Heretics of Dune", 7.6, "Dune", 5)];
    const status = {
      currently_reading: { title: "Children of Dune", series: "Dune" },
      reading_next: { title: "God Emperor of Dune", series: "Dune" },
    } as unknown as ReadingStatusResponse;
    // Without the rule it would skip #3 and #4 and offer #5 — the series is already in hand.
    expect(seriesToContinue(books, recs, titlesToSkip(books, status), seriesInHand(status))).toEqual([]);
    expect(seriesToContinue(books, recs, titlesToSkip(books))[0].next.title).toBe("Children of Dune");
  });

  it("never offers a book already read, even when the to-read row spells it differently", () => {
    const books = [book("The Hitchhiker’s Guide to the Galaxy", "Hitchhiker", 1, 2026, 10)];
    const recs = [
      rec("The Hitchhiker's Guide to the Galaxy", 7.2, "Hitchhiker", 1),
      rec("The Restaurant at the End of the Universe", 7, "Hitchhiker", 2),
    ];
    expect(seriesToContinue(books, recs, titlesToSkip(books))[0].next.title).toBe("The Restaurant at the End of the Universe");
    // A different title in an already-read slot is the same book under another name.
    expect(seriesToContinue(books, [rec("Hitchhiker (omnibus ed.)", 9, "Hitchhiker", 1)], new Set())).toEqual([]);
  });

  it("orders the top three by WA like Rankings, not by the payload's Total Average rank", () => {
    const rows = [
      { rank: 1, title: "Toll the Hounds", wa: 9.7, total_average: 9.66 },
      { rank: 2, title: "The Crippled God", wa: 9.51, total_average: 9.5 },
      { rank: 3, title: "The Neverending Story", wa: 9.14, total_average: 9.19 },
      { rank: 12, title: "A Memory of Light", wa: 9.2, total_average: 8.92 },
      { rank: 4, title: "Unscored", wa: null, total_average: 9.1 },
    ] as unknown as CombinedStatsResponse["combined_ranking"];
    expect(topRanked(rows, 3).map((r) => r.title)).toEqual(["Toll the Hounds", "The Crippled God", "A Memory of Light"]);
  });

  it("reads the top three, latest year, top series and accuracy as their pages show them", () => {
    const rows = [3, 1, 2, 4].map((rank) => ({ rank, title: `#${rank}`, wa: 9 - rank })) as unknown as CombinedStatsResponse["combined_ranking"];
    expect(topRanked(rows, 3).map((r) => r.title)).toEqual(["#1", "#2", "#3"]);
    const stats = { per_year: [{ year: 2025, books: 77 }, { year: 2026, books: 85 }] } as unknown as CombinedStatsResponse;
    expect(latestYear(stats)).toEqual({ year: 2026, books: 85, prevBooks: 77 });
    const series = [{ rank: 2, series: "WoT", adjusted_wa: 8.7, books: 15 }, { rank: 1, series: "Malazan", adjusted_wa: 9.58, books: 10 }] as unknown as SeriesEntry[];
    expect(topSeries(series)).toEqual({ series: "Malazan", score: 9.58, books: 10 });
    const tr = { available: true, headline: { wa_mae: 0.52, n_books: 153 }, interval_coverage: { served_conformal: { measured: 0.876 } } } as unknown as TrackRecord;
    expect(accuracyOf(tr)).toEqual({ mae: 0.52, books: 153, coverage: 0.876 });
    expect(accuracyOf(null)).toBe(null);
    expect(accuracyOf({ ...tr, available: false })).toBe(null);
  });
});
