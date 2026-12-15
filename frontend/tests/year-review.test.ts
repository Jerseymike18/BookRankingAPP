import { describe, expect, it } from "vitest";
import { buildYearReview, reviewYears, type YearBook } from "../lib/year-review";
import type { Book, DeltaLogEntry, TimelineMonthRow } from "../lib/types";

const book = (title: string, wa: number, year: number, extra: Partial<Book> = {}): Book => ({
  rank: 0, title, author: "A", genre: "Epic Fantasy", series: "", series_number: null,
  words: 100_000, year: null, year_read: year, wa, components: {}, category_avgs: {}, ...extra,
});
const lib: YearBook[] = [
  { kind: "fiction", book: book("Low", 6.1, 2026, { genre: "Horror", words: 50_000, pages: 180 }) },
  { kind: "fiction", book: book("High", 9.2, 2026, { words: 400_000, pages: 1280 }) },
  { kind: "nonfiction", book: book("Mid", 7.5, 2026, { genre: "History", words: null }) },
  { kind: "fiction", book: book("Old", 8.0, 2025) },
];
const month = (m: number, books: number, avg_wa: number | null): TimelineMonthRow => ({
  year: 2026, month: m, books, total_words: null, avg_words: null, avg_wa, avg_total_average: null,
  genres: null, authors: null, top_book: null, top_wa: null,
});
const delta = (title: string, pred: number, act: number, year = 2026): DeltaLogEntry => ({
  id: 1, title, logged_at: "", read_year: year, read_month: 1, pred_wa: pred, act_wa: act, d_wa: act - pred,
});

describe("year review", () => {
  const r = buildYearReview(2026, lib, [month(1, 1, 9.0), month(3, 4, 7.1), month(5, 2, 8.4)],
    [delta("High", 8.0, 9.2), delta("Low", 7.4, 6.1), delta("Old", 7, 8, 2025)]);
  it("keeps only the year, best WA first", () => {
    expect(r.books.map((b) => b.book.title)).toEqual(["High", "Mid", "Low"]);
    expect(r.fiction).toBe(2);
    expect(r.nonfiction).toBe(1);
  });
  it("sums words, skipping unknown counts, and finds the longest", () => {
    expect(r.words).toBe(450_000);
    expect(r.longest?.book.title).toBe("High");
  });
  it("sums pages over the books that have a count", () => {
    expect(r.pages).toBe(1460);
    expect(r.pagesCounted).toBe(2);
    expect(buildYearReview(2025, lib, [], []).pages).toBeNull();
  });
  it("counts genres", () => {
    expect(r.genres[0]).toEqual({ genre: "Epic Fantasy", count: 1 });
    expect(r.genres).toHaveLength(3);
  });
  it("picks months from the timeline's own numbers", () => {
    expect(r.busiestMonth?.month).toBe(3);
    expect(r.bestMonth?.month).toBe(5);   // Jan has one book, so it doesn't count
    expect(r.months[2]?.books).toBe(4);
    expect(r.months[1]).toBeNull();
  });
  it("reads the year's predictions only", () => {
    expect(r.predicted).toBe(2);
    expect(r.beat).toBe(1);
    expect(r.surprise?.title).toBe("High");
    expect(r.letdown?.title).toBe("Low");
  });
  it("lists years newest first", () => {
    expect(reviewYears(lib)).toEqual([2026, 2025]);
  });
});
