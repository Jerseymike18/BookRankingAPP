import type { ResearchResult } from "./types";
import { QUICK_BELOW_BOOKS } from "./quick-rating";

/** What to say beside a prediction made before the reader's own library calibrates it,
 *  or null once it does. Every figure is the server's (`own_level`, `total`). */
export function earlyGuess(r: Pick<ResearchResult, "own_level" | "total">, ratedHere: number): string | null {
  if (r.total >= QUICK_BELOW_BOOKS) return null;
  const grows = `It sharpens with every book you rate, and from ${QUICK_BELOW_BOOKS} books it runs on your ratings alone.`;
  const lv = r.own_level;
  if (!lv) {
    return ratedHere || r.total
      ? `Your ratings are still being read, so this doesn’t use them yet. ${grows}`
      : `It’s based on what reviewers say, not on your ratings yet. ${grows}`;
  }
  const by = Math.abs(lv.offset).toFixed(1);
  const books = `${lv.n_books} book${lv.n_books === 1 ? "" : "s"}`;
  const moved = by === "0.0" ? `The ${books} you rated didn’t move it.`
    : `The ${books} you rated moved it ${lv.offset > 0 ? "up" : "down"} by about ${by}.`;
  return `${moved} ${grows}`;
}
