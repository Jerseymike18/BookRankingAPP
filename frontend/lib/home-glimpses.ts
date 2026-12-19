/**
 * HOME GLIMPSES — the "Across your ledger" cards under the Reading panel on the
 * home screen: one real figure from each part of the site (Rankings, Stats,
 * To-Read, Series, Track Record), each opening its page. Pure selection over
 * payloads the pages already serve; no score is computed here, only picked.
 * Server-side, so the browser receives just these few rows.
 */
import type {
  Book,
  CombinedRankRow,
  CombinedStatsResponse,
  ReadingStatusResponse,
  Recommendation,
  SeriesEntry,
  TrackRecord,
} from "@/lib/types";
import { normTitle } from "@/lib/norm-title";

export type BestBet = { title: string; author: string; wa: number };
export type ContinueRow = {
  series: string;
  /** Books of the series already read. */
  read: number;
  next: { title: string; author: string; seriesNumber: number | null; wa: number };
};
export type TopSeries = { series: string; score: number; books: number };
export type Accuracy = { mae: number; books: number; coverage: number | null };
export type YearCount = { year: number; books: number; prevBooks: number };

export type Glimpses = {
  top: CombinedRankRow[];
  year: YearCount | null;
  bet: BestBet | null;
  topSeries: TopSeries | null;
  accuracy: Accuracy | null;
  continueRows: ContinueRow[];
};

const inSeries = (s: string | null | undefined): s is string => !!s && s !== "Standalone";

/** Titles (normalised, lib/norm-title) a To-Read glimpse must never offer:
 *  books already read — a to-read row can outlive its book being read when the
 *  two titles differ only in an apostrophe — and those the Reading panel
 *  already shows (being read now, up next). */
export function titlesToSkip(read: Book[], ...statuses: (ReadingStatusResponse | null)[]): Set<string> {
  const out = new Set(read.map((b) => normTitle(b.title)));
  for (const s of statuses) {
    if (!s) continue;
    for (const slot of [s.currently_reading, s.reading_next, ...(s.reading_now ?? [])]) {
      if (slot?.title) out.add(normTitle(slot.title));
    }
  }
  return out;
}

/** Series the Reading panel already has in hand (a book of it being read now
 *  or up next). "Continue a series" leaves those out: they're being continued. */
export function seriesInHand(...statuses: (ReadingStatusResponse | null)[]): Set<string> {
  const out = new Set<string>();
  for (const s of statuses) {
    if (!s) continue;
    for (const slot of [s.currently_reading, s.reading_next, ...(s.reading_now ?? [])]) {
      if (slot && inSeries(slot.series)) out.add(slot.series);
    }
  }
  return out;
}

/** The overall top three by WA, as Rankings orders them. */
export function topThree(rows: CombinedRankRow[]): CombinedRankRow[] {
  return rows.filter((r) => r.wa != null).sort((a, b) => a.rank - b.rank).slice(0, 3);
}

/** The latest year read and its count, from /api/stats per_year — the same
 *  number the Stats glance and year chart show. */
export function latestYear(stats: CombinedStatsResponse): YearCount | null {
  const rows = stats.per_year;
  if (!rows.length) return null;
  const cur = rows.reduce((m, r) => (r.year > m.year ? r : m));
  const prev = rows.find((r) => r.year === cur.year - 1);
  return { year: cur.year, books: cur.books, prevBooks: prev?.books ?? 0 };
}

/** The highest-predicted book on To-Read (its served WA), skipping titles in
 *  `skip` (titlesToSkip). Ties go to the better predicted rank. */
export function bestBet(recs: Recommendation[], skip: Set<string>): BestBet | null {
  let best: Recommendation | null = null;
  for (const r of recs) {
    if (skip.has(normTitle(r.title)) || !Number.isFinite(r.wa)) continue;
    if (!best || r.wa > best.wa || (r.wa === best.wa && r.predicted_rank < best.predicted_rank)) best = r;
  }
  return best && { title: best.title, author: best.author, wa: best.wa };
}

/** The series ranked first on the Series page (its adjusted score). */
export function topSeries(series: SeriesEntry[]): TopSeries | null {
  const s = series.filter((x) => x.adjusted_wa != null).sort((a, b) => a.rank - b.rank)[0];
  return s ? { series: s.series, score: s.adjusted_wa as number, books: s.books } : null;
}

/** The Track Record page's headline: the average miss over the reader's
 *  finished predictions and how often the served 80% range held the rating.
 *  Null until the page has enough books to show one. */
export function accuracyOf(tr: TrackRecord | null): Accuracy | null {
  if (!tr?.available || !tr.headline || !Number.isFinite(tr.headline.wa_mae)) return null;
  const served = tr.interval_coverage?.served_conformal;
  return { mae: tr.headline.wa_mae, books: tr.headline.n_books, coverage: served?.measured ?? null };
}

/** Series the reader has started whose next unread book is on To-Read, most
 *  recently read series first, leaving out series already in hand
 *  (seriesInHand). "Next" is the lowest-numbered book of the series on the
 *  list (unnumbered ones last), skipping titles in `skip` (titlesToSkip) and
 *  any whose number in the series has already been read. */
export function seriesToContinue(
  books: Book[],
  recs: Recommendation[],
  skip: Set<string>,
  inHand: Set<string> = new Set(),
  limit = 3,
): ContinueRow[] {
  const readSlots = new Set(
    books.filter((b) => inSeries(b.series) && b.series_number != null).map((b) => `${b.series}#${b.series_number}`),
  );
  const started = new Map<string, { read: number; last: string }>();
  for (const b of books) {
    if (!inSeries(b.series)) continue;
    // Newest read wins: the finish day when stamped, else year and month.
    const when = b.finished_on ?? `${b.year_read ?? 0}-${String(b.read_month ?? 0).padStart(2, "0")}`;
    const s = started.get(b.series) ?? { read: 0, last: "" };
    s.read += 1;
    if (when > s.last) s.last = when;
    started.set(b.series, s);
  }
  const next = new Map<string, Recommendation>();
  for (const r of recs) {
    if (!inSeries(r.series) || !started.has(r.series) || inHand.has(r.series) || skip.has(normTitle(r.title))) continue;
    if (r.series_number != null && readSlots.has(`${r.series}#${r.series_number}`)) continue;
    const cur = next.get(r.series);
    const n = r.series_number ?? Infinity;
    const c = cur ? cur.series_number ?? Infinity : Infinity;
    if (!cur || n < c || (n === c && r.wa > cur.wa)) next.set(r.series, r);
  }
  return [...next.entries()]
    .sort(([a], [b]) => started.get(b)!.last.localeCompare(started.get(a)!.last) || a.localeCompare(b))
    .slice(0, limit)
    .map(([series, r]) => ({
      series,
      read: started.get(series)!.read,
      next: { title: r.title, author: r.author, seriesNumber: r.series_number, wa: r.wa },
    }));
}
