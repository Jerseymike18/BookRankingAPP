/** Profiles, library export and library import.
 *  Part of lib/types — import from "@/lib/types", not this file. */

/* ── Public profiles (opt-in cross-user browse) ── */

/** The caller's OWN profile record (settings page). Null when unclaimed. */
export interface Profile {
  user_id: string;
  handle: string;
  display_name: string | null;
  is_public: boolean;
  created_at: string | null;
  updated_at: string | null;
}

/** A public profile's header + library sizes (directory card + profile page). */
export interface PublicProfile {
  handle: string;
  display_name: string | null;
  fiction_books: number;
  nonfiction_books: number;
}

export interface ProfileDirectory {
  profiles: PublicProfile[];
}

/* ── Library export (Goodreads / StoryGraph) ──────────────────────────────── */

/** What actually went into the CSV, so the download UI can state it BEFORE the
 * reader carries the file to another site. Mirrors the summary the Goodreads
 * IMPORT returns on the way in — the same discipline in the other direction:
 * `unrated_read` and the two drop counts are not errors, but a reader who
 * expected every book to arrive should be told, not left to find out on the far
 * side where nothing explains it. */
export interface LibraryExportSummary {
  total: number;
  read: number;
  to_read: number;
  /** Read books exported with a BLANK rating because the Ledger had no score.
   * Blank means "unrated" on both sites — which is true; a 1 would not be. */
  unrated_read: number;
  /** Rows collapsed because a title+author appeared twice (both sites match on
   * that pair, so the last one would silently have won). */
  dropped_duplicate: number;
  /** Books left out for not being finished — they belong on neither the `read`
   * nor the `to-read` shelf, and promoting one would export a finish date and a
   * rating for a book still being read. */
  skipped_in_progress: number;
}

/** A ready-to-save Goodreads-shaped CSV plus what it contains. The body is JSON
 * rather than a text/csv download so the summary travels with the file; the
 * client turns `csv` into a Blob. */
export interface LibraryExport {
  filename: string;
  csv: string;
  summary: LibraryExportSummary;
}

/** One "What should we read?" pick for the signed-in reader and one public reader
 *  (read_together.py). Both scores are predictions; the list is ranked by the lower. */
export interface TogetherPick {
  title: string;
  author: string;
  series: string;
  series_number: number | null;
  words: number | null;
  yours: number;
  theirs: number;
  /** Whose To-Read list it is on. */
  on: "both" | "yours" | "theirs";
}

/* ── Library import (onboarding): Goodreads or StoryGraph ─────────────────── */

/** One staged import row — enriched METADATA only, never scores. Mirrors
 * db_write._staging_row. `shelf` routes it (read → ranking backlog; to-read /
 * currently-reading → recommendation on commit; did-not-finish → the same, then
 * the DNF shelf); `enrich_state` tracks the background classify. `goodreads_rating`
 * (1–5, quarter steps from StoryGraph) is a memory hint, never a score; its name
 * predates StoryGraph — `source` says which site the row came from. */
export interface ImportStagingRow {
  id: string;
  source: string;
  batch_id: string | null;
  shelf: "read" | "to-read" | "currently-reading" | "did-not-finish";
  kind: "fiction" | "nonfiction" | null;
  title: string;
  author: string | null;
  genre: string | null;
  series: string | null;
  series_number: number | null;
  words: number | null;
  year_read: number | null;
  read_month: number | null;
  goodreads_rating: number | null;
  goodreads_review: string | null;
  state: string;
  enrich_state: "pending" | "done" | "error" | string;
}

export interface ImportParseSummary {
  total_data_rows: number;
  kept: number;
  dropped_no_title: number;
  dropped_bad_shelf: number;
  dropped_dupe_in_csv: number;
  by_shelf: Record<string, number>;
  /** StoryGraph only: books read more than once (the latest read is kept). */
  rereads?: number;
  /** StoryGraph only: did-not-finish books dated by the year they were added. */
  dnf_year_guessed?: number;
}

export interface ImportUploadResult {
  ok: boolean;
  /** Which site's export this was, told from its header row. */
  source: "goodreads" | "storygraph";
  parse: ImportParseSummary;
  enriching: boolean;
  batch_id: string;
  staged: number;
  skipped_existing: number;
  skipped_bad: number;
  /** Rows past the per-run classification cap. They stay unclassified until
   *  `rerunImportEnrichment` is called — nothing re-runs on its own. */
  enrich_deferred: number;
}

export interface ImportEnrichResult {
  ok: boolean;
  /** Rows still unclassified when the pass was scheduled. */
  pending: number;
  /** How many of them this pass will cover (the rest need another). */
  started: number;
  deferred: number;
}

export interface ImportStagingResponse {
  rows: ImportStagingRow[];
  count: number;
  by_shelf: Record<string, number>;
  by_enrich: Record<string, number>;
}

export interface ImportStatus {
  total: number;
  by_state: Record<string, number>;
  by_enrich: Record<string, number>;
}

export interface ImportCommitResult {
  ok: boolean;
  /** Added to the predictions; did-not-finish books are counted in `dnf`. */
  committed: number;
  dnf: number;
  skipped: { id: string; title: string; reason: string }[];
  backlog: number;
}
