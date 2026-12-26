/** To-Read / reading status / checkpoints and the reading + combined stats.
 *  Part of lib/types — import from "@/lib/types", not this file. */
import type { BookKind } from "./core";

export interface Recommendation {
  title: string;
  author: string;
  genre: string;
  series: string;
  series_number: number | null;
  words: number | null;
  /** Page count — Open Library's median across editions, or the reader's own. Display only. */
  pages?: number | null;
  /** Omitted from the app's own lists, like `why` (an opened book loads both; see
   *  RecommendationDetail). `undefined` = not loaded; `""` = loaded and there isn't one.
   *  The public-profile list still carries both inline. */
  blurb?: string;
  keywords: string;
  components: Record<string, number | null>;
  wa: number;
  predicted_rank: number;
  /** Where this predicted score would land in the Tier List today (server-banded). */
  tier?: string;
  tier_index?: number;
  tier_count?: number;
  category_avgs: Record<string, number>;
  // Honest 80% prediction interval around the (shrunk) point estimate, keyed by
  // same-author analog density. Optional: absent when no residual table is loaded.
  wa_low?: number;
  wa_high?: number;
  interval_label?: string;
  interval_stale?: boolean;
  // Realistic upside for ranking — the ~76th-percentile outcome (≈ point + 0.45×
  // half-width), a good result beaten ~1 in 4, not the interval ceiling. Surfaces
  // under-rated picks.
  upside?: number;
  /** "Why this score": this WA against the reader's genre and author averages,
   *  split into one pull per category (score_explain.py). Display only. */
  why?: import("../why-score").WhyBlock;
}

/** What an opened To-Read book loads for itself. */
export type RecommendationDetail = Pick<Recommendation, "why"> & { blurb: string };

export interface ReadQueueResponse {
  recommendations: Recommendation[];
  genres: string[];
}

export interface NonfictionRecommendation {
  title: string;
  author: string;
  genre: string;
  series: string;
  series_number: number | null;
  words: number | null;
  /** Page count — Open Library's median across editions, or the reader's own. Display only. */
  pages?: number | null;
  blurb: string;
  keywords: string;
  components: Record<string, number | null>;
  category_avgs: Record<string, number>;
  wa: number | null;
  total_average: number | null;
  predicted_rank: number | null;
  /** Where this predicted score would land in the Tier List today (server-banded). */
  tier?: string;
  tier_index?: number;
  tier_count?: number;
  // DIRECTIONAL 80% band + upside around the predicted WA (mirrors the fiction
  // Recommendation fields). Small-sample conformal — labeled directional — and
  // omitted when the nonfiction library is too small to fit one.
  wa_low?: number;
  wa_high?: number;
  upside?: number;
  interval_label?: string;
}

// Nonfiction read-queue payload — the not-done nonfiction TBR. Mirrors the fiction
// ReadQueueResponse shape (recommendations + genres), but over nonfiction recs.
// `genres` is currently always empty from the endpoint (filter derives from recs).
export interface NonfictionReadQueueResponse {
  recommendations: NonfictionRecommendation[];
  genres: string[];
}

export interface ReadingStatsSummary {
  total_books: number;
  avg_wa: number | null;
  avg_total_average: number | null;
  avg_words: number | null;
}

export interface PerYearRow {
  year: number;
  books: number;
  avg_wa: number | null;
  avg_total_average: number | null;
  avg_words: number | null;
}

export interface GenreRow {
  genre: string;
  books: number;
  avg_wa: number | null;
  avg_total_average: number | null;
  avg_words: number | null;
}

export interface AuthorRow {
  author: string;
  books: number;
  avg_wa: number | null;
}

export interface ReadingStatsResponse {
  summary: ReadingStatsSummary;
  per_year: PerYearRow[];
  by_genre: GenreRow[];
  by_author: AuthorRow[];
}

export interface StatusSlot {
  title: string;
  author: string;
  genre: string;
  series: string;
  series_number: number | null;
  /** The To-Read row's word count, so "Rank it" (lib/rank-href.ts) pre-fills
   *  Add a Book with it. Absent on a last-read slot. */
  words?: number | null;
  has_prediction: boolean;
  wa: number | null;
  rank: number | null;
  total: number;
  category_avgs: Record<string, number>;
  /** The served 80% conformal band (fiction predictions only; omitted when no
   *  residual table is loaded — never invented). */
  wa_low?: number;
  wa_high?: number;
  interval_label?: string;
  interval_stale?: boolean;
}

/** A mid-book review: logged while reading, display only (never fed to the engine). */
export interface ReadingCheckpoint {
  id: string;
  kind: BookKind;
  title: string;
  progress_pct: number;
  gut_score: number;
  note: string | null;
  created_at: string;
}

/** A finished book with mid-book checkpoints, against how it actually landed.
 *  final_wa is the live WA; predicted_wa is the frozen delta_log prediction
 *  (fiction only, null when none was logged). */
export interface FinishedCheckpointBook {
  title: string;
  author: string;
  genre: string;
  final_wa: number;
  predicted_wa: number | null;
  checkpoints: ReadingCheckpoint[];
}

export interface ReadingStatusResponse {
  last_read: StatusSlot | null;
  /** The first book being read (kept for older payloads); see reading_now. */
  currently_reading: StatusSlot | null;
  /** Every book being read now, earliest start first. Absent on old snapshots. */
  reading_now?: (StatusSlot & { started_on?: string | null; days_reading?: number | null })[];
  reading_next: StatusSlot | null;
}

export interface TypeSummary {
  books: number;
  avg_wa: number | null;
  avg_total_average: number | null;
  total_words: number;
}

export interface CombinedRankRow {
  rank: number;
  title: string;
  author: string;
  genre: string;
  type: BookKind;
  total_average: number | null;
  wa: number | null;
}

export interface CombinedPerYear {
  year: number;
  fiction: number;
  nonfiction: number;
  books: number;
}

export interface CombinedStatsResponse {
  totals: {
    total_books: number;
    fiction_books: number;
    nonfiction_books: number;
    total_words: number;
    avg_total_average: number | null;
  };
  by_type: { fiction: TypeSummary; nonfiction: TypeSummary };
  tier_distribution: {
    tier_order: string[];
    fiction: Record<string, number>;
    nonfiction: Record<string, number>;
  };
  per_year: CombinedPerYear[];
  combined_ranking: CombinedRankRow[];
}
