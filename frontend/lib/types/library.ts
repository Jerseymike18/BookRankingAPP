/** Series, timeline and delta-log views of the library.
 *  Part of lib/types — import from "@/lib/types", not this file. */

/** The per-term breakdown of a series score. avg_wa + commitment + peak + floor
 *  + finale reconstructs adjusted_wa (up to the shared clamp on the last three).
 *  The *_lift fields are the raw deviations each term was scaled from.
 *
 *  OPTIONAL because only the FICTION series routes emit them — nonfiction has no
 *  series-quality model, so its rows carry none of these and the UI must render
 *  the breakdown only where it genuinely exists rather than fake a zero. */
export interface SeriesTerms {
  /** Where the series' WEAKEST volume lands in the reader's library. */
  consistency?: number | null;
  peak?: number | null;
  finale?: number | null;
  /** Got better (+) or worse (−) through the series, in order (3+ books). */
  trajectory?: number | null;
  /** Standing charge for a series that has not ended. Distinct from finale === 0,
   *  which only means there is no evidence about the ending. */
  unfinished?: number | null;
  /** Held back below the minimum book count — no within-series information. */
  evidence?: number | null;
  /** 0..1 share of rated books the weakest volume beats. null at n=1, where
   *  there is nothing to be consistent about — render as "n/a", never 0. */
  weakest_pct?: number | null;
  peak_lift?: number | null;
  finale_lift?: number | null;
  /** Fitted first-to-last change in WA along the series order (0 under 3 books). */
  trajectory_rise?: number | null;
  complete?: boolean;
}

export interface SeriesEntry extends SeriesTerms {
  rank: number;
  series: string;
  author: string;
  genre: string;
  books: number;
  avg_wa: number | null;
  adjusted_wa: number | null;
  avg_total_average: number | null;
}

export interface SeriesResponse {
  series: SeriesEntry[];
}

export interface SeriesTierEntry extends SeriesTerms {
  series: string;
  author: string;
  genre: string;
  books: number;
  avg_wa: number | null;
  adjusted_wa: number | null;
  avg_total_average: number | null;
  tier: string;
}

export interface SeriesTiersResponse {
  series: SeriesTierEntry[];
  tier_order: string[];
  tier_counts: Record<string, number>;
}

export interface TimelineRow {
  year: number;
  books: number;
  avg_wa: number | null;
  avg_words: number | null;
  // Category averages keyed by lowercased category name. Fiction: story /
  // character / aesthetics / theme / worldbuilding. Nonfiction: quality /
  // aesthetics / theme. Index signature so either set is valid.
  [cat: string]: number | null;
}

// One (year, month) bucket of the by-month breakdown. Only books with a
// backfilled read_month appear. Carries the full set of monthly reading stats.
export interface TimelineMonthRow {
  year: number;
  month: number; // 1-12
  books: number;
  total_words: number | null;
  avg_words: number | null;
  avg_wa: number | null;
  avg_total_average: number | null;
  genres: number | null;   // distinct genres read that month
  authors: number | null;  // distinct authors read that month
  top_book: string | null;  // highest-WA book that month
  top_wa: number | null;
  // Category averages keyed by lowercased category name (story/character/… or
  // quality/aesthetics/theme). String index covers top_book too.
  [key: string]: number | string | null;
}

/** One book read in a month (Timeline's expandable month rows). */
export interface TimelineMonthBook {
  title: string;
  author: string;
  wa: number | null;
  /** The latest read of a book read more than once (its earlier reads sit in their own months). */
  reread?: boolean;
  /** Days from start to finish, when both exact days are known. */
  reading_days?: number;
  /** Page count, when the book has one. */
  pages?: number | null;
}

export interface TimelineResponse {
  rows: TimelineRow[];
  months: TimelineMonthRow[];
  /** "<year>-<month>" → every book read that month, best WA first. Optional so
   *  an older static snapshot without it still renders. */
  month_books?: Record<string, TimelineMonthBook[]>;
  categories: string[];
}

export interface DeltaLogEntry {
  id: number;
  title: string;
  logged_at: string;
  read_year: number | null;
  read_month: number | null; // 1-12
  pred_wa: number | null;
  act_wa: number | null;
  d_wa: number | null;
  [key: string]: number | string | null;  // pred_*/act_*/d_* component columns
}

export interface DeltaLogResponse {
  entries: DeltaLogEntry[];
  components: string[];
  drift: Record<string, number | null>;
}
