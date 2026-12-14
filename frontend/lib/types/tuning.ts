/** Genre / component weights and the rating-scale anchors.
 *  Part of lib/types — import from "@/lib/types", not this file. */

/* ── Genre / component weights editor (per-tenant tailoring) ──────────────── */

/** One editable weight group: its effective values (global default overlaid with
 *  the user's override), the pristine default (for "reset"), and whether the user
 *  has customized it. Values are normalized to sum 1.0. */
export interface WeightGroup {
  effective: Record<string, number>;
  default: Record<string, number>;
  customized: boolean;
}

/** A genre's within-category component split (e.g. Story → Plot/…/Ending). */
export interface CategoryWeightGroup extends WeightGroup {
  category: string;
  components: string[];
}

export interface GenreWeights {
  genre: string;
  /** True for a private genre the user created (vs a shared global genre). */
  custom: boolean;
  /** The category weights (Story/Character/Theme/Aesthetics/Worldbuilding, or the
   *  3 nonfiction categories). */
  category_weights: WeightGroup;
  /** Per-category component splits — only categories that have components. */
  categories: CategoryWeightGroup[];
}

export interface EffectiveWeights {
  categories: string[]; // canonical category order
  genres: GenreWeights[];
}

/* ── Score anchors (the reader's prose→number rating scale) ── */

/** One sentiment band of the research prompt: what number the reader thinks that
 *  kind of reception is worth. `hint` is the canonical range the prompt states. */
export interface ScoreAnchorBand {
  key: string;
  label: string;
  hint?: string;
  default: number;
  value: number;
}

/** The caller's effective rating scale, for the anchor editor. */
export interface ScoreAnchors {
  bands: ScoreAnchorBand[];
  customized: boolean;
}
