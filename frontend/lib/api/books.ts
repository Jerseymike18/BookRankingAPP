/** Read books: list, metadata, add / edit / delete, standing preview and mid-book reviews.
 *  Part of lib/api — import from "@/lib/api", not this file. */
import type {
  BooksResponse,
  BookScoresResponse,
  ReadingCheckpoint,
  FinishedCheckpointBook,
  BookKind,
  RepredictHandle,
  RepredictPoll,
  BookRead,
  BookNotes,
  DnfBook,
} from "../types";
import { slugify } from "../slug";
import { API, STATIC, type ServerToken, apiFetch, assertWritable, base, getJSON } from "./http";

export async function fetchBooks(kind: BookKind = "fiction", token?: ServerToken): Promise<BooksResponse> {
  if (STATIC) return getJSON<BooksResponse>(`${kind}/books.json`);
  const res = await apiFetch(`${base(kind)}/books`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** The fiction genres that HAVE worldbuilding for this reader (effective weights —
 *  the predictor's mask rule). Everything else shows and asks for no worldbuilding. */
export async function fetchWorldbuildingGenres(token?: ServerToken): Promise<string[]> {
  if (STATIC) return (await getJSON<{ genres: string[] }>("fiction/worldbuilding-genres.json")).genres;
  const res = await apiFetch(`${API}/api/worldbuilding-genres`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return (await res.json()).genres;
}

export async function fetchValidGenres(kind: BookKind = "fiction", token?: ServerToken): Promise<string[]> {
  if (STATIC) return getJSON<string[]>(`${kind}/valid-genres.json`);
  const res = await apiFetch(`${base(kind)}/valid-genres`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** Partial metadata update for an already-ranked book. Only the keys present
 * are changed (omit-unchanged); `title` is a rename (cascaded server-side). */
export interface BookMetadataPayload {
  title?: string;
  author?: string;
  genre?: string;
  series?: string;
  series_number?: number;
  words?: number;
  year_read?: number;
}

export async function updateBookMetadata(
  currentTitle: string,
  payload: BookMetadataPayload,
  kind: BookKind = "fiction"
): Promise<{ ok: boolean; message: string; renamed_to: string | null; cascade: Record<string, number> }> {
  assertWritable();
  const res = await apiFetch(
    `${base(kind)}/books/${encodeURIComponent(currentTitle)}/metadata`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** Partial metadata update for a predicted (TBR) book. Only author/genre/series/
 * series_number/words are editable on a recommendation — no title or year_read. */
export interface RecommendationMetadataPayload {
  author?: string;
  genre?: string;
  series?: string;
  series_number?: number;
  words?: number;
}

export async function updateRecommendationMetadata(
  currentTitle: string,
  payload: RecommendationMetadataPayload
): Promise<{ ok: boolean; message: string }> {
  assertWritable();
  const res = await apiFetch(
    `${API}/api/recommendations/${encodeURIComponent(currentTitle)}/metadata`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

export async function fetchBookScores(title: string): Promise<BookScoresResponse> {
  if (STATIC) return getJSON<BookScoresResponse>(`fiction/scores/${slugify(title)}.json`);
  const res = await apiFetch(
    `${API}/api/books/${encodeURIComponent(title)}/scores`,
    { cache: "no-store" }
  );
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

export interface AddBookPayload {
  title: string;
  genre: string;
  author: string;
  scores: Record<string, number>;
  series?: string;
  series_number?: number;
  words?: number;
  year_read?: number;
  read_month?: number | null; // 1-12; null = not known (left out = this month)
}

/** A book's WA and rank by WA in its library (`of` books, itself included). */
export interface BookStanding {
  wa: number;
  rank: number;
  of: number;
  /** The tier (all-years cohort) and the slot inside it — the Tier List's
   *  banding, computed server-side. For a preview: where it would land today. */
  tier?: string;
  tier_index?: number;
  tier_count?: number;
  /** The books directly above and below it in WA order ("where it landed");
   *  null at the top / bottom of the library. */
  above?: StandingNeighbour | null;
  below?: StandingNeighbour | null;
}

export interface StandingNeighbour {
  title: string;
  author: string;
  wa: number;
  rank: number;
}

export interface AddBookResult {
  ok: boolean;
  message: string;
  // Present for fiction adds: a handle for the background cohort re-prediction.
  repredict?: RepredictHandle | null;
  /** The new book's WA + rank, read off the rebuilt library (null if unavailable). */
  standing?: BookStanding | null;
}

/** WA so far for an in-progress rating (unscored components skipped, as the
 *  engine does) and where it would rank today. Read-only; null in the static
 *  snapshot, which has no backend. */
export async function previewBookStanding(
  kind: BookKind,
  genre: string,
  scores: Record<string, number>,
  signal?: AbortSignal,
  /** Re-rating an existing book: its saved row is left out of the comparison. */
  title?: string,
): Promise<BookStanding | null> {
  if (STATIC) return null;
  const res = await apiFetch(`${base(kind)}/books/preview`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ genre, scores, title }),
    signal,
  });
  if (!res.ok) return null;
  return res.json();
}

export async function addBook(payload: AddBookPayload): Promise<AddBookResult> {
  assertWritable();
  const res = await apiFetch(`${API}/api/books`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** Poll for a background cohort re-prediction's report by its token. Resolves to
 *  {status:"pending"} until the background pass finishes, then {status:"done"}. */
export async function fetchRepredictRecent(token: string): Promise<RepredictPoll> {
  const res = await apiFetch(
    `${API}/api/repredict/recent?token=${encodeURIComponent(token)}`,
    { cache: "no-store" },
  );
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

export interface AddNonfictionBookPayload {
  title: string;
  author?: string;
  genre?: string;
  scores: Record<string, number>;
  series?: string;
  series_number?: number;
  words?: number;
  year_read?: number;
  read_month?: number | null; // 1-12; null = not known (left out = this month)
}

export async function addNonfictionBook(
  payload: AddNonfictionBookPayload
): Promise<{ ok: boolean; message: string; standing?: BookStanding | null }> {
  assertWritable();
  const res = await apiFetch(`${base("nonfiction")}/books`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

export async function editRating(
  title: string,
  scores: Record<string, number>,
  kind: BookKind = "fiction"
): Promise<{ ok: boolean; message: string; repredict?: RepredictHandle | null }> {
  assertWritable();
  const res = await apiFetch(`${base(kind)}/books/${encodeURIComponent(title)}/scores`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scores }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** The deleted row, exactly as stored, as DELETE returns it for Undo. Opaque
 *  to the client: it is only ever handed back to restoreBook. */
export type DeletedBook = Record<string, unknown> & { title: string };

export async function deleteBook(
  title: string,
  kind: BookKind = "fiction"
): Promise<{ ok: boolean; message: string; restore?: DeletedBook | null }> {
  assertWritable();
  const res = await apiFetch(`${base(kind)}/books/${encodeURIComponent(title)}`, {
    method: "DELETE",
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** Undo a delete: put the row deleteBook returned back exactly. */
export async function restoreBook(snapshot: DeletedBook, kind: BookKind = "fiction"): Promise<void> {
  assertWritable();
  const res = await apiFetch(`${base(kind)}/books/restore`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(snapshot),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(typeof data.detail === "string" ? data.detail : `API error ${res.status}`);
  }
}

/* ── Mid-book reviews (reading checkpoints) ─────────────────────────────── */
/* Live backend only: the static showcase has no checkpoints, so reads return []. */

export async function fetchCheckpoints(kind: BookKind, title: string): Promise<ReadingCheckpoint[]> {
  if (STATIC) return [];
  const q = new URLSearchParams({ kind, title });
  const res = await apiFetch(`${API}/api/reading/checkpoints?${q}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return (await res.json()).checkpoints;
}

export async function fetchFinishedCheckpoints(kind: BookKind): Promise<FinishedCheckpointBook[]> {
  if (STATIC) return [];
  const res = await apiFetch(`${API}/api/reading/checkpoints/finished?kind=${kind}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return (await res.json()).books;
}

export async function addCheckpoint(payload: {
  kind: BookKind;
  title: string;
  progress_pct: number;
  gut_score: number;
  note?: string | null;
}): Promise<ReadingCheckpoint> {
  assertWritable();
  const res = await apiFetch(`${API}/api/reading/checkpoints`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(typeof data.detail === "string" ? data.detail : `API error ${res.status}`);
  return data.checkpoint;
}

export async function deleteCheckpoint(id: string): Promise<void> {
  assertWritable();
  const res = await apiFetch(`${API}/api/reading/checkpoints/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(typeof data.detail === "string" ? data.detail : `API error ${res.status}`);
  }
}

/* ── Rereads ──────────────────────────────────────────────────────────── */

/** Log a reread: the current scores become an earlier read, these the book's own. */
export async function logReread(
  kind: BookKind,
  title: string,
  scores: Record<string, number | null>,
  yearRead: number,
  readMonth: number | null,
): Promise<RepredictHandle | null> {
  assertWritable();
  const res = await apiFetch(`${base(kind)}/books/${encodeURIComponent(title)}/reread`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scores, year_read: yearRead, read_month: readMonth }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(typeof data.detail === "string" ? data.detail : `API error ${res.status}`);
  }
  return (await res.json()).repredict ?? null;
}

/** A book's earlier reads, oldest first. The static showcase has none. */
export async function fetchBookReads(kind: BookKind, title: string): Promise<BookRead[]> {
  if (STATIC) return [];
  const res = await apiFetch(`${base(kind)}/books/${encodeURIComponent(title)}/reads`, { cache: "no-store" });
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return (await res.json()).reads;
}

/* ── Notes (private: only ever the signed-in reader's own) ─────────────── */

export async function fetchNotes(kind: BookKind, title: string): Promise<BookNotes> {
  if (STATIC) return { note: null, reads: {} };
  const q = new URLSearchParams({ kind, title });
  const res = await apiFetch(`${API}/api/notes?${q}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** Save a note on the current read (or an earlier read); a blank note clears it. */
export async function saveNote(kind: BookKind, title: string, note: string, readId: string | null = null): Promise<void> {
  assertWritable();
  const res = await apiFetch(`${API}/api/notes`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, title, note, read_id: readId }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(typeof data.detail === "string" ? data.detail : `API error ${res.status}`);
  }
}

/* ── Did not finish (own shelf only; never on a public or static view) ───── */

export async function fetchDnf(): Promise<DnfBook[]> {
  if (STATIC) return [];
  const res = await apiFetch(`${API}/api/dnf`, { cache: "no-store" });
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return (await res.json()).books;
}

export interface DnfInput {
  year: number;
  month?: number | null;
  progress_pct?: number | null;
  reason?: string | null;
}

async function dnfWrite(method: "POST" | "DELETE", url: string, body?: unknown): Promise<void> {
  assertWritable();
  const res = await apiFetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(typeof data.detail === "string" ? data.detail : `API error ${res.status}`);
  }
}

/** Mark an unrated to-read book did-not-finish (it keeps its prediction). */
export function markDnf(kind: BookKind, title: string, input: DnfInput): Promise<void> {
  return dnfWrite("POST", `${API}/api/dnf`, { kind, title, ...input });
}

/** Move a DNF book back to To-Read. */
export function unmarkDnf(kind: BookKind, title: string): Promise<void> {
  const q = new URLSearchParams({ kind, title });
  return dnfWrite("DELETE", `${API}/api/dnf?${q}`);
}

/* ── Reading dates (manual edit of a book's current read) ─────────────────── */

/** Set the exact start / finish days (ISO YYYY-MM-DD; null clears). Returns the
 *  inclusive reading days when both are set. */
export async function setReadingDates(
  kind: BookKind, title: string, startedOn: string | null, finishedOn: string | null,
): Promise<{ reading_days: number | null }> {
  assertWritable();
  const res = await apiFetch(`${API}/api/reading-dates`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, title, started_on: startedOn, finished_on: finishedOn }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.detail === "string" ? data.detail : `API error ${res.status}`);
  return data;
}

/* ── Reading now (several books at once; own account only) ──────────────── */

export type ReadingNowList = Record<BookKind, { title: string; started_on: string }[]>;

export async function fetchReadingNow(): Promise<ReadingNowList> {
  if (STATIC) return { fiction: [], nonfiction: [] };
  const res = await apiFetch(`${API}/api/reading-now`, { cache: "no-store" });
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

async function readingNowWrite(method: "POST" | "DELETE", kind: BookKind, title: string): Promise<void> {
  assertWritable();
  const q = new URLSearchParams({ kind, title });
  const res = await apiFetch(method === "POST" ? `${API}/api/reading-now` : `${API}/api/reading-now?${q}`, {
    method,
    headers: method === "POST" ? { "Content-Type": "application/json" } : undefined,
    body: method === "POST" ? JSON.stringify({ kind, title }) : undefined,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(typeof data.detail === "string" ? data.detail : `API error ${res.status}`);
  }
}

/** Start reading a to-read book today (it leaves Up Next). */
export const startReading = (kind: BookKind, title: string) => readingNowWrite("POST", kind, title);
/** Stop reading a book (it stays on To-Read). */
export const stopReading = (kind: BookKind, title: string) => readingNowWrite("DELETE", kind, title);

/* ── Page counts (Open Library's median, or the reader's own) ────────────── */

/** Set a book's page count by hand (null clears it, so a lookup refills it). */
export async function setBookPages(kind: BookKind, title: string, pages: number | null): Promise<void> {
  assertWritable();
  const res = await apiFetch(`${API}/api/pages`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, title, pages }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(typeof data.detail === "string" ? data.detail : `API error ${res.status}`);
  }
}

/** Ask the server to look up page counts for books never looked up (runs in
 *  the background there; cheap when nothing is missing). Fire and forget. */
export async function fillPages(): Promise<{ missing: number; running: boolean } | null> {
  if (STATIC) return null;
  const res = await apiFetch(`${API}/api/pages/fill`, { method: "POST" });
  return res.ok ? res.json() : null;
}
