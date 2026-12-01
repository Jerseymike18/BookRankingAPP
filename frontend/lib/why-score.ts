/**
 * "Why this score" — turns the read-queue's `why` block (score_explain.py) into
 * what the book's panel shows. Pure: every number is copied from the server; the
 * only arithmetic is the gap the parts already add up to, and ordering.
 */

export type WhyBlock = {
  genre_n: number;
  genre_avg_wa: number | null;
  author_n: number;
  author_avg_wa: number | null;
  /** Each category's pull on WA vs the genre average (null: no genre average). */
  parts: Record<string, number> | null;
  /** A WA-level adjustment the served score carries beyond its components. */
  adjust: number | null;
};

export type WhyView = {
  /** "Your Epic Fantasy books average 8.10 (60 read)." or the no-baseline line. */
  baseline: string;
  /** Signed gap vs the genre average, e.g. "+0.21" (null when there's no average). */
  gap: string | null;
  author: string;
  /** Biggest pull first; tiny ones (< 0.005) dropped. */
  pulls: { category: string; value: number; label: string }[];
  /** Largest |pull|, to scale the bars. */
  maxPull: number;
  adjust: string | null;
};

export function signed(v: number): string {
  const r = Math.round(v * 100) / 100;
  return `${r >= 0 ? "+" : "−"}${Math.abs(r).toFixed(2)}`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function whyView(why: WhyBlock | undefined | null, genre: string, wa: number): WhyView | null {
  if (!why) return null;
  const hasBase = why.genre_avg_wa != null && why.parts != null;
  const baseline = hasBase
    ? `Your ${genre} books average ${why.genre_avg_wa!.toFixed(2)} (${why.genre_n} read).`
    : `You haven't rated a ${genre} book yet, so there's no genre average to compare with.`;
  const author = why.author_n > 0 && why.author_avg_wa != null
    ? `You've read ${plural(why.author_n, "book", "books")} by this author, averaging ${why.author_avg_wa.toFixed(2)}.`
    : "You haven't read this author yet.";
  const pulls = Object.entries(why.parts ?? {})
    .filter(([, v]) => Math.abs(v) >= 0.005)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .map(([category, value]) => ({ category, value, label: signed(value) }));
  return {
    baseline,
    gap: hasBase ? signed(wa - why.genre_avg_wa!) : null,
    author,
    pulls,
    maxPull: pulls.reduce((m, p) => Math.max(m, Math.abs(p.value)), 0),
    adjust: why.adjust != null ? signed(why.adjust) : null,
  };
}
