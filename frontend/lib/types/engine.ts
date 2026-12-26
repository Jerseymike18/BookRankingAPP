/** Calibration, track record, validation, influence split and engine parameters.
 *  Part of lib/types — import from "@/lib/types", not this file. */
import type { ScoreAnchorBand } from "./tuning";

export interface CalibrationHealth {
  n_books: number;
  r2: number;
  resid_sd: number;
  coeffs: {
    intercept: number;
    story: number;
    character: number;
    aesthetics: number;
    theme: number;
  };
  genre_info: Record<string, { bias: number; n: number; trust: number }>;
}

export interface LooGenreRow {
  genre: string;
  n: number;
  mae: number;
  verdict: string;
}

export interface LooComponentRow {
  component: string;
  mae: number;
  n: number;
  verdict: string;
}

// Walk-forward validation result (POST /api/calibration/walkforward): each book
// predicted by an engine fit only on the books read before it. Same shape as
// the old LOO result plus the walk-forward-specific counters; naive_mae is the
// past-only mean baseline.
export interface WalkforwardResult {
  n_books: number;
  n_evaluated: number;
  burn_in: number;
  n_unordered: number;
  naive_mae: number;
  engine_mae: number;
  within_0_5: number;
  within_1_0: number;
  improvement_pct: number;
  bias_mae: number;
  no_bias_mae: number;
  bias_helps: boolean;
  bias_delta: number;
  per_genre: LooGenreRow[];
  per_component: LooComponentRow[];
}

export interface ResearcherComponentRow {
  component: string;
  n: number;
  memory_mae: number;
  grounded_mae: number;
  delta: number; // memory_mae - grounded_mae; positive = grounding lowers error
  verdict: string; // "grounding helps" | "no change" | "grounding HURTS"
  loo_mae: number | null;
  signal: string | null;
}

export interface ResearcherComparison {
  generated_at: string;
  model: string;
  sample_size: number;
  n_common: number;
  n_per_genre: number;
  seed: number;
  wa_mae: { memory: number; grounded: number; delta: number };
  components: ResearcherComponentRow[];
  trust_crowd: string[];
  trust_analogs: string[];
  neutral: string[];
}

// ── Personal Track Record (per-user delta_log grading) — see track_record.py ──
export interface TrackRecordHeadline {
  wa_mae: number;              // mean |pred_wa − act_wa| over the reader's finished predictions
  raw_wa_mae: number | null;   // uncorrected research vector; null when too few rows carry corr_wa
  naive_wa_mae: number;        // mean |act_wa − mean(act_wa)| — guessing the reader's average
  n_books: number;             // finished + genuinely-predicted books this reader has
}

export interface TrackRecordFold {
  position: number;            // reading order, oldest → newest
  title: string;
  author: string;
  genre: string;
  series: string | null;
  series_number: number | null;
  actual_wa: number;
  predicted_wa: number;        // frozen at forecast time
  signed_error: number;        // predicted − actual
  abs_error: number;
  pool_size: number;           // books read before this one (== position)
  year_read: number | null;
}

export interface TrackRecordRollingPoint {
  position: number;
  title: string;
  pool_size: number;
  window_n: number;            // rows in the trailing window (< window during ramp-up)
  honest_rolling_mae: number;
}

export interface TrackRecordGenreRow {
  genre: string;
  n: number;
  honest_mae: number;
  raw_mae: number | null;      // null when this genre has no rows carrying corr_wa
}

export interface TrackRecordIntervalRow {
  label: string;
  nominal: number;             // claimed coverage level (0–1)
  measured: number | null;     // observed coverage on this reader's rows
  n: number | null;
}

export interface TrackRecord {
  available: boolean;
  provenance: {
    data_source: "personal";
    min_books: number;
  };
  headline: TrackRecordHeadline;
  folds: TrackRecordFold[];
  rolling: { window: number; series: TrackRecordRollingPoint[] };
  mae_by_genre: TrackRecordGenreRow[];
  interval_coverage: {
    served_conformal: TrackRecordIntervalRow;
    // legacy_resid_sd removed: the retired resid_sd band is not served, so
    // its coverage is not shown. See MEMORY.md → project_track_record_page.md.
  };
  caveats: string[];
}

// ── Engine-wide walk-forward validation (reference library) — engine_validation.py ──
export interface EngineValidation {
  available: boolean;
  provenance: {
    git_head: string;
    /** The engine hash the backtest ran against. */
    engine_hash: string;
    /** The engine hash right now. */
    current_engine_hash: string | null;
    /** True when the engine has changed since the backtest ran, so these numbers
     *  describe a previous engine. The residual table has always reported this
     *  (`interval_stale`); the backtest did not until 2026-08-30. */
    stale: boolean;
    backtest_generated_at: string;
  };
  headline: {
    honest_wa_mae: number;
    raw_wa_mae: number;
    naive_wa_mae: number;
    n_folds: number;
    n_books_total: number;
    burn_in: number;
  };
  served_coverage: {
    nominal: number;             // 0.80 — the served conformal band's claim
    measured: number | null;     // observed on the walk-forward folds
    n: number | null;
  };
}

/* ── Influence split (Methodology): reviews vs your taste ────────────────────
   /api/influence-split — influence_split.py re-runs the served predict path one
   layer at a time over a sample of the reader's unread predictions. */
export interface InfluenceLayer {
  key: "scale" | "smooth" | "overall" | "genre" | "author" | "cold";
  label: string;
  mean: number | null;
  mean_abs: number | null;
}

export interface InfluenceSplit {
  n_measured: number;
  n_cached: number;
  n_predictions: number;
  share_online: number | null;
  share_taste: number | null;
  corr_online_final: number | null;
  sd_online: number | null;
  sd_final: number | null;
  taste_mean: number | null;
  taste_mean_abs: number | null;
  layers: InfluenceLayer[];
  n_known_author: number;
  author_layer_known_mean_abs: number | null;
  passthrough: {
    bump: number;
    known_author: number | null;
    n_known_author: number;
    new_author: number | null;
    n_new_author: number;
  };
}

export type InfluenceSplitResponse =
  | { status: "ready"; split: InfluenceSplit | null }
  | { status: "computing" };

/* ── Engine parameters (the public "How the Engine Works" page) ───────────────
   Live engine facts, read from committed data by /api/engine-parameters, so the
   Methodology page interpolates them instead of hardcoding drift-prone numbers.
   Concepts live in the page prose; only these numbers come from the endpoint. */
export interface EngineSchemaCategory {
  category: string;
  components: string[];
}

export interface EngineIntervalBucket {
  key: string;
  label: string;
  half_width?: number; // WA points; present only when the residual table loaded
  n_residuals?: number;
  pooled?: boolean;
}

export interface EngineParameters {
  schema: {
    n_components: number;
    n_categories: number;
    n_genres: number;
    categories: EngineSchemaCategory[];
    component_order: string[];
  };
  // genre → { category → category weight }
  genre_category_weights: Record<string, Record<string, number | null>>;
  // genre → { category → { component → within-category weight } }
  genre_component_weights: Record<string, Record<string, Record<string, number | null>>>;
  shrinkage: {
    corr_blend: number; // correlation-smoothing weight (BLEND)
    k_author: number; // author-deviation shrink strength
    k_genre: number; // genre-estimate shrink strength
    slope_lift: number; // fitted-line → deviation de-compression
    estimator: string; // "n / (n + k)"
  };
  interval: {
    nominal: number; // conformal coverage target (0–1)
    min_bucket_n: number;
    analog_metric: string;
    buckets: EngineIntervalBucket[];
    residuals_available: boolean;
    calibration?: {
      analog_mode: string | null;
      k_author: number | null;
      k_genre: number | null;
      n_residuals: number | null;
    };
  };
  regression: {
    r2: number | null;
    resid_sd: number | null;
    inputs: string[];
  };
  cold_start: {
    applied_when: string;
    feature: string;
    fit: string;
    min_books_to_fit: number;
    // Where THIS reader's length slope comes from: fitted on their own
    // residuals, their onboarding word-count preference, or off entirely.
    source: "fitted" | "preference" | "off";
    fitted: boolean;
    author_prior: boolean; // favorite-authors bump attached (new readers)
    genre_prior: boolean; // a per-genre cold-slice adjustment is attached
    // Which evidence fills it: "stars" = shrunken offsets from the reader's imported
    // Goodreads ratings (graded and SIGNED — a below-average genre lowers the
    // prediction); "favorites" = their stated favorite genres (a positive bump only).
    genre_prior_source?: "stars" | "favorites" | "off";
    slope_wa_per_dex?: number; // length slope (WA per 10× word count)
    /** Small libraries only: how far the reader scores above or below the borrowed
     *  calibration, from their first ratings. Applied to every prediction. */
    own_level?: { offset: number; n_books: number };
    center_words?: number; // pivot word count (10^μ)
    n_books_fit?: number; // present only when source === "fitted"
    /** How the adjustment reaches the prediction: folded into the component scores,
     *  so the predicted WA is always their roll-up. */
    carried_by?: "components";
    /** [shortest, longest] word count the slope was fit on; a book outside is held at
     *  the nearest edge. Absent for a stated preference. */
    range_words?: [number, number];
  };
  /** The reader's prose→number research scale (see ScoreAnchors). */
  score_anchors: {
    bands: (ScoreAnchorBand & { canonical: string })[];
    customized: boolean;
    applied_to: string;
  };
  /** The series-quality model's coefficients, read live off views.py so the
   *  Series Breakdown page can never quote a constant the engine dropped. */
  series_model: {
    formula: string;
    /** Shared budget for Consistency + Peak + Finale. Evidence sits outside it. */
    quality_clamp: number;
    consistency: { k: number; cap: number; shrink_k: number; measures: string };
    peak: { k: number; cap: number; measures: string };
    finale: {
      k: number;
      cap_up: number;
      cap_down: number;
      measures: string;
      requires_complete: boolean;
    };
    /** Optional so an older snapshot without it still type-checks at runtime. */
    trajectory?: { k: number; cap: number; shrink_k: number; min_books: number; measures: string };
    unfinished: { penalty: number; measures: string; applies_when: string };
    evidence: {
      min_books: number;
      penalty: number;
      in_quality_budget: boolean;
      measures: string;
    };
    /** Always null — there is deliberately no length reward. */
    length_bonus: null;
  };
  models: {
    research: string;
    discover: string;
  };
  library: {
    n_rated_books: number;
    // Whose calibration the reader's predictions run on. Cold start shrinks
    // SMOOTHLY rather than switching, so this is a three-state summary of a
    // continuum: "borrowed_seed" = riding the reference library's calibration
    // whole, "blended" = a genuine mixture, "own" = converged on their own fit.
    model_source: "own" | "borrowed_seed" | "blended";
    min_own_fit: number | null;
    // 0..1 — the share carried by the reader's OWN fit. The honest figure behind
    // model_source; null on payloads built before smooth shrinkage.
    blend_weight: number | null;
  };
}
