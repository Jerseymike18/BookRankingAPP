import type {
  CalibrationHealth,
  WalkforwardResult,
  ResearcherComparison,
  DeltaLogResponse,
  BooksResponse,
  BookScoresResponse,
  LookupResult,
  InstantPrediction,
  ResearchResult,
  DiscoverCandidatesResponse,
  GenreRecommendResponse,
  ReadQueueResponse,
  NonfictionReadQueueResponse,
  TiersResponse,
  ReadingStatsResponse,
  ReadingStatusResponse,
  ReadingCheckpoint,
  FinishedCheckpointBook,
  SeriesResponse,
  SeriesTiersResponse,
  TimelineResponse,
  AddSeriesResult,
  BookKind,
  CombinedStatsResponse,
  RepredictHandle,
  RepredictOneReport,
  RepredictPoll,
  TrackRecord,
  EngineValidation,
  EngineParameters,
  InfluenceSplitResponse,
  EffectiveWeights,
  ScoreAnchors,
  Profile,
  PublicProfile,
  ProfileDirectory,
  LibraryExport,
  ImportEnrichResult,
  ImportUploadResult,
  ImportStagingResponse,
  ImportStagingRow,
  ImportStatus,
  ImportCommitResult,
} from "./types";
import { slugify } from "./slug";
import {
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  createSupabaseBrowserClient,
} from "./supabase/client";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

/** Static (backend-free) deployment: read snapshots from /data/*.json instead
 * of hitting the FastAPI server. Set at build time on Vercel. See
 * scripts/export_static_data.py for how the snapshots are produced. */
const STATIC = process.env.NEXT_PUBLIC_STATIC_DATA === "1";

/** Auth is ON only on the hosted multi-tenant build: a live backend (not the
 * static snapshot) AND a configured Supabase project. Local dev and the public
 * static build leave the Supabase env unset → auth off → every request behaves
 * exactly as before (no token attached, no login gate). */
const AUTH_ON = !STATIC && !!SUPABASE_URL && !!SUPABASE_ANON_KEY;

/** A Supabase access token to forward to the backend. On the SERVER it is
 * supplied by the caller — a page reads it from the request cookie via the
 * server-only `lib/supabase/server` and passes it in — so api.ts itself never
 * imports next/headers and stays safe in the client bundle. In the BROWSER it is
 * read here from the cookie-backed client. `undefined` means no token (auth off,
 * a signed-out call, or a global/unauthenticated endpoint). */
export type ServerToken = string | undefined;

/**
 * Thrown when a request was deliberately aborted — the reader pressed Stop.
 *
 * This is NOT an error condition and must never be rendered as one. It exists so
 * a caller can tell "you cancelled this" apart from "this failed", which matters
 * because the two want opposite treatment: a failure is worth reporting and
 * retrying, a cancellation is what was asked for.
 *
 * What it does NOT mean: that the server stopped. Aborting a fetch closes the
 * browser's end of an HTTP request; the handler on the other side runs to
 * completion, and an Anthropic call already in flight is already paid for. The
 * real saving from cancelling is the calls that are never STARTED.
 */
export class RequestCancelled extends Error {
  constructor() {
    super("Cancelled.");
    this.name = "RequestCancelled";
  }
}

export function isCancelled(e: unknown): boolean {
  if (e instanceof RequestCancelled) return true;
  // apiFetch only wraps a rejection from fetch() itself. An abort that lands in
  // the gap between the response arriving and res.json() finishing rejects the
  // body read instead, outside that try — so the raw AbortError has to count too,
  // or a cancel in that window would be reported to the reader as a failure.
  return !!e && typeof e === "object" && (e as { name?: string }).name === "AbortError";
}

/** An abort can surface as a DOMException named AbortError, or (in some engines)
 *  as a bare rejection — so the signal's own state is checked as well. */
function isAbort(e: unknown, signal?: AbortSignal | null): boolean {
  if (signal?.aborted) return true;
  return !!e && typeof e === "object" && (e as { name?: string }).name === "AbortError";
}

/** fetch() for every LIVE-backend call. Attaches the Supabase bearer token —
 * `serverToken` when rendering on the server, otherwise the browser session —
 * and, in the browser, bounces to /login on a 401. In static mode it is never
 * reached (getJSON / assertWritable win first); with auth off it degrades to a
 * plain fetch. */
async function apiFetch(
  input: string,
  init: RequestInit = {},
  serverToken?: ServerToken,
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (AUTH_ON) {
    let token = serverToken;
    if (token === undefined && typeof window !== "undefined") {
      const { data } = await createSupabaseBrowserClient().auth.getSession();
      token = data.session?.access_token;
    }
    if (token) headers.set("Authorization", `Bearer ${token}`);
  }
  let res: Response;
  try {
    res = await fetch(input, { ...init, headers });
  } catch (e) {
    // A deliberate abort rejects here too, and it is NOT a failure — reporting
    // it as one would tell the reader the connection dropped when in fact they
    // pressed Stop. Re-throw it as its own type so callers can tell them apart.
    if (isAbort(e, init.signal)) throw new RequestCancelled();
    // fetch() rejects with a bare "Failed to fetch" for BOTH a genuine
    // connectivity failure AND a response the browser refuses to expose (a
    // server error missing CORS headers looks identical from here). Neither the
    // status nor the message is readable, so say what is actually known instead
    // of surfacing a word that sounds like the network when it often isn't.
    throw new Error(
      "Couldn't reach the server — either the connection dropped or the request " +
      "failed server-side. If it keeps happening, the server log has the detail.",
    );
  }
  if (res.status === 401 && typeof window !== "undefined") {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.assign(`/login?next=${next}`);
  }
  return res;
}

/** Share covers this browser looked up on Open Library with the server's cover
 * cache (POST /api/covers/report). Best-effort and silent: signed-out visitors
 * (public profiles, /try) simply don't report — never a /login bounce, so this
 * deliberately bypasses apiFetch. */
export async function reportCovers(
  items: { title: string; author: string; url: string; v: number }[],
): Promise<void> {
  if (STATIC || items.length === 0) return;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (AUTH_ON) {
    const { data } = await createSupabaseBrowserClient().auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    headers.Authorization = `Bearer ${token}`;
  }
  await fetch(`${API}/api/covers/report`, {
    method: "POST",
    headers,
    body: JSON.stringify({ items }),
  }).catch(() => undefined);
}

/** Invite-gated account creation. Posts to the backend, which validates the one
 * shared invite code and mints a PRE-CONFIRMED Supabase user via the admin API
 * (see signup.py). The invite code + service key never reach the client bundle —
 * they're checked server-side, so the gate can't be bypassed. Plain fetch: the
 * caller isn't signed in yet, and a failure must show inline (no /login bounce). */
export async function signUp(
  email: string,
  password: string,
  inviteCode: string,
): Promise<{ ok: boolean }> {
  const res = await fetch(`${API}/api/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, invite_code: inviteCode }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail ?? `Sign-up failed (${res.status})`);
  return data;
}

/* ── Guest link (hosted app; see guest_link.py) ─────────────────────────────── */

export type GuestLinkState = { enabled: boolean; created_at: number | null; owner_handle: string | null };

/** The owner's guest-link state, or null for everyone else (the route 404s for
 *  anyone but the deployment owner, and everywhere off the hosted app). */
export async function fetchGuestLink(): Promise<GuestLinkState | null> {
  if (STATIC || !AUTH_ON) return null;
  const res = await apiFetch(`${API}/api/guest-link`, { cache: "no-store" });
  if (!res.ok) return null;
  return res.json();
}

/** Make a new guest link (replacing any old one). The token comes back ONCE. */
export async function createGuestLink(): Promise<{ token: string; owner_handle: string | null }> {
  const res = await apiFetch(`${API}/api/guest-link`, { method: "POST" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail ?? `Couldn't make a link (${res.status})`);
  return data;
}

export async function deleteGuestLink(): Promise<void> {
  const res = await apiFetch(`${API}/api/guest-link`, { method: "DELETE" });
  if (!res.ok) throw new Error(`Couldn't turn the link off (${res.status})`);
}

/** Trade a guest-link token for a new guest account's sign-in. Plain fetch: the
 *  visitor isn't signed in, and a failure shows inline (no /login bounce). */
export async function claimGuest(
  token: string,
): Promise<{ email: string; password: string; owner_handle: string | null }> {
  const res = await fetch(`${API}/api/guest/claim`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail ?? `Couldn't open the guest link (${res.status})`);
  return data;
}

/** API path prefix for a library: fiction → /api, nonfiction → /api/nonfiction. */
function base(kind: BookKind = "fiction"): string {
  return `${API}${kind === "nonfiction" ? "/api/nonfiction" : "/api"}`;
}

/** Read one snapshot file from frontend/public/data/. Works in both contexts:
 * server components (build/SSR — no origin available, so read from disk) and
 * the browser (fetch the static asset). The variable specifier + ignore
 * comments keep the Node builtins out of the client bundle. */
async function getJSON<T>(file: string): Promise<T> {
  if (typeof window === "undefined") {
    const fsMod = "node:fs/promises";
    const pathMod = "node:path";
    const fs = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ fsMod);
    const path = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ pathMod);
    const p = path.join(process.cwd(), "public", "data", file);
    return JSON.parse(await fs.readFile(p, "utf8")) as T;
  }
  const res = await fetch(`/data/${file}`);
  if (!res.ok) throw new Error(`Static data ${file}: ${res.status}`);
  return res.json() as Promise<T>;
}

/** Guard for write/compute functions: hard-fails in a read-only static build so
 * a stray mutation call surfaces immediately instead of silently 404ing. */
function assertWritable(): void {
  if (STATIC) throw new Error("Read-only deployment");
}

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
  read_month?: number; // 1-12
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
  read_month?: number; // 1-12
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
): Promise<{ ok: boolean; message: string }> {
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

export async function deleteBook(
  title: string,
  kind: BookKind = "fiction"
): Promise<{ ok: boolean; message: string }> {
  assertWritable();
  const res = await apiFetch(`${base(kind)}/books/${encodeURIComponent(title)}`, {
    method: "DELETE",
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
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

export async function lookupBook(title: string, authorHint?: string): Promise<LookupResult> {
  assertWritable();
  const res = await apiFetch(`${API}/api/lookup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, author_hint: authorHint ?? "" }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

export async function predictInstant(
  title: string,
  author: string,
  genre: string
): Promise<InstantPrediction> {
  assertWritable();
  const params = new URLSearchParams({ title, author, genre });
  const res = await apiFetch(`${API}/api/predict/instant?${params}`, { cache: "no-store" });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** `grounded` upgrades the memory scores with web-review grounding (the "Refine"
 *  path). `force` is the separate no-cache refresh: skip both research-cache layers
 *  and take a genuinely fresh look, overwriting the cached entry for this one book.
 *  They compose — a forced grounded call re-researches the 8 memory-sourced
 *  components and re-applies grounding to the other 6. */
export async function predictResearch(
  title: string,
  author: string,
  genre?: string,
  grounded = false,
  force = false,
  signal?: AbortSignal
): Promise<ResearchResult> {
  assertWritable();
  const res = await apiFetch(`${API}/api/predict/research`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, author, genre: genre ?? null, grounded, force }),
    signal,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** Public, UNAUTHENTICATED flagship-prediction demo (see app/try). Plain fetch —
 *  no Supabase token, no assertWritable() — hitting the read-only /api/demo/predict
 *  endpoint, which is tenant-fixed to the showcase library. A 429 (overall per-IP
 *  throttle) or 5xx surfaces as a thrown Error; an out-of-budget uncached book comes
 *  back as a normal 200 with available:false (NOT an error). */
export async function demoPredict(
  title: string,
  author: string,
  genre?: string
): Promise<import("./types").DemoPrediction> {
  const res = await fetch(`${API}/api/demo/predict`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, author, genre: genre ?? null }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      res.status === 429
        ? "You're going a little fast — give it a few seconds and try again."
        : data.detail ?? `Something went wrong (error ${res.status}).`
    );
  }
  return data;
}

export async function predictNonfiction(
  title: string,
  author: string,
  genre?: string,
  force = false,
  signal?: AbortSignal
): Promise<import("./types").NonfictionPrediction> {
  assertWritable();
  const res = await apiFetch(`${base("nonfiction")}/predict/research`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, author, genre: genre ?? null, force }),
    signal,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

export async function discoverNonfictionCandidates(
  request: string,
  n?: number,
  signal?: AbortSignal
): Promise<import("./types").NonfictionDiscoverResponse> {
  assertWritable();
  const res = await apiFetch(`${base("nonfiction")}/discover/candidates`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ request, n: n ?? null }),
    signal,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

export async function discoverCandidates(
  request: string,
  maxCandidates?: number,
  signal?: AbortSignal
): Promise<DiscoverCandidatesResponse> {
  assertWritable();
  const res = await apiFetch(`${API}/api/discover/candidates`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      request,
      max_candidates: maxCandidates ?? null,
    }),
    signal,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

export async function recommendGenres(
  focus?: string,
  signal?: AbortSignal
): Promise<GenreRecommendResponse> {
  assertWritable();
  const res = await apiFetch(`${API}/api/discover/genres`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ focus: focus?.trim() || null }),
    signal,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

export async function fetchQueue(token?: ServerToken): Promise<string[]> {
  if (STATIC) return (await getJSON<{ titles: string[] }>("fiction/queue.json")).titles;
  const res = await apiFetch(`${API}/api/queue`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  const data = await res.json();
  return data.titles;
}

export async function saveQueue(titles: string[]): Promise<{ ok: boolean; message: string }> {
  assertWritable();
  const res = await apiFetch(`${API}/api/queue`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ titles }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** Tier-banded books. `allYears` (fiction, and only without `year`) asks the backend
 *  to include a `by_year` map in the SAME response — tier bands are per-year cohorts,
 *  so the Tier List page needs one payload per year and could otherwise only learn
 *  WHICH years exist from this response, making the per-year fetches a second,
 *  dependent round trip. Ignored in static mode, where the per-year snapshots are
 *  local files and a second read costs nothing. */
export async function fetchTiers(
  year?: number,
  kind: BookKind = "fiction",
  token?: ServerToken,
  allYears = false,
): Promise<TiersResponse> {
  if (STATIC) {
    // Nonfiction has no year_read (endpoint ignores the param), so it always
    // maps to the single file; fiction has a snapshot per year read.
    if (kind === "fiction" && year != null) return getJSON<TiersResponse>(`fiction/tiers-${year}.json`);
    return getJSON<TiersResponse>(`${kind}/tiers.json`);
  }
  const qs =
    kind === "fiction" && year != null ? `?year=${year}`
    : kind === "fiction" && allYears ? "?years=all"
    : "";
  const res = await apiFetch(`${base(kind)}/tiers${qs}`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** The fiction TBR list. `withBlurbs: false` drops the per-row blurb paragraph —
 *  ~40% of the response on a large TBR, and only ever rendered inside an expanded
 *  card — so the read-queue page fetches the list lean and pulls one blurb on
 *  expand via fetchRecommendationBlurb(). Static mode always carries them inline
 *  (there is no backend to lazy-fetch from), which is why the card keys its lazy
 *  load on `blurb === undefined` rather than on a mode flag. */
export async function fetchReadQueue(
  token?: ServerToken,
  withBlurbs = true,
): Promise<ReadQueueResponse> {
  if (STATIC) return getJSON<ReadQueueResponse>("fiction/read-queue.json");
  const qs = withBlurbs ? "" : "?blurbs=0";
  const res = await apiFetch(`${API}/api/read-queue${qs}`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** One recommendation's stored blurb, fetched on card expand. Returns "" when the
 *  row has no blurb yet (so the card can offer to generate one) and throws only on
 *  a real failure. */
export async function fetchRecommendationBlurb(title: string): Promise<string> {
  const res = await apiFetch(
    `${API}/api/recommendations/${encodeURIComponent(title)}/blurb`,
    { cache: "no-store" },
  );
  if (!res.ok) throw new Error(`API error ${res.status}`);
  const data = await res.json();
  return typeof data.blurb === "string" ? data.blurb : "";
}

// ── Nonfiction TBR (recommendations) ──
export interface SaveNonfictionRecPayload {
  title: string;
  author?: string;
  genre?: string;
  scores: Record<string, number>;
  series?: string;
  series_number?: number;
  words?: number;
  blurb?: string;
  keywords?: string;
}

/** A save's answer: the full blurb written at save time (and, for fiction, the
 *  series it resolved), so the Predict page can show it straight away. */
export interface SavedRecommendation {
  ok: boolean;
  message: string;
  blurb?: string;
  keywords?: string;
  series?: string;
  series_number?: number | null;
}

export async function saveNonfictionRecommendation(
  payload: SaveNonfictionRecPayload,
  signal?: AbortSignal
): Promise<SavedRecommendation> {
  assertWritable();
  const res = await apiFetch(`${base("nonfiction")}/recommendations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

export async function deleteNonfictionRecommendation(
  title: string
): Promise<{ ok: boolean; message: string }> {
  assertWritable();
  const res = await apiFetch(`${base("nonfiction")}/recommendations/${encodeURIComponent(title)}`, {
    method: "DELETE",
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

export async function setNonfictionDone(
  title: string,
  done = true
): Promise<{ ok: boolean; message: string }> {
  assertWritable();
  const res = await apiFetch(`${base("nonfiction")}/recommendations/${encodeURIComponent(title)}/done`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ done }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

// ── Nonfiction read-queue (TBR browse + ordered queue) ──
export async function fetchNonfictionReadQueue(token?: ServerToken): Promise<NonfictionReadQueueResponse> {
  if (STATIC) return getJSON<NonfictionReadQueueResponse>("nonfiction/read-queue.json");
  const res = await apiFetch(`${base("nonfiction")}/read-queue`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

export async function fetchNonfictionQueue(token?: ServerToken): Promise<string[]> {
  if (STATIC) return (await getJSON<{ titles: string[] }>("nonfiction/queue.json")).titles;
  const res = await apiFetch(`${base("nonfiction")}/queue`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return (await res.json()).titles;
}

export async function saveNonfictionQueue(titles: string[]): Promise<{ ok: boolean; message: string }> {
  assertWritable();
  const res = await apiFetch(`${base("nonfiction")}/queue`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ titles }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** How many books the reader has read on a shelf (null if it can't be had) —
 *  only used to pick which shelf a page opens on. */
export async function readCount(kind: BookKind, token?: ServerToken): Promise<number | null> {
  return fetchReadingStats(kind, token).then((r) => r.summary.total_books).catch(() => null);
}

export async function fetchReadingStats(kind: BookKind = "fiction", token?: ServerToken): Promise<ReadingStatsResponse> {
  if (STATIC) return getJSON<ReadingStatsResponse>(`${kind}/reading-stats.json`);
  const res = await apiFetch(`${base(kind)}/reading/stats`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

export async function fetchReadingStatus(kind: BookKind = "fiction", token?: ServerToken): Promise<ReadingStatusResponse> {
  if (STATIC) return getJSON<ReadingStatusResponse>(`${kind}/reading-status.json`);
  const res = await apiFetch(`${base(kind)}/reading/status`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

export async function setYearRead(
  title: string,
  year: number,
  kind: BookKind = "fiction"
): Promise<{ ok: boolean; message: string }> {
  assertWritable();
  const res = await apiFetch(`${base(kind)}/reading/set-year`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, year }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

export async function fetchSeries(kind: BookKind = "fiction", token?: ServerToken): Promise<SeriesResponse> {
  if (STATIC) return getJSON<SeriesResponse>(`${kind}/series.json`);
  const res = await apiFetch(`${base(kind)}/series`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

export async function fetchSeriesTiers(kind: BookKind = "fiction", token?: ServerToken): Promise<SeriesTiersResponse> {
  if (STATIC) return getJSON<SeriesTiersResponse>(`${kind}/series-tiers.json`);
  const res = await apiFetch(`${base(kind)}/series/tiers`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** Mark a series finished (or ongoing again). Only a finished series gets a
 *  Finale term in its score — an ongoing one is never charged for an ending it
 *  hasn't written yet. Fiction only; nonfiction series have no quality terms. */
export async function setSeriesComplete(
  series: string,
  complete: boolean
): Promise<{ ok: boolean; series: string; complete: boolean }> {
  assertWritable();
  const res = await apiFetch(
    `${API}/api/series/${encodeURIComponent(series)}/complete`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ complete }),
    }
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

export async function fetchTimeline(kind: BookKind = "fiction", token?: ServerToken): Promise<TimelineResponse> {
  if (STATIC) return getJSON<TimelineResponse>(`${kind}/timeline.json`);
  const res = await apiFetch(`${base(kind)}/timeline`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

export async function generateRecommendationMeta(
  title: string,
  author: string,
  genre: string
): Promise<{ ok: boolean; blurb: string; keywords: string }> {
  assertWritable();
  const res = await apiFetch(`${API}/api/recommendations/generate-meta`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, author, genre }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** Re-predict ONE unread book against the library as it stands now. Slow (a live
 *  grounded research call) the first time a book is grounded; near-instant once
 *  its research is cached — so the caller must not impose a short timeout. */
export async function repredictRecommendation(
  title: string,
  signal?: AbortSignal
): Promise<{ ok: boolean; report: RepredictOneReport }> {
  assertWritable();
  const res = await apiFetch(
    `${API}/api/recommendations/${encodeURIComponent(title)}/repredict`,
    { method: "POST", signal }
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** Re-predict ONE unread NONFICTION book. Unlike the fiction call, this ALWAYS
 *  spends an LLM call: nonfiction has no correction layer, so the cached path
 *  would return an identical vector and the only real re-prediction is a fresh
 *  research call. Always slow; never free. */
export async function repredictNonfictionRecommendation(
  title: string,
  signal?: AbortSignal
): Promise<{ ok: boolean; report: RepredictOneReport }> {
  assertWritable();
  const res = await apiFetch(
    `${API}/api/nonfiction/recommendations/${encodeURIComponent(title)}/repredict`,
    { method: "POST", signal }
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

export async function deleteRecommendation(title: string): Promise<{ ok: boolean; message: string }> {
  assertWritable();
  const res = await apiFetch(`${API}/api/recommendations/${encodeURIComponent(title)}`, {
    method: "DELETE",
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

export async function addSeriesToQueue(seriesName: string): Promise<AddSeriesResult> {
  assertWritable();
  const res = await apiFetch(`${API}/api/queue/add-series`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ series_name: seriesName }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

export async function fetchCalibrationHealth(token?: ServerToken): Promise<CalibrationHealth> {
  if (STATIC) return getJSON<CalibrationHealth>("calibration-health.json");
  const res = await apiFetch(`${API}/api/calibration/health`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** Honest walk-forward validation: each book predicted by an engine fit only on
 * the books read before it (read order from read_seq / year+month; burn-in
 * skips the first few). Slow (~n engine refits) — user-triggered only. */
export async function runWalkforwardValidation(): Promise<WalkforwardResult> {
  assertWritable();
  const res = await apiFetch(`${API}/api/calibration/walkforward`, { method: "POST" });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** Last memory-vs-web-grounded comparison, or null if none has been run. */
export async function fetchResearcherComparison(): Promise<ResearcherComparison | null> {
  // The snapshot holds either the comparison object or JSON null (no run yet).
  if (STATIC) return getJSON<ResearcherComparison | null>("calibration-researcher-comparison.json");
  const res = await apiFetch(`${API}/api/calibration/researcher-comparison`, { cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** Personal Track Record — the reader's own predicted-vs-actual history from
 * their delta_log. 404s (and returns null) when they have fewer than the
 * builder's minimum finished predictions; the client renders an empty state. */
export async function fetchTrackRecord(token?: ServerToken): Promise<TrackRecord | null> {
  if (STATIC) return getJSON<TrackRecord | null>("track-record.json");
  const res = await apiFetch(`${API}/api/track-record`, { cache: "no-store" }, token);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** Engine-wide walk-forward validation (reference library). Feeds the
 * Methodology page's "Does it actually work?" section. Null when the
 * validation/ artifacts haven't been generated yet. */
export async function fetchEngineValidation(token?: ServerToken): Promise<EngineValidation | null> {
  if (STATIC) return getJSON<EngineValidation | null>("engine-validation.json");
  const res = await apiFetch(`${API}/api/engine-validation`, { cache: "no-store" }, token);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** How much of the reader's predictions comes from the reviews vs their taste.
 * "computing" while the first measurement runs server-side — poll again. */
export async function fetchInfluenceSplit(token?: ServerToken): Promise<InfluenceSplitResponse> {
  if (STATIC) return getJSON<InfluenceSplitResponse>("influence-split.json");
  const res = await apiFetch(`${API}/api/influence-split`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** Live engine parameters for the public "How the Engine Works" page — schema,
 * weights, shrinkage/interval/model constants, all read from committed data. */
export async function fetchEngineParameters(token?: ServerToken): Promise<EngineParameters> {
  if (STATIC) return getJSON<EngineParameters>("engine-parameters.json");
  const res = await apiFetch(`${API}/api/engine-parameters`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/* ── Genre / component weights (per-tenant tailoring; fiction + nonfiction) ── */

/** The caller's effective genre + component weights (global defaults overlaid
 *  with their overrides) for one track. Live-backend only — the read-only static
 *  build never reaches here (the page is gated off). */
export async function fetchWeights(
  kind: BookKind = "fiction",
  token?: ServerToken
): Promise<EffectiveWeights> {
  if (STATIC) throw new Error("Read-only deployment");
  const res = await apiFetch(`${base(kind)}/weights`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** Override the category weights for one genre. Values are relative; the server
 *  normalizes them to sum 1.0 and rebuilds the caller's ranking engine. */
export async function setGenreWeights(
  genre: string,
  weights: Record<string, number>,
  kind: BookKind = "fiction"
): Promise<{ ok: boolean }> {
  assertWritable();
  const res = await apiFetch(`${base(kind)}/weights/genre/${encodeURIComponent(genre)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ weights }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** Override one (genre, category)'s within-category component weights. Must send
 *  exactly that category's components; normalized to sum 1.0 server-side. */
export async function setComponentWeights(
  genre: string,
  category: string,
  weights: Record<string, number>,
  kind: BookKind = "fiction"
): Promise<{ ok: boolean }> {
  assertWritable();
  const res = await apiFetch(
    `${base(kind)}/weights/component/${encodeURIComponent(genre)}/${encodeURIComponent(category)}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ weights }),
    }
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** Revert weight overrides to defaults. Scope: whole account (no scope), one genre
 *  ({genre}), or one component split ({genre, category}). */
export async function resetWeights(
  scope?: { genre?: string; category?: string },
  kind: BookKind = "fiction"
): Promise<{ ok: boolean }> {
  assertWritable();
  const res = await apiFetch(`${base(kind)}/weights/reset`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(scope ?? {}),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** Create a new PRIVATE genre (name + relative category weights, normalized
 *  server-side). It becomes selectable when adding books and rankable. */
export async function addGenre(
  name: string,
  weights: Record<string, number>,
  kind: BookKind = "fiction"
): Promise<{ ok: boolean }> {
  assertWritable();
  const res = await apiFetch(`${base(kind)}/weights/genre`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, weights }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** Delete one of the caller's private genres (blocked server-side if any of their
 *  books/predictions still use it). */
export async function deleteGenre(
  genre: string,
  kind: BookKind = "fiction"
): Promise<{ ok: boolean }> {
  assertWritable();
  const res = await apiFetch(`${base(kind)}/weights/genre/${encodeURIComponent(genre)}`, {
    method: "DELETE",
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/* ── Score anchors (the reader's prose→number rating scale) ──────────────────
 * Grounded research turns what reviewers SAY about a book into 0-10 component
 * scores through a fixed sentiment table. These let a reader set their own
 * number for each band; the backend applies them to the raw research vector
 * before the engine's corrections. Live-backend only (the read-only static
 * build has no per-user identity), same as the weights editor. */

/** The caller's effective rating scale: every sentiment band with its canonical
 *  default and their value, plus whether they've changed anything. */
export async function fetchScoreAnchors(token?: ServerToken): Promise<ScoreAnchors> {
  if (STATIC) throw new Error("Read-only deployment");
  const res = await apiFetch(`${API}/api/score-anchors`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** Save the caller's rating scale. Send EVERY band, each 0-10 and nondecreasing
 *  from the weakest band to the best — the server rejects a partial or inverted
 *  table (an inversion would reorder books rather than re-price them). */
export async function setScoreAnchors(
  anchors: Record<string, number>
): Promise<{ ok: boolean }> {
  assertWritable();
  const res = await apiFetch(`${API}/api/score-anchors`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ anchors }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** Revert the caller to the canonical anchors (the identity remap). */
export async function resetScoreAnchors(): Promise<{ ok: boolean }> {
  assertWritable();
  const res = await apiFetch(`${API}/api/score-anchors/reset`, { method: "POST" });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

export async function fetchStats(token?: ServerToken): Promise<CombinedStatsResponse> {
  if (STATIC) return getJSON<CombinedStatsResponse>("stats.json");
  const res = await apiFetch(`${API}/api/stats`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

export async function fetchDeltaLog(): Promise<DeltaLogResponse> {
  if (STATIC) return getJSON<DeltaLogResponse>("delta-log.json");
  const res = await apiFetch(`${API}/api/delta-log`, { cache: "no-store" });
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/* ── Public profiles (opt-in cross-user browse) ──────────────────────────────
 * Hosted-app-only: these hit the live backend and have no static snapshot, so in
 * a STATIC build they throw rather than silently 404. `handle`-scoped reads carry
 * the viewer's token and surface a 404 (private/missing profile) as "not-found".
 */

/** A "profile not found" sentinel so callers (server pages) can map it to Next's
 * notFound() instead of a 500. */
export const PROFILE_NOT_FOUND = "profile-not-found";

/** The caller's OWN profile (settings). Returns null when they haven't claimed a
 * handle yet (the backend returns JSON null). */
export async function fetchMyProfile(token?: ServerToken): Promise<Profile | null> {
  if (STATIC) throw new Error("Profiles are unavailable on the static build");
  const res = await apiFetch(`${API}/api/profile/me`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** Claim/update the caller's public profile (handle + display name + visibility).
 * A bad or already-taken handle surfaces the backend's 400 detail. */
export async function saveMyProfile(payload: {
  handle: string;
  display_name?: string | null;
  is_public: boolean;
}): Promise<Profile> {
  assertWritable();
  const res = await apiFetch(`${API}/api/profile/me`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** The public directory — every opt-in-public profile with book counts. */
export async function fetchProfileDirectory(token?: ServerToken): Promise<ProfileDirectory> {
  if (STATIC) throw new Error("Profiles are unavailable on the static build");
  const res = await apiFetch(`${API}/api/profiles/directory`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** One public profile's header (identity + library sizes). Throws
 * PROFILE_NOT_FOUND on a missing/private handle. */
export async function fetchUserProfile(handle: string, token?: ServerToken): Promise<PublicProfile> {
  if (STATIC) throw new Error("Profiles are unavailable on the static build");
  const res = await apiFetch(`${API}/api/users/${encodeURIComponent(handle)}`, { cache: "no-store" }, token);
  if (res.status === 404) throw new Error(PROFILE_NOT_FOUND);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** A public profile's rankings (same shape as the owner's own /books). */
export async function fetchUserBooks(handle: string, kind: BookKind, token?: ServerToken): Promise<BooksResponse> {
  const res = await apiFetch(
    `${API}/api/users/${encodeURIComponent(handle)}/books?kind=${kind}`, { cache: "no-store" }, token);
  if (res.status === 404) throw new Error(PROFILE_NOT_FOUND);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** A public profile's tier list for one track (fiction takes an optional year). */
export async function fetchUserTiers(
  handle: string, kind: BookKind, year?: number, token?: ServerToken,
): Promise<TiersResponse> {
  const q = new URLSearchParams({ kind });
  if (kind === "fiction" && year != null) q.set("year", String(year));
  const res = await apiFetch(
    `${API}/api/users/${encodeURIComponent(handle)}/tiers?${q}`, { cache: "no-store" }, token);
  if (res.status === 404) throw new Error(PROFILE_NOT_FOUND);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** A public profile's fiction to-read queue (predictions included). */
export async function fetchUserReadQueue(handle: string, token?: ServerToken): Promise<ReadQueueResponse> {
  const res = await apiFetch(
    `${API}/api/users/${encodeURIComponent(handle)}/read-queue?kind=fiction`, { cache: "no-store" }, token);
  if (res.status === 404) throw new Error(PROFILE_NOT_FOUND);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** A public profile's nonfiction to-read queue. */
export async function fetchUserNonfictionReadQueue(
  handle: string, token?: ServerToken,
): Promise<NonfictionReadQueueResponse> {
  const res = await apiFetch(
    `${API}/api/users/${encodeURIComponent(handle)}/read-queue?kind=nonfiction`, { cache: "no-store" }, token);
  if (res.status === 404) throw new Error(PROFILE_NOT_FOUND);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** A public profile's combined fiction+nonfiction stats (also carries the
 * cross-type combined_ranking the Rankings 'All' toggle needs). */
export async function fetchUserStats(handle: string, token?: ServerToken): Promise<CombinedStatsResponse> {
  const res = await apiFetch(
    `${API}/api/users/${encodeURIComponent(handle)}/stats`, { cache: "no-store" }, token);
  if (res.status === 404) throw new Error(PROFILE_NOT_FOUND);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/* ── Library export (Goodreads / StoryGraph) ──────────────────────────────
 * A read, not a write: the backend builds the CSV and persists nothing, so
 * these deliberately do NOT call assertWritable() — a reader on a read-only
 * deployment is exactly the one most likely to want their data out. They are
 * still live-backend only: the static snapshot has no per-reader export, and
 * throwing here beats silently handing back a 404 page as a .csv file.
 */

/** The CALLER's own library as an importable CSV, with the summary of what it
 * contains. */
export async function fetchMyLibraryExport(token?: ServerToken): Promise<LibraryExport> {
  if (STATIC) throw new Error("Library export is unavailable on the static build");
  const res = await apiFetch(`${API}/api/export/library`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** A PUBLIC profile's library as an importable CSV. 404 (missing OR private)
 * surfaces as the same not-found sentinel every other cross-user read uses. */
export async function fetchUserLibraryExport(
  handle: string, token?: ServerToken,
): Promise<LibraryExport> {
  if (STATIC) throw new Error("Library export is unavailable on the static build");
  const res = await apiFetch(
    `${API}/api/users/${encodeURIComponent(handle)}/export/library`,
    { cache: "no-store" }, token);
  if (res.status === 404) throw new Error(PROFILE_NOT_FOUND);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

export async function saveRecommendation(payload: {
  title: string;
  genre: string;
  author: string;
  scores: Record<string, number>;
  words?: number | null;
  blurb?: string;
  keywords?: string;
  series?: string;
  series_number?: number;
}, signal?: AbortSignal): Promise<SavedRecommendation> {
  assertWritable();
  const res = await apiFetch(`${API}/api/recommendations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/* ── Goodreads import (onboarding) ────────────────────────────────────────── */

/** Upload a Goodreads library-export CSV (read client-side as text). Parses +
 * stages the rows and kicks the background kind/genre classifier. */
export async function importGoodreads(
  csvText: string,
  filename?: string,
): Promise<ImportUploadResult> {
  assertWritable();
  const res = await apiFetch(`${API}/api/import/goodreads`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ csv_text: csvText, filename }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** The caller's staging rows (review buffer + read-shelf backlog). */
export async function fetchImportStaging(batchId?: string): Promise<ImportStagingResponse> {
  const q = batchId ? `?batch_id=${encodeURIComponent(batchId)}` : "";
  const res = await apiFetch(`${API}/api/import/staging${q}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** Schedule a classification pass over the staging rows still marked `pending`. The
 *  upload schedules one, but it is capped and dies with its worker, so a large
 *  library (or a redeploy landing mid-run) leaves rows unclassified with nothing to
 *  finish them. Returns immediately — the pass runs in the background and progress
 *  comes from the same `fetchImportStatus` poll. Only touches pending rows, so it
 *  converges rather than redoing work. */
export async function rerunImportEnrichment(batchId?: string): Promise<ImportEnrichResult> {
  assertWritable();
  const q = batchId ? `?batch_id=${encodeURIComponent(batchId)}` : "";
  const res = await apiFetch(`${API}/api/import/enrich${q}`, { method: "POST" });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** Cheap progress counts for polling while background enrichment runs. */
export async function fetchImportStatus(batchId?: string): Promise<ImportStatus> {
  const q = batchId ? `?batch_id=${encodeURIComponent(batchId)}` : "";
  const res = await apiFetch(`${API}/api/import/status${q}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

/** Apply a review edit to one staging row (only the given fields change). */
export async function updateImportStagingRow(
  id: string,
  patch: Partial<Pick<ImportStagingRow,
    "kind" | "title" | "author" | "genre" | "series" | "series_number" |
    "words" | "year_read" | "read_month" | "state">>,
): Promise<ImportStagingRow> {
  assertWritable();
  const res = await apiFetch(`${API}/api/import/staging/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** Drop one staging row (discard a book from the import). */
export async function deleteImportStagingRow(id: string): Promise<{ ok: boolean }> {
  assertWritable();
  const res = await apiFetch(`${API}/api/import/staging/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** Fan reviewed rows into the library: to-read + currently-reading become
 * recommendations; read rows stay as the ranking backlog. */
export async function commitImport(
  batchId?: string,
  ids?: string[],
): Promise<ImportCommitResult> {
  assertWritable();
  const res = await apiFetch(`${API}/api/import/commit`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ batch_id: batchId, ids }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** Discard an entire import batch. */
export async function deleteImportBatch(
  batchId: string,
): Promise<{ ok: boolean; deleted: number }> {
  assertWritable();
  const res = await apiFetch(`${API}/api/import/batch/${encodeURIComponent(batchId)}`, {
    method: "DELETE",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}
