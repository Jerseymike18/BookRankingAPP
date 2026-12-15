/**
 * SERIES VIEW of the To-Read list — the same predicted books, grouped by
 * series so a whole series can be filtered and sorted like a book.
 *
 * Presentation only. Every figure is a plain summary of the books' own served
 * numbers (mean / best of their predicted WA, sum of their words); none of it
 * is the series-quality score, which only exists for series you've read.
 */

export type SeriesBook = {
  title: string;
  author: string;
  genre: string;
  series: string;
  series_number?: number | null;
  words: number | null;
  pages?: number | null;
  wa: number | null;
  keywords?: string;
};

export type SeriesGroup<I> = {
  name: string;
  author: string;
  genre: string;
  /** The series' books on the list, in reading order. */
  items: I[];
  count: number;
  /** Total words of the books with a known length (null when none is known). */
  words: number | null;
  /** Total pages of the books with a page count (null when none has one). */
  pages: number | null;
  avgWa: number | null;
  bestWa: number | null;
  /** Mean mood score of the books (null when no mood is set). */
  mood: number | null;
};

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function mostCommon(xs: string[]): string {
  const n = new Map<string, number>();
  for (const x of xs) if (x) n.set(x, (n.get(x) ?? 0) + 1);
  let best = "";
  let bestN = 0;
  for (const [x, c] of n) if (c > bestN) { best = x; bestN = c; }
  return best;
}

/** Reading order within one series; unnumbered entries go last. */
export function bySeriesNumber(a: { series_number?: number | null }, b: { series_number?: number | null }): number {
  return (a.series_number ?? Infinity) - (b.series_number ?? Infinity);
}

/** Group to-read rows into series; standalones are left out. */
export function groupSeries<R extends SeriesBook, I extends { rec: R; moodScore: number | null }>(items: I[]): SeriesGroup<I>[] {
  const by = new Map<string, I[]>();
  for (const it of items) {
    const s = it.rec.series.trim();
    if (!s) continue;
    const arr = by.get(s);
    if (arr) arr.push(it);
    else by.set(s, [it]);
  }
  return [...by.entries()].map(([name, its]) => {
    const sorted = [...its].sort((a, b) => bySeriesNumber(a.rec, b.rec));
    const was = sorted.map((i) => i.rec.wa).filter((w): w is number => w != null);
    const lens = sorted.map((i) => i.rec.words).filter((w): w is number => w != null && w > 0);
    const pgs = sorted.map((i) => i.rec.pages ?? 0).filter((p) => p > 0);
    const moods = sorted.map((i) => i.moodScore).filter((m): m is number => m != null);
    return {
      name,
      author: mostCommon(sorted.map((i) => i.rec.author)),
      genre: mostCommon(sorted.map((i) => i.rec.genre)),
      items: sorted,
      count: sorted.length,
      words: lens.length ? lens.reduce((a, b) => a + b, 0) : null,
      pages: pgs.length ? pgs.reduce((a, b) => a + b, 0) : null,
      avgWa: mean(was),
      bestWa: was.length ? Math.max(...was) : null,
      mood: mean(moods),
    };
  });
}

/* ── Series-level filter bands ─────────────────────────────────────────── */

export const SERIES_COUNT_BANDS = ["Any", "1 book", "2–3 books", "4+ books"] as const;

export function inCountBand(n: number, band: string): boolean {
  if (band === "1 book") return n === 1;
  if (band === "2–3 books") return n >= 2 && n <= 3;
  if (band === "4+ books") return n >= 4;
  return true;
}

/** Whole-series length bands (fiction runs longer than nonfiction). */
export const SERIES_LENGTH_BANDS = {
  fiction: [
    { id: "Any", label: "Any length", lo: 0, hi: Infinity },
    { id: "short", label: "Under 500K", lo: 0, hi: 500_000 },
    { id: "medium", label: "500K–1.5M", lo: 500_000, hi: 1_500_000 },
    { id: "long", label: "Over 1.5M", lo: 1_500_000, hi: Infinity },
  ],
  nonfiction: [
    { id: "Any", label: "Any length", lo: 0, hi: Infinity },
    { id: "short", label: "Under 300K", lo: 0, hi: 300_000 },
    { id: "medium", label: "300K–600K", lo: 300_000, hi: 600_000 },
    { id: "long", label: "Over 600K", lo: 600_000, hi: Infinity },
  ],
} as const;

export function inLengthBand(words: number | null, band: { id: string; lo: number; hi: number }): boolean {
  if (band.id === "Any") return true;
  return words != null && words >= band.lo && words < band.hi;
}

/** The To-Read search box: a book matches when its title, series, author or
 *  keyword tags contain the query (case-insensitive). An empty query matches all. */
export function matchesQuery(rec: { title: string; series?: string | null; author: string; keywords?: string | null }, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [rec.title, rec.series ?? "", rec.author, rec.keywords ?? ""].some((s) => s.toLowerCase().includes(q));
}

export type SeriesFilters = {
  /** The search box — see `matchesQuery`; a series matches when any of its books does. */
  text: string;
  genre: string;
  count: string;
  length: { id: string; lo: number; hi: number };
};

/** Apply the To-Read filters at series level. */
export function filterSeries<I extends { rec: SeriesBook }>(groups: SeriesGroup<I>[], f: SeriesFilters): SeriesGroup<I>[] {
  return groups.filter((g) =>
    (!f.text.trim() || g.name.toLowerCase().includes(f.text.trim().toLowerCase()) || g.items.some((i) => matchesQuery(i.rec, f.text))) &&
    (f.genre === "All genres" || g.genre === f.genre) &&
    inCountBand(g.count, f.count) &&
    inLengthBand(g.words, f.length),
  );
}

export type SeriesSortField = "mood" | "avg" | "best" | "books" | "words";

export function seriesSortValue<I>(g: SeriesGroup<I>, f: SeriesSortField): number | null {
  if (f === "mood") return g.mood;
  if (f === "avg") return g.avgWa;
  if (f === "best") return g.bestWa;
  if (f === "books") return g.count;
  return g.words;
}

/** Sort with missing values last in either direction; ties by name. */
export function sortSeries<I>(groups: SeriesGroup<I>[], f: SeriesSortField, dir: "asc" | "desc"): SeriesGroup<I>[] {
  const m = dir === "desc" ? -1 : 1;
  return [...groups].sort((a, b) => {
    const va = seriesSortValue(a, f);
    const vb = seriesSortValue(b, f);
    if (va == null && vb == null) return a.name.localeCompare(b.name);
    if (va == null) return 1;
    if (vb == null) return -1;
    return m * (va - vb) || a.name.localeCompare(b.name);
  });
}
