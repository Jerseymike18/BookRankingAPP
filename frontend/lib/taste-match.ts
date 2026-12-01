/**
 * TASTE MATCH — how your fiction ratings line up with another reader's, on the
 * books you've both read, and which of their favourites you haven't read (with
 * your predicted score where it's on your To-Read list). Pure: it compares the
 * WAs each reader's own pages already serve; nothing is predicted here.
 *
 * Each WA is on its own reader's weights, so this compares how two people rank
 * books, not a shared scale — the correlation is the headline for that reason,
 * the average gap the secondary note.
 */

import { normTitle } from "./series-watch";

export type RatedBook = { title: string; author: string; wa: number };
export type PredictedBook = { title: string; author: string; wa: number | null };

export type SharedBook = { title: string; author: string; mine: number; theirs: number; diff: number };

export type TasteMatch = {
  shared: SharedBook[];
  /** Pearson correlation of the two WAs; null under MIN_SHARED books or no spread. */
  r: number | null;
  /** Mean of (mine − theirs). */
  meanDiff: number | null;
  verdict: string;
  /** Biggest disagreements first. */
  disagreements: SharedBook[];
  /** Their best books you haven't read, best first; `predicted` = your To-Read score. */
  theirFavourites: { title: string; author: string; theirs: number; predicted: number | null }[];
};

export const MIN_SHARED = 3;

/** A loose identity for a book across two libraries: title + author surname. */
export function bookKey(title: string, author: string): string {
  const surname = normTitle(author).split(" ").filter(Boolean).pop() ?? "";
  return `${normTitle(title)}|${surname}`;
}

export function pearson(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 2) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

export function verdictFor(r: number | null, n: number): string {
  if (n === 0) return "No books in common yet";
  if (r == null) return n < MIN_SHARED ? "Too few books in common to compare" : "Not enough spread to compare";
  if (r >= 0.6) return "Very similar taste";
  if (r >= 0.3) return "Similar taste";
  if (r >= 0) return "Somewhat different taste";
  return "Opposite taste";
}

export function tasteMatch(
  mine: RatedBook[],
  theirs: RatedBook[],
  myToRead: PredictedBook[],
  favourites = 8,
): TasteMatch {
  const myByKey = new Map(mine.map((b) => [bookKey(b.title, b.author), b]));
  const toReadByKey = new Map(myToRead.map((b) => [bookKey(b.title, b.author), b]));
  const shared: SharedBook[] = [];
  const unread: TasteMatch["theirFavourites"] = [];
  for (const t of theirs) {
    const k = bookKey(t.title, t.author);
    const m = myByKey.get(k);
    if (m) {
      shared.push({ title: m.title, author: m.author, mine: m.wa, theirs: t.wa, diff: m.wa - t.wa });
    } else {
      unread.push({ title: t.title, author: t.author, theirs: t.wa, predicted: toReadByKey.get(k)?.wa ?? null });
    }
  }
  const r = shared.length >= MIN_SHARED ? pearson(shared.map((s) => s.mine), shared.map((s) => s.theirs)) : null;
  const meanDiff = shared.length ? shared.reduce((a, s) => a + s.diff, 0) / shared.length : null;
  return {
    shared,
    r,
    meanDiff,
    verdict: verdictFor(r, shared.length),
    disagreements: [...shared].sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 3),
    theirFavourites: unread.sort((a, b) => b.theirs - a.theirs).slice(0, favourites),
  };
}
