import { describe, expect, it } from "vitest";
import {
  accuracyOf, bestBet, latestYear, readingPanelTitles, seriesToContinue, topSeries, topThree,
} from "@/lib/home-glimpses";
import type { Book, CombinedStatsResponse, ReadingStatusResponse, Recommendation, SeriesEntry, TrackRecord } from "@/lib/types";

const book = (title: string, series: string, n: number | null, year: number, month: number, finished?: string) =>
  ({ title, author: "A", series, series_number: n, year_read: year, read_month: month, finished_on: finished ?? null }) as unknown as Book;
const rec = (title: string, wa: number, series = "Standalone", n: number | null = null, rank = 1) =>
  ({ title, author: "A", series, series_number: n, wa, predicted_rank: rank }) as unknown as Recommendation;
const slot = (title: string) => ({ title }) as unknown as ReadingStatusResponse["reading_next"];

describe("home glimpses", () => {
  it("skips what the Reading panel shows", () => {
    const status = { last_read: slot("Dune"), currently_reading: slot("Now"), reading_now: [slot("Also now")], reading_next: slot("Next") } as unknown as ReadingStatusResponse;
    expect([...readingPanelTitles(status, null)].sort()).toEqual(["Also now", "Next", "Now"]);
  });

  it("picks the best bet by predicted WA, ties to the better rank", () => {
    const skip = new Set(["Top"]);
    expect(bestBet([rec("Top", 9.5), rec("B", 8.9, undefined, null, 4), rec("C", 8.9, undefined, null, 2), rec("D", 7)], skip)?.title).toBe("C");
    expect(bestBet([], skip)).toBe(null);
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
    const rows = seriesToContinue(books, recs, new Set());
    expect(rows.map((r) => [r.series, r.next.title, r.read])).toEqual([
      ["Black Company", "The White Rose", 2],
      ["Dune", "Dune Messiah", 1],
    ]);
    // Up Next already shows The White Rose, so the series offers the one after.
    expect(seriesToContinue(books, recs, new Set(["The White Rose"]))[0].next.title).toBe("The Silver Spike");
  });

  it("reads the top three, latest year, top series and accuracy as their pages show them", () => {
    const rows = [3, 1, 2, 4].map((rank) => ({ rank, title: `#${rank}`, wa: 9 - rank })) as unknown as CombinedStatsResponse["combined_ranking"];
    expect(topThree(rows).map((r) => r.title)).toEqual(["#1", "#2", "#3"]);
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
