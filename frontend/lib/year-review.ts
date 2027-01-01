/* Year in Review — the pure part (unit-tested).
 *
 * Presentation only: everything here groups, counts, sorts or picks from values
 * the server already computed (each book's WA, its tier, the timeline's monthly
 * averages, the delta log's predicted and actual WA). Nothing is re-scored, and
 * no WA is ever averaged here: the year's average WA is the timeline's own. */

import { readIn, readYears } from "@/lib/reads";
import type { Book, BookKind, DeltaLogEntry, TimelineMonthRow } from "./types";

export type YearBook = { kind: BookKind; book: Book };

export interface YearReview {
  year: number;
  books: YearBook[];          // best WA first
  fiction: number;
  nonfiction: number;
  words: number | null;       // null when no book has a word count
  pages: number | null;       // summed over books with a page count; null when none has one
  pagesCounted: number;       // how many of the year's books have a page count
  longest: YearBook | null;
  top: YearBook[];            // up to 5, best WA first
  genres: { genre: string; count: number }[];   // most-read first, up to 6
  busiestMonth: TimelineMonthRow | null;        // most books
  bestMonth: TimelineMonthRow | null;           // highest served avg WA (2+ books)
  months: (TimelineMonthRow | null)[];          // Jan..Dec
  predicted: number;                            // books with a frozen prediction
  beat: number;                                 // finished above it
  surprise: DeltaLogEntry | null;               // most above its prediction
  letdown: DeltaLogEntry | null;                // most below it
}

/** The years that have at least one book, newest first. */
export function reviewYears(books: YearBook[]): number[] {
  return [...new Set(books.flatMap((b) => readYears(b.book)))]
    .sort((a, b) => b - a);
}

/** Shared annual totals count each title once per year, including earlier reads. */
export function annualReading(year: number, library: YearBook[]) {
  const books = library
    .filter((b) => readIn(b.book, year))
    .sort((a, b) => (b.book.wa ?? 0) - (a.book.wa ?? 0));

  const withWords = books.filter((b) => (b.book.words ?? 0) > 0);
  const words = withWords.length ? withWords.reduce((s, b) => s + (b.book.words ?? 0), 0) : null;
  const withPages = books.filter((b) => (b.book.pages ?? 0) > 0);
  const pages = withPages.length ? withPages.reduce((s, b) => s + (b.book.pages ?? 0), 0) : null;
  const longest = withWords.length
    ? withWords.reduce((m, b) => ((b.book.words ?? 0) > (m.book.words ?? 0) ? b : m))
    : null;

  return { books, words, pages, pagesCounted: withPages.length, longest };
}

export function buildYearReview(
  year: number,
  library: YearBook[],
  months: TimelineMonthRow[],
  deltas: DeltaLogEntry[],
): YearReview {
  const { books, words, pages, pagesCounted, longest } = annualReading(year, library);

  const genreCount = new Map<string, number>();
  for (const { book } of books) if (book.genre) genreCount.set(book.genre, (genreCount.get(book.genre) ?? 0) + 1);
  const genres = [...genreCount.entries()]
    .map(([genre, count]) => ({ genre, count }))
    .sort((a, b) => b.count - a.count || a.genre.localeCompare(b.genre))
    .slice(0, 6);

  const yearMonths = months.filter((m) => m.year === year);
  const byMonth: (TimelineMonthRow | null)[] = Array.from({ length: 12 }, (_, i) =>
    yearMonths.find((m) => m.month === i + 1) ?? null);
  const busiestMonth = yearMonths.length
    ? yearMonths.reduce((m, r) => (r.books > m.books ? r : m))
    : null;
  const rated = yearMonths.filter((m) => m.avg_wa != null && m.books >= 2);
  const bestMonth = rated.length
    ? rated.reduce((m, r) => ((r.avg_wa ?? 0) > (m.avg_wa ?? 0) ? r : m))
    : null;

  const finished = deltas.filter((d) => d.read_year === year && d.pred_wa != null && d.act_wa != null);
  const gap = (d: DeltaLogEntry) => (d.act_wa as number) - (d.pred_wa as number);
  const surprise = finished.length ? finished.reduce((m, d) => (gap(d) > gap(m) ? d : m)) : null;
  const letdown = finished.length ? finished.reduce((m, d) => (gap(d) < gap(m) ? d : m)) : null;

  return {
    year,
    books,
    fiction: books.filter((b) => b.kind === "fiction").length,
    nonfiction: books.filter((b) => b.kind === "nonfiction").length,
    words,
    pages,
    pagesCounted,
    longest,
    top: books.slice(0, 5),
    genres,
    busiestMonth,
    bestMonth,
    months: byMonth,
    predicted: finished.length,
    beat: finished.filter((d) => gap(d) > 0).length,
    surprise: surprise && gap(surprise) > 0 ? surprise : null,
    letdown: letdown && gap(letdown) < 0 ? letdown : null,
  };
}

export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
