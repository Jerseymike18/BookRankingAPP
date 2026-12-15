/** Core book shapes shared everywhere (kinds, books, tiers, lookups).
 *  Part of lib/types — import from "@/lib/types", not this file. */

export type CategoryComponents = Record<string, Record<string, number | null>>;

/** Which library a view is scoped to. Drives the API prefix and the primary
 *  ranking score (fiction → WA, nonfiction → Total Average). */
export type BookKind = "fiction" | "nonfiction";

export interface Book {
  rank: number;
  title: string;
  author: string;
  genre: string;
  series: string;
  series_number: number | null;
  words: number | null;
  /** Page count — Open Library's median across editions, or the reader's own. Display only. */
  pages?: number | null;
  year: number | null;
  year_read: number | null;
  /** Month finished (1–12); absent/null when only the year is known. Display only. */
  read_month?: number | null;
  /** Earlier reads of a reread book, oldest first (this row is the latest read).
   *  Year views count the book in each of these years too. */
  earlier_reads?: EarlierRead[];
  /** Exact start / finish days of the latest read (ISO dates), when known. Display only. */
  started_on?: string | null;
  finished_on?: string | null;
  /** Inclusive days from start to finish, when both are known. */
  reading_days?: number | null;
  wa: number;
  /** Present for nonfiction (its primary ranking score); absent for fiction. */
  total_average?: number | null;
  components: CategoryComponents;
  category_avgs: Record<string, number>;
}

export interface TierBook {
  title: string;
  author: string;
  genre: string;
  series: string;
  series_number: number | null;
  words: number | null;
  year_read: number | null;
  wa: number;
  total_average?: number | null;
  rank: number;
  tier: string;
  components: CategoryComponents;
}

export interface TiersResponse {
  books: TierBook[];
  tier_counts: Record<string, number>;
  tier_order: string[];
  category_order: string[];
  /** Present only when fetched with `years=all` (the Tier List page): the same
   *  payload per year the reader has. Tier bands are computed within a year's
   *  cohort, so the page needs one per year — this saves a second, dependent
   *  round trip. Absent from the static snapshot, which keeps per-year files. */
  by_year?: Record<string, TiersResponse>;
}

export interface BooksResponse {
  books: Book[];
  genres: string[];
  category_order: string[];
}

export interface BookScoresResponse {
  title: string;
  author: string;
  genre: string;
  wa: number;
  components: CategoryComponents;
}

export interface LookupResult {
  title: string;
  author: string;
  genre: string | null;
  words: number | null;
  series: string;
  series_number: number | null;
  blurb: string;
  // "prediction" = filled from an existing prediction (no LLM call); "llm" = freshly researched.
  source?: "prediction" | "llm";
}

/** When an earlier read of a reread book happened. */
export interface EarlierRead {
  year_read: number | null;
  read_month: number | null;
}

/** One earlier read with its own scores, as GET …/books/{title}/reads returns it.
 *  `wa` / `category_avgs` are those scores under today's genre weights. */
export interface BookRead extends EarlierRead {
  id: string;
  recorded_at: string;
  wa: number | null;
  category_avgs: Record<string, number | null>;
  components: CategoryComponents;
}

/** A reader's PRIVATE notes on one book: the current read's, and each earlier read's by id. */
export interface BookNotes {
  note: string | null;
  reads: Record<string, string>;
}

/** A book on the did-not-finish shelf: unrated, abandoned, prediction kept.
 *  `reason` is the reader's PRIVATE note on why (own shelf only). */
export interface DnfBook {
  kind: BookKind;
  title: string;
  author: string;
  genre: string;
  year: number;
  month: number | null;
  progress_pct: number | null;
  recorded_at: string;
  predicted_wa: number | null;
  reason: string | null;
}
