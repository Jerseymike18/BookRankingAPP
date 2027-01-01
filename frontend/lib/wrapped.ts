/* Reading Wrapped — the pure part (unit-tested in tests/wrapped.test.ts).
 *
 * A year's reading told as a run of cards. Presentation only, like Taste Lab
 * (lib/analytics.ts): everything here counts, sums, sorts, picks or summarises
 * values the server already computed (each book's WA and category averages, the
 * fiction tiers, the timeline's yearly averages, the delta log's predicted and
 * actual WA, the exact reading days). Nothing is re-scored, no tier is banded
 * here, and no prediction is made.
 *
 * WHEN IT OPENS: a finished year is always open; the current year opens on its
 * last day, December 31 (the reader's own clock). */

import { isQuickRated } from "./quick-rating";
import { pearson } from "@/lib/analytics";
import { readIn, readYears } from "@/lib/reads";
import type { DeltaLogEntry, TimelineRow } from "./types";
import { COMPONENT_CATEGORIES_BY_KIND } from "./component-schema";
import { annualReading, type YearBook } from "./year-review";

/* ── When a year's Wrapped opens ─────────────────────────────────────────── */

/** True when `year`'s Wrapped is open on `today`: any past year, and the
 *  current year from December 31 on. */
export function wrappedOpen(year: number, today: Date = new Date()): boolean {
  const y = today.getFullYear();
  if (year < y) return true;
  return year === y && today.getMonth() === 11 && today.getDate() === 31;
}

/** Whole days from `today` until the current year's Wrapped opens (0 on Dec 31). */
export function daysUntilWrapped(today: Date = new Date()): number {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const open = new Date(today.getFullYear(), 11, 31);
  return Math.max(0, Math.round((open.getTime() - start.getTime()) / 86_400_000));
}

/** The years with a book read whose Wrapped is open, newest first. */
export function wrappedYears(library: YearBook[], today: Date = new Date()): number[] {
  return [...new Set(library.flatMap((b) => readYears(b.book)))]
    .filter((y) => wrappedOpen(y, today))
    .sort((a, b) => b - a);
}

/** Whether to point the reader at a fresh Wrapped: Dec 31 through Jan 31, for
 *  the year just ending (or just ended). Returns that year, or null. */
export function wrappedSeason(today: Date = new Date()): number | null {
  const m = today.getMonth();
  if (m === 11 && today.getDate() === 31) return today.getFullYear();
  if (m === 0) return today.getFullYear() - 1;
  return null;
}

/* ── The facts ─────────────────────────────────────────────────────────────── */

/** Reading speed behind the "hours" estimate (a common adult average). */
export const WORDS_PER_MINUTE = 250;
/** The Lord of the Rings, all three volumes, for the "that's N of them" line. */
export const LOTR_WORDS = 481_000;
/** A doorstopper, in words. */
export const DOORSTOPPER_WORDS = 300_000;
/** A "top mark": a single component scored this high or higher. A quick-
 *  rated book (one score per category) gets one mark per category, not per component. */
export const TOP_MARK = 9.5;
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export interface Timed { b: YearBook; days: number; start: string; end: string; wordsPerDay: number | null }
export interface Count<T = string> { key: T; count: number }
export interface Run { series: string; books: YearBook[] }
export interface Champion { category: string; b: YearBook; score: number }
export interface Shift { category: string; now: number; then: number; delta: number }
export interface Badge { id: string; title: string; line: string }

export interface Wrapped {
  year: number;
  books: YearBook[];                 // best WA first
  ordered: YearBook[];               // in reading order (first finished first)
  fiction: number;
  nonfiction: number;
  rereads: number;
  firstYear: boolean;                // no book read in any earlier year

  // Volume
  words: number | null;
  pages: number | null;
  pagesCounted: number;
  hours: number | null;              // words / WORDS_PER_MINUTE / 60
  wordsPerDay: number | null;        // words over the whole calendar year
  lotr: number | null;               // words / LOTR_WORDS

  // Length
  longest: YearBook | null;
  shortest: YearBook | null;
  doorstoppers: YearBook[];          // ≥ DOORSTOPPER_WORDS
  lengthLove: number | null;         // Pearson(words, WA), fiction, n ≥ 8

  // Score
  top: YearBook[];                   // up to 5
  bookOfYear: YearBook | null;
  lowest: YearBook | null;
  tiers: Count[];                    // fiction, in tier order, non-zero only
  nonfictionChampions: Champion[];
  champions: Champion[];             // best book per fiction category
  topMarks: number;                  // component scores ≥ TOP_MARK
  mostTopMarks: { b: YearBook; count: number } | null;

  // Time
  months: number[];                  // books per month, Jan..Dec (by month read)
  monthWords: number[];              // words per month
  busiestMonth: number | null;       // 1–12
  quietestMonth: number | null;      // 1–12, among months with a book
  monthStreak: number;               // longest run of consecutive months with a book
  timed: Timed[];                    // books with exact days finished this year
  avgDays: number | null;
  fastest: Timed | null;             // fewest days
  slowest: Timed | null;             // most days
  quickestPace: Timed | null;        // most words a day
  daysWithBook: number | null;       // calendar days with a book open (dated books)
  longestStreak: number | null;      // longest run of days with a book open
  longestBreak: number | null;       // longest run of days between books
  mostAtOnce: number | null;         // most books open on one day
  weekday: Count | null;             // the day of the week most books were finished
  bestDay: { date: string; books: YearBook[] } | null; // most books finished on one day (≥ 2)
  first: YearBook | null;
  last: YearBook | null;

  // Who and what
  genres: Count[];                   // most-read first
  newGenres: string[];               // never read before this year
  topGenreShare: number | null;      // 0–1
  authors: Count[];                  // most-read first (co-authors each counted)
  authorWords: Count[];              // most words first
  newAuthors: number;                // authors never read before this year
  authorOfYear: { author: string; books: number; avg: number } | null; // ≥ 2 books, best mean WA
  seriesBooks: number;
  standalones: number;
  seriesTouched: string[];
  seriesStarted: string[];           // book 1 (or 0) read this year
  binge: Run | null;                 // longest unbroken run of one series (≥ 3)

  // Against last year (null when there is no last year)
  prev: { year: number; books: number; words: number | null; avgWa: number | null } | null;
  avgWa: number | null;              // the timeline's own fiction average
  shifts: Shift[];                   // category averages vs last year, biggest move first

  // Predictions
  predicted: number;
  beat: number;
  close: number;                     // within ±0.5
  mae: number | null;
  surprise: DeltaLogEntry | null;
  letdown: DeltaLogEntry | null;
  closest: DeltaLogEntry | null;

  badges: Badge[];                   // the reader's year in a label, best fit first
}

const TIER_ORDER = ["S+", "S", "A", "B", "C", "D", "F"];
const FICTION_CATEGORIES = ["Story", "Character", "Aesthetics", "Theme", "Worldbuilding"];

/** "Robert Jordan & Brandon Sanderson" → both names. */
export function splitAuthors(author: string): string[] {
  return author.split(/\s*(?:&| and )\s*/).map((a) => a.trim()).filter(Boolean);
}

const dayNum = (s: string) => Math.round(new Date(`${s}T00:00:00Z`).getTime() / 86_400_000);

/** The month a book was read in `year` (its latest read of that year), or null. */
function monthIn(b: YearBook, year: number): number | null {
  if (b.book.year_read === year) {
    if (b.book.finished_on?.startsWith(String(year))) return Number(b.book.finished_on.slice(5, 7));
    return b.book.read_month ?? null;
  }
  const r = (b.book.earlier_reads ?? []).filter((e) => e.year_read === year).pop();
  return r?.read_month ?? null;
}

/** A sortable key for reading order: the exact finish day, else mid-month, else year end. */
function orderKey(b: YearBook, year: number): string {
  const f = b.book.year_read === year ? b.book.finished_on : null;
  if (f?.startsWith(String(year))) return f;
  const m = monthIn(b, year);
  return m ? `${year}-${String(m).padStart(2, "0")}-15` : `${year}-12-31~`;
}

function tally(keys: string[]): Count[] {
  const m = new Map<string, number>();
  for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
  return [...m.entries()].map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

const maxBy = <T,>(xs: T[], f: (x: T) => number): T | null =>
  xs.length ? xs.reduce((m, x) => (f(x) > f(m) ? x : m)) : null;
const minBy = <T,>(xs: T[], f: (x: T) => number): T | null =>
  xs.length ? xs.reduce((m, x) => (f(x) < f(m) ? x : m)) : null;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function buildWrapped(
  year: number,
  library: YearBook[],
  opts: {
    /** Fiction tier per title for this year (the server's own). */
    tierOf?: Map<string, string>;
    /** The fiction timeline's yearly rows (server averages). */
    timelineRows?: TimelineRow[];
    deltas?: DeltaLogEntry[];
  } = {},
): Wrapped {
  const { tierOf = new Map(), timelineRows = [], deltas = [] } = opts;
  const { books, words, pages, pagesCounted, longest } = annualReading(year, library);
  const fiction = books.filter((b) => b.kind === "fiction");
  const ordered = [...books].sort((a, b) => orderKey(a, year).localeCompare(orderKey(b, year)));
  const before = library.filter((b) => readYears(b.book).some((y) => y < year));
  const W = (b: YearBook) => b.book.words ?? 0;

  // Volume + length
  const worded = books.filter((b) => W(b) > 0);
  const daysInYear = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000;
  const lenPairs = fiction.filter((b) => W(b) > 0);
  const lengthLove = lenPairs.length >= 8 ? pearson(lenPairs.map(W), lenPairs.map((b) => b.book.wa)) : null;

  // Score
  const tierCounts = tally(fiction.map((b) => tierOf.get(b.book.title)).filter((t): t is string => !!t));
  const tiers = TIER_ORDER.map((t) => tierCounts.find((c) => c.key === t)).filter((c): c is Count => !!c);
  function winners(shelf: YearBook[], categories: string[]): Champion[] {
    return categories.flatMap(category => {
      const scored = shelf.filter(b => (b.book.category_avgs?.[category] ?? 0) > 0);
      const b = maxBy(scored, entry => entry.book.category_avgs[category]);
      return b ? [{ category, b, score: b.book.category_avgs[category] }] : [];
    });
  }
  const champions = winners(fiction, FICTION_CATEGORIES);
  const nonfictionChampions = winners(books.filter(b => b.kind === "nonfiction"),
    Object.keys(COMPONENT_CATEGORIES_BY_KIND.nonfiction));
  const marksOf = (b: YearBook) => {
    const cats = Object.values(b.book.components ?? {}).map((c) => Object.values(c ?? {}));
    return (isQuickRated(cats) ? cats.map((vals) => vals[0]) : cats.flat())
      .filter((v) => v != null && v >= TOP_MARK).length;
  };
  const topMarks = fiction.reduce((s, b) => s + marksOf(b), 0);
  const markBook = maxBy(fiction, marksOf);

  // Months
  const months = Array<number>(12).fill(0);
  const monthWords = Array<number>(12).fill(0);
  for (const b of books) {
    const m = monthIn(b, year);
    if (m) { months[m - 1] += 1; monthWords[m - 1] += W(b); }
  }
  const active = months.map((n, i) => ({ n, m: i + 1 })).filter((x) => x.n > 0);
  let monthStreak = 0;
  for (let i = 0, run = 0; i < 12; i++) { run = months[i] ? run + 1 : 0; monthStreak = Math.max(monthStreak, run); }

  // Exact days (latest read only — that is the read the dates belong to)
  const timed: Timed[] = books
    .filter((b) => b.book.year_read === year && b.book.started_on && b.book.finished_on?.startsWith(String(year))
      && (b.book.reading_days ?? 0) >= 1)
    .map((b) => ({
      b, days: b.book.reading_days as number, start: b.book.started_on as string, end: b.book.finished_on as string,
      wordsPerDay: W(b) > 0 ? W(b) / (b.book.reading_days as number) : null,
    }));
  let daysWithBook: number | null = null, longestStreak: number | null = null;
  let longestBreak: number | null = null, mostAtOnce: number | null = null;
  if (timed.length) {
    const y0 = dayNum(`${year}-01-01`), y1 = dayNum(`${year}-12-31`);
    const open = new Map<number, number>();
    for (const t of timed) {
      for (let d = Math.max(dayNum(t.start), y0); d <= Math.min(dayNum(t.end), y1); d++) {
        open.set(d, (open.get(d) ?? 0) + 1);
      }
    }
    const days = [...open.keys()].sort((a, b) => a - b);
    daysWithBook = days.length;
    mostAtOnce = Math.max(...open.values());
    let run = 0, best = 0, gap = 0;
    for (let i = 0; i < days.length; i++) {
      run = i && days[i] === days[i - 1] + 1 ? run + 1 : 1;
      best = Math.max(best, run);
      if (i) gap = Math.max(gap, days[i] - days[i - 1] - 1);
    }
    longestStreak = best;
    longestBreak = gap;
  }
  const finishes = tally(timed.map((t) => t.end));
  const bestDayIso = finishes[0]?.count >= 2 ? finishes[0].key : null;
  const weekdays = tally(timed.map((t) => WEEKDAYS[new Date(`${t.end}T00:00:00Z`).getUTCDay()]));

  // Who and what
  const genres = tally(books.map((b) => b.book.genre).filter(Boolean));
  const seenGenres = new Set(before.map((b) => b.book.genre));
  const authorList = books.flatMap((b) => splitAuthors(b.book.author));
  const authors = tally(authorList);
  const aw = new Map<string, number>();
  for (const b of books) for (const a of splitAuthors(b.book.author)) aw.set(a, (aw.get(a) ?? 0) + W(b));
  const authorWords = [...aw.entries()].map(([key, count]) => ({ key, count }))
    .filter((c) => c.count > 0).sort((a, b) => b.count - a.count);
  const seenAuthors = new Set(before.flatMap((b) => splitAuthors(b.book.author)));
  const authorMeans = authors.filter((a) => a.count >= 2).map((a) => ({
    author: a.key, books: a.count,
    avg: mean(fiction.filter((b) => splitAuthors(b.book.author).includes(a.key)).map((b) => b.book.wa)) ?? 0,
  })).filter((a) => a.avg > 0);
  const inSeries = (b: YearBook) => !!b.book.series && b.book.series !== "Standalone";
  const seriesTouched = [...new Set(books.filter(inSeries).map((b) => b.book.series))];
  const seriesStarted = [...new Set(books.filter((b) => inSeries(b) && (b.book.series_number ?? 99) <= 1)
    .map((b) => b.book.series))];
  let binge: Run | null = null;
  for (let i = 0; i < ordered.length;) {
    const s = ordered[i].book.series;
    let j = i;
    while (j < ordered.length && inSeries(ordered[j]) && ordered[j].book.series === s) j++;
    if (j - i >= 3 && j - i > (binge?.books.length ?? 0)) binge = { series: s, books: ordered.slice(i, j) };
    i = Math.max(j, i + 1);
  }

  // Against last year
  const row = (y: number) => timelineRows.find((r) => r.year === y);
  const prevYear = year - 1;
  const prevBooks = library.filter((b) => readIn(b.book, prevYear));
  const prevWorded = prevBooks.filter((b) => W(b) > 0);
  const prev = prevBooks.length
    ? {
        year: prevYear, books: prevBooks.length,
        words: prevWorded.length ? prevWorded.reduce((s, b) => s + W(b), 0) : null,
        avgWa: row(prevYear)?.avg_wa ?? null,
      }
    : null;
  const shifts: Shift[] = [];
  if (row(year) && row(prevYear)) {
    for (const cat of FICTION_CATEGORIES) {
      const now = row(year)?.[cat.toLowerCase()], then = row(prevYear)?.[cat.toLowerCase()];
      if (typeof now === "number" && typeof then === "number" && now > 0 && then > 0) {
        shifts.push({ category: cat, now, then, delta: now - then });
      }
    }
    shifts.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  }

  // Predictions
  const done = deltas.filter((d) => d.read_year === year && d.pred_wa != null && d.act_wa != null);
  const gap = (d: DeltaLogEntry) => (d.act_wa as number) - (d.pred_wa as number);
  const surprise = maxBy(done, gap), letdown = minBy(done, gap);

  const w: Wrapped = {
    year, books, ordered,
    fiction: fiction.length,
    nonfiction: books.length - fiction.length,
    rereads: books.filter((b) => (b.book.earlier_reads?.length ?? 0) > 0).length,
    firstYear: before.length === 0,
    words, pages, pagesCounted,
    hours: words != null ? words / WORDS_PER_MINUTE / 60 : null,
    wordsPerDay: words != null ? words / daysInYear : null,
    lotr: words != null ? words / LOTR_WORDS : null,
    longest,
    shortest: minBy(worded, W),
    doorstoppers: worded.filter((b) => W(b) >= DOORSTOPPER_WORDS),
    lengthLove,
    top: books.slice(0, 5),
    bookOfYear: books[0] ?? null,
    lowest: books.length >= 3 ? books[books.length - 1] : null,
    tiers, champions, nonfictionChampions, topMarks,
    mostTopMarks: markBook && marksOf(markBook) > 0 ? { b: markBook, count: marksOf(markBook) } : null,
    months, monthWords,
    busiestMonth: maxBy(active, (x) => x.n)?.m ?? null,
    quietestMonth: active.length > 1 ? minBy(active, (x) => x.n)?.m ?? null : null,
    monthStreak,
    timed,
    avgDays: mean(timed.map((t) => t.days)),
    fastest: minBy(timed, (t) => t.days),
    slowest: maxBy(timed, (t) => t.days),
    quickestPace: maxBy(timed.filter((t) => t.wordsPerDay != null), (t) => t.wordsPerDay as number),
    daysWithBook, longestStreak, longestBreak, mostAtOnce,
    weekday: weekdays[0] ?? null,
    bestDay: bestDayIso
      ? { date: bestDayIso, books: timed.filter((t) => t.end === bestDayIso).map((t) => t.b) }
      : null,
    first: ordered[0] ?? null,
    last: ordered.length > 1 ? ordered[ordered.length - 1] : null,
    genres,
    newGenres: before.length ? genres.map((g) => g.key).filter((g) => !seenGenres.has(g)) : [],
    topGenreShare: genres.length ? genres[0].count / books.length : null,
    authors, authorWords,
    newAuthors: before.length ? authors.filter((a) => !seenAuthors.has(a.key)).length : authors.length,
    authorOfYear: maxBy(authorMeans, (a) => a.avg),
    seriesBooks: books.filter(inSeries).length,
    standalones: books.filter((b) => !inSeries(b)).length,
    seriesTouched, seriesStarted, binge,
    prev,
    avgWa: row(year)?.avg_wa ?? null,
    shifts,
    predicted: done.length,
    beat: done.filter((d) => gap(d) > 0).length,
    close: done.filter((d) => Math.abs(gap(d)) <= 0.5).length,
    mae: mean(done.map((d) => Math.abs(gap(d)))),
    surprise: surprise && gap(surprise) > 0 ? surprise : null,
    letdown: letdown && gap(letdown) < 0 ? letdown : null,
    closest: minBy(done, (d) => Math.abs(gap(d))),
    badges: [],
  };
  w.badges = readerBadges(w);
  return w;
}

/** The reader's year as a label or two — first match is the headline. Each
 *  rule reads a fact above; thresholds are presentation choices. */
export function readerBadges(w: Wrapped): Badge[] {
  const n = w.books.length;
  if (!n) return [];
  const out: { b: Badge; weight: number }[] = [];
  const add = (weight: number, id: string, title: string, line: string) => out.push({ b: { id, title, line }, weight });
  const avgWords = w.words != null ? w.words / Math.max(1, w.books.filter((b) => (b.book.words ?? 0) > 0).length) : 0;
  const seriesShare = w.seriesBooks / n;
  const top = w.authors[0];
  const classic = w.books.filter((b) => /classic|russian|literary fiction|drama|epic poetry/i.test(b.book.genre)).length / n;

  if (w.binge && w.binge.books.length >= 6) add(w.binge.books.length / 6 + 1, "binger", "The Binger",
    `${w.binge.books.length} ${w.binge.series} books back to back`);
  if (seriesShare >= 0.6) add(seriesShare * 2, "series", "The Series Devourer",
    `${Math.round(seriesShare * 100)}% of your books were part of a series`);
  if (avgWords >= 180_000 || w.doorstoppers.length >= 5) add(avgWords / 150_000 + w.doorstoppers.length / 20,
    "marathoner", "The Marathoner", `${w.doorstoppers.length} doorstoppers over ${(DOORSTOPPER_WORDS / 1000).toFixed(0)}k words`);
  if (top && top.count / n >= 0.15 && top.count >= 4) add((top.count / n) * 6, "loyalist", "The Loyalist",
    `${top.count} books by ${top.key}`);
  if (w.genres.length >= 8 || w.newGenres.length >= 3) add(w.genres.length / 8 + w.newGenres.length / 4,
    "explorer", "The Explorer", w.newGenres.length
      ? `${w.genres.length} genres, ${w.newGenres.length} of them new to you`
      : `${w.genres.length} different genres`);
  if (classic >= 0.2) add(classic * 4, "classicist", "The Classicist",
    `${Math.round(classic * 100)}% classics and literary fiction`);
  if (w.avgDays != null && w.avgDays <= 4 && w.timed.length >= 5) add(4 / w.avgDays, "speed", "The Speed Reader",
    `${w.avgDays.toFixed(1)} days a book`);
  if (w.mostAtOnce != null && w.mostAtOnce >= 3) add(w.mostAtOnce / 3, "juggler", "The Juggler",
    `${w.mostAtOnce} books open at once`);
  if (n >= 52) add(n / 52, "weekly", "Book-a-Week Club", `${n} books — more than one a week`);
  if (!out.length) add(1, "reader", "The Steady Reader", `${n} ${n === 1 ? "book" : "books"}, one page at a time`);
  return out.sort((a, b) => b.weight - a.weight).map((x) => x.b);
}

/** "4.1M" / "730k" words. */
export function fmtWords(w: number): string {
  return w >= 1_000_000 ? `${(w / 1_000_000).toFixed(1)}M` : `${Math.round(w / 1000)}k`;
}

/** "Mar 3" from an ISO day. */
export function shortDay(s: string): string {
  return new Date(`${s}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
