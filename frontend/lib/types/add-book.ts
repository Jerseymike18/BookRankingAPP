/** Add-a-series results and the auto re-predict reports.
 *  Part of lib/types — import from "@/lib/types", not this file. */

export interface AddSeriesResult {
  ok: boolean;
  ambiguous: boolean;
  series_canonical?: string;
  total_books?: number;
  already_read?: number;
  already_tbr?: number;
  newly_added?: number;
  appended_to_queue?: number;
  appended_titles?: string[];
  message: string;
  errors?: string[];
}

// --- Auto re-predict on add -------------------------------------------------
// A finished book re-predicts the unread books whose baseline it moved (same
// author always; same genre past the gate). The pass runs in the background, so
// the add-book response carries a `running` handle the client polls for.
export interface RepredictHandle {
  status: "running";
  token: string;
  trigger: string;
}

export interface RepredictMover {
  title: string;
  reason: "author" | "genre" | "level" | "full";
  source: string;
  old_wa: number | null;
  new_wa: number;
  d_wa: number | null;
  old_rank: number | null;
  new_rank: number;
  d_rank: number | null;
  drivers: { component: string; delta: number }[];
}

/** Result of a GRANULAR (one-book, on-demand) re-prediction — the counterpart to
 *  the cohort RepredictReport below. `changed: false` is a real answer ("still the
 *  best estimate"), not a failure: the stored row is left untouched. */
export interface RepredictOneReport {
  title: string;
  author: string;
  genre: string;
  changed: boolean;
  written: boolean;
  source: string;
  old_wa: number | null;
  new_wa: number;
  d_wa: number | null;
  old_rank: number | null;
  new_rank: number;
  d_rank: number | null;
  total: number;
  n_author: number | null;
  n_genre: number | null;
  drivers: { component: string; delta: number }[];
  dry_run: boolean;
}

export interface RepredictReport {
  trigger: {
    title: string;
    author?: string;
    genre?: string;
    author_is_new?: boolean;
    n_author_before?: number;
    n_author_after?: number;
    trigger_cached?: boolean;
    researched_now?: boolean;
  };
  genre_gate?: {
    shift: number;
    gate: number;
    fired: boolean;
    wa_pre: number | null;
    wa_post: number | null;
  };
  affected: RepredictMover[];
  suppressed_genre_peers: string[];
  capped_genre_peers: string[];
  cohort_mean_d_wa: number | null;
  /** A small library's other saved predictions, refreshed as the reader's own level moves. */
  level?: { checked: number; updated: number; deferred: number; mean_d_wa: number | null } | null;
  note?: string;
}

export type RepredictPoll =
  | { status: "pending" }
  | { status: "done"; report: RepredictReport | null };
