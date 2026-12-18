/**
 * YEAR AT A GLANCE — the four numbers atop the Stats chart (books, words, an
 * average score and authors for the latest year read) and how each moved on
 * the calendar year before. Pure: counts and means of numbers the library
 * already shows, never a re-derived score.
 *
 * The book count is the chart's own (/api/stats per_year), so it isn't here.
 * A reread counts in every year it was read (lib/reads). The average is one
 * track's: fiction when the year has any scored fiction, else nonfiction, and
 * the previous year is averaged over the same track, so the two compare.
 */
import { readIn } from "@/lib/reads";
import type { Book } from "@/lib/types";

type GlanceBook = Pick<Book, "author" | "words" | "wa" | "year_read" | "earlier_reads">;

export type YearFigures = {
  words: number;
  /** Mean score of the year's books on the chosen track, or null when none is scored. */
  avg: number | null;
  /** Distinct authors (case and spacing ignored). */
  authors: number;
};

export type Delta = { text: string; dir: "up" | "down" | "same" };

const scored = (b: GlanceBook) => Number.isFinite(b.wa) && b.wa > 0;

/** The track whose average the strip shows for `year`. */
export function glanceTrack(fiction: GlanceBook[], year: number): "fiction" | "nonfiction" {
  return fiction.some((b) => readIn(b, year) && scored(b)) ? "fiction" : "nonfiction";
}

export function yearFigures(
  fiction: GlanceBook[],
  nonfiction: GlanceBook[],
  year: number,
  track: "fiction" | "nonfiction",
): YearFigures {
  const f = fiction.filter((b) => readIn(b, year));
  const nf = nonfiction.filter((b) => readIn(b, year));
  const all = [...f, ...nf];
  const was = (track === "fiction" ? f : nf).filter(scored).map((b) => b.wa);
  return {
    words: all.reduce((n, b) => n + (b.words ?? 0), 0),
    avg: was.length ? was.reduce((x, w) => x + w, 0) / was.length : null,
    authors: new Set(all.map((b) => b.author.trim().replace(/\s+/g, " ").toLowerCase()).filter(Boolean)).size,
  };
}

const MINUS = "−";
const same = (prevYear: number): Delta => ({ text: `Same as ${prevYear}`, dir: "same" });

/** "+8 on 2025" — a count's change. Null when the earlier year has nothing. */
export function countDelta(cur: number, prev: number, prevYear: number): Delta | null {
  if (prev <= 0) return null;
  const d = cur - prev;
  if (d === 0) return same(prevYear);
  return { text: `${d > 0 ? "+" : MINUS}${Math.abs(d).toLocaleString()} on ${prevYear}`, dir: d > 0 ? "up" : "down" };
}

/** "−12% on 2025" — a total's change as a whole percent. Null when either
 *  year has no total (a year of books with no word counts shows "—", not a
 *  −100% drop). */
export function percentDelta(cur: number, prev: number, prevYear: number): Delta | null {
  if (prev <= 0 || cur <= 0) return null;
  const pct = Math.round(((cur - prev) / prev) * 100);
  if (pct === 0) return same(prevYear);
  return { text: `${pct > 0 ? "+" : MINUS}${Math.abs(pct)}% on ${prevYear}`, dir: pct > 0 ? "up" : "down" };
}

/** "+0.22 on 2025" — an average score's change, to two places. */
export function scoreDelta(cur: number | null, prev: number | null, prevYear: number): Delta | null {
  if (cur == null || prev == null) return null;
  const d = Math.round((cur - prev) * 100) / 100;
  if (d === 0) return same(prevYear);
  return { text: `${d > 0 ? "+" : MINUS}${Math.abs(d).toFixed(2)} on ${prevYear}`, dir: d > 0 ? "up" : "down" };
}

/** The year chart's headline: how the latest year stands against the biggest.
 *  Rows are /api/stats per_year (any order); null when there are none. */
export function biggestYearLine(rows: { year: number; books: number }[]): string | null {
  if (rows.length === 0) return null;
  const books = (n: number) => `${n.toLocaleString()} book${n === 1 ? "" : "s"}`;
  const sorted = [...rows].sort((a, b) => a.year - b.year);
  const latest = sorted[sorted.length - 1];
  if (sorted.length === 1) return `${books(latest.books)} in ${latest.year}.`;
  const max = Math.max(...sorted.map((r) => r.books));
  const tops = sorted.filter((r) => r.books === max);
  if (latest.books === max) {
    return tops.length > 1
      ? `${latest.year} ties your biggest year: ${books(max)}.`
      : `${latest.year} is your biggest year yet: ${books(max)}.`;
  }
  return `Your biggest year is ${tops[tops.length - 1].year}, with ${books(max)}.`;
}

/** The year's best book on one track: the library's highest-ranked book read
 *  in `year` (the server's rank, never a re-scored one); null when none. */
export function bestOfYear<B extends Pick<Book, "rank" | "year_read" | "earlier_reads">>(books: B[], year: number): B | null {
  let best: B | null = null;
  for (const b of books) {
    if (!readIn(b, year) || !(b.rank > 0)) continue;
    if (best == null || b.rank < best.rank) best = b;
  }
  return best;
}
