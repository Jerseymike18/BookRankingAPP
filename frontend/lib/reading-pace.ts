import type { Book } from "./types";

/** "Read in 9 days" — only when both exact days are known. */
export function readingTimeLabel(days: number | null | undefined): string | null {
  if (days == null || !Number.isFinite(days) || days < 1) return null;
  return `Read in ${days} ${days === 1 ? "day" : "days"}`;
}

type Timed = Pick<Book, "title" | "author" | "words" | "finished_on" | "reading_days">;

export interface ReadingPace {
  /** Books with both exact days in the period. */
  books: number;
  avgDays: number;
  /** Words per reading day over the books that have a word count, or null. */
  wordsPerDay: number | null;
}

/** Reading pace over the books finished in `year` (every year when null) that
 *  have exact start and finish days. Null when there are none. Pace is counted
 *  by the year the finish day falls in. */
export function readingPace<T extends Timed>(books: T[], year: number | null): ReadingPace | null {
  const timed = books.filter(
    (b) => b.reading_days != null && b.reading_days >= 1 && !!b.finished_on &&
      (year == null || Number(b.finished_on.slice(0, 4)) === year),
  );
  if (!timed.length) return null;
  const days = (b: Timed) => b.reading_days as number;
  const total = timed.reduce((n, b) => n + days(b), 0);
  const worded = timed.filter((b) => (b.words ?? 0) > 0);
  const wordDays = worded.reduce((n, b) => n + days(b), 0);
  return {
    books: timed.length,
    avgDays: total / timed.length,
    wordsPerDay: wordDays > 0 ? worded.reduce((n, b) => n + (b.words as number), 0) / wordDays : null,
  };
}

/** The finish-date range a book's recorded read allows: its read month when one
 *  is recorded, else its read year; never past today. ISO bounds for <input type="date">. */
export function finishBounds(
  yearRead: number | null | undefined, readMonth: number | null | undefined, today = new Date(),
): { min?: string; max?: string } {
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const todayIso = iso(today);
  if (yearRead == null) return { max: todayIso };
  const min = readMonth ? new Date(yearRead, readMonth - 1, 1) : new Date(yearRead, 0, 1);
  const end = readMonth ? new Date(yearRead, readMonth, 0) : new Date(yearRead, 11, 31);
  const max = iso(end) < todayIso ? iso(end) : todayIso;
  return { min: iso(min), max };
}

/** "Mar 3 – Mar 11, 2026" style span (either end may be missing). */
export function dateSpanLabel(start: string | null | undefined, end: string | null | undefined): string | null {
  const fmt = (s: string, year: boolean) =>
    new Date(`${s}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) });
  if (start && end) return `${fmt(start, start.slice(0, 4) !== end.slice(0, 4))} – ${fmt(end, true)}`;
  if (start) return `Started ${fmt(start, true)}`;
  if (end) return `Finished ${fmt(end, true)}`;
  return null;
}

/** One line of pace for a year (or all time): "12 days a book · 4,100 words a
 *  day", over books with exact start and finish days only. Null when none. */
export function paceLine<T extends Timed>(books: T[], year: number | null): string | null {
  const p = readingPace(books, year);
  if (!p) return null;
  const fmt = (n: number) => (n >= 10 ? Math.round(n).toLocaleString() : String(Number(n.toFixed(1))));
  const perBook = `${fmt(p.avgDays)} ${fmt(p.avgDays) === "1" ? "day" : "days"} a book`;
  return p.wordsPerDay != null ? `${perBook} · ${fmt(p.wordsPerDay)} words a day` : perBook;
}
