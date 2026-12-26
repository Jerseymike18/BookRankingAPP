/** Prediction, research, Discover and Genre Prediction responses.
 *  Part of lib/types — import from "@/lib/types", not this file. */
import type { CategoryComponents } from "./core";

export interface InstantPrediction {
  title: string;
  author: string;
  genre: string;
  wa_final: number;
  rank: number;
  rank_range: [number, number];
  total: number;
  src: string;
  n_src: number;
  n_genre: number;
  wcats: Record<string, number>;
  wa_model: number;
  bias: number;
  trust: number;
  analog_mean: number;
  r2: number;
  resid_sd: number;
  est: Record<string, number>;
}

export interface ResearchResult {
  tier?: string | null;
  title: string;
  author: string;
  genre: string;
  wa: number;
  /** Nonfiction's primary ranking score (the shared card leads with this for the
   *  nonfiction track). Absent for fiction, which ranks by WA. */
  total_average?: number;
  rank: number;
  total: number;
  n_genre: number;
  n_author: number;
  conf: string;
  from_cache: boolean;
  words: number | null;
  series: string;
  series_number: number | null;
  blurb: string;
  keywords: string;
  components: CategoryComponents;
  category_order: string[];
  genre_auto_detected: boolean;
  sourcing?: "memory" | "hybrid";   // which source produced these scores
  hybrid_available?: boolean;        // a grounded (hybrid) upgrade can be fetched
  // Additive conformal 80% interval — present only when the backend has a
  // residual table loaded (calibration/residuals.json). Omitted otherwise.
  wa_low?: number;
  wa_high?: number;
  bucket?: string;                   // internal density-bucket key
  bucket_label?: string;             // human label: author-rich / genre only / …
  pooled?: boolean;                  // half-width borrowed from a neighbour bucket
  calibrated_at?: string;            // residual table generation timestamp
  stale?: boolean;                   // table built by a different engine hash
  /** Small libraries only: how far the reader's own first ratings moved this score. */
  own_level?: { offset: number; n_books: number };
}

/** Public /try demo prediction (unauthenticated). A success is a full
 *  ResearchResult plus `available:true`; a book that isn't already analyzed AND
 *  can't be predicted live right now (the live budget is spent) comes back as
 *  `{ available:false, message }` so the client offers the always-free examples. */
export type DemoPrediction =
  | (ResearchResult & { available: true })
  | {
      available: false;
      message: string;
      title: string;
      author: string;
      genre: string | null;
    };

export interface NonfictionPrediction {
  tier?: string | null;
  title: string;
  author: string;
  genre: string;
  components: CategoryComponents;
  category_avgs: Record<string, number>;
  wa: number;
  total_average: number;
  rank: number;
  total: number;
  confidence: string;
  low_confidence: boolean;
  category_order: string[];
  // Fiction-shaped parity fields (so the shared Predict card consumes this
  // directly). Nonfiction has no web-grounding path and no residual table, so
  // sourcing is always "memory", hybrid_available is false, and no interval is
  // ever attached.
  n_genre?: number;
  n_author?: number;
  from_cache?: boolean;
  words?: number | null;
  series?: string;
  series_number?: number | null;
  blurb?: string;
  keywords?: string;
  sourcing?: "memory" | "hybrid";
  hybrid_available?: boolean;
  genre_auto_detected?: boolean;
}

export interface NonfictionCandidate {
  title: string;
  author: string;
  /** Always "Nonfiction" (the shared candidate table shows it as a genre chip). */
  genre?: string | null;
  /** True once this book has been researched (free to score) — cached/new column. */
  cached?: boolean;
  series?: string | null;
  series_number?: number | null;
  /** True for the exact book the reader named — pinned to the top of the table. */
  requested?: boolean;
}

export interface NonfictionDiscoverResponse {
  candidates: NonfictionCandidate[];
  request: string;
  note?: string;
  /** Always empty for nonfiction (no Goodreads series provenance); present for
   *  shape-parity with the fiction DiscoverCandidatesResponse. */
  sources?: string[];
}

export interface Candidate {
  title: string;
  author: string;
  genre: string | null;
  cached: boolean;
  /** Goodreads canonical series name (series-enumeration requests only). */
  series?: string | null;
  /** Goodreads ordinal — e.g. 1, or 0.5 for a novella. Null when standalone/unknown. */
  series_number?: number | null;
  /** True for the exact book the reader named — injected + pinned to the top. */
  requested?: boolean;
}

export interface DiscoverCandidatesResponse {
  candidates: Candidate[];
  request: string;
  /** Non-empty when fewer than requested could be found (UI shows the reason). */
  note?: string;
  /** Goodreads URLs the series list was extracted from (provenance). */
  sources?: string[];
}

/* ── Genre recommendation ("what should I read MORE of") ───────────────────
   The companion to Discover's candidate generation. Every NUMBER below is
   computed by genre_affinity.py from the reader's own ratings and travels with
   the recommendation — the LLM narrates the case, it never supplies a figure.
   A `types` entry is the opposite: a hypothesis with no data behind it, and the
   backend refuses one that states a number at all. */

export interface GenreSurprise {
  n: number;
  /** actual - predicted, so POSITIVE = the engine under-rates this genre for them. */
  mean_signed: number;
  mae: number;
  direction: "under-predicted" | "over-predicted" | "on-target";
}

export interface GenreEvidence {
  genre: string;
  /** "read" = they have rated books here; "unread" = a schema genre with none. */
  status: "read" | "unread";
  n_books: number;
  read_share: number;
  raw_mean_wa: number | null;
  /** Shrunk mean WA — the number to rank on. Null for an unread genre. */
  affinity: number | null;
  band_low: number | null;
  band_high: number | null;
  band_width: number | null;
  vs_library: number | null;
  best_wa: number | null;
  worst_wa: number | null;
  evidence: "strong" | "thin" | "single-book" | "none";
  surprise: GenreSurprise | null;
  /** Per-component z vs the library. Null for a component that does not apply
   *  (worldbuilding on a realist genre) — never rendered as a low score. */
  profile: Record<string, number | null>;
  year_share: Record<string, number>;
  tbr_open: number;
}

export interface GenrePick {
  genre: string;
  case: string;
  evidence_cited: string;
  confidence: "high" | "medium" | "low";
  /** Ready to drop straight into the Discover request box. */
  discover_request: string;
  affinity: number | null;
  band_low: number | null;
  band_high: number | null;
  n_books: number;
  evidence_tier: GenreEvidence["evidence"];
  surprise: GenreSurprise | null;
  tbr_open: number;
  status: "read" | "unread";
}

export interface TypePick {
  label: string;
  hypothesis: string;
  drawn_from: string;
  discover_request: string;
}

export interface GenreRecommendResponse {
  genres: GenrePick[];
  types: TypePick[];
  caution: string;
  evidence: GenreEvidence[];
  library: {
    n_books: number;
    n_genres_read: number;
    mean_wa: number | null;
    within_genre_sd: number | null;
    shrinkage_k_books: number | null;
    drivers: { component: string; top_quartile: number; bottom_quartile: number; gap: number }[];
  };
  provenance: Record<string, unknown>;
}

export type ScoredCandidate = ResearchResult & {
  saveId?: string;
  error?: string;
  /** The blurb is the full one written at save time (not the research draft). */
  blurbFull?: boolean;
};
