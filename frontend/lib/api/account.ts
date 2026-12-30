/** Covers report, sign-up, guest link, public profiles, library export and library import.
 *  Part of lib/api — import from "@/lib/api", not this file. */
import type {
  TogetherPick,
  BooksResponse,
  ReadQueueResponse,
  NonfictionReadQueueResponse,
  TiersResponse,
  BookKind,
  CombinedStatsResponse,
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
} from "../types";
import { createSupabaseBrowserClient } from "../supabase/client";
import { API, AUTH_ON, STATIC, type ServerToken, apiFetch, assertWritable } from "./http";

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

/* ── Delete my account (hosted app; see account_deletion.py) ────────────────── */

/** What deleting this account asks for: the reader's password, or, for a guest-link
 *  visitor who never saw one, the word DELETE. */
export type DeleteConfirm = "password" | "word";

/** Null where there is no account to delete (local, the showcase, the owner). */
export async function fetchDeleteConfirm(): Promise<DeleteConfirm | null> {
  if (STATIC || !AUTH_ON) return null;
  const res = await apiFetch(`${API}/api/account`, { cache: "no-store" });
  if (!res.ok) return null;
  return (await res.json()).confirm;
}

/** Erase the caller's account and everything in it, for good. */
export async function deleteAccount(kind: DeleteConfirm, typed: string): Promise<void> {
  assertWritable();
  const res = await apiFetch(`${API}/api/account/delete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(kind === "word" ? { confirm: typed } : { password: typed }),
  });
  if (res.ok) return;
  const data = await res.json().catch(() => ({}));
  throw new Error(data.detail ?? `Couldn’t delete your account (${res.status})`);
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

/** "What should we read?": books for you and one public reader (browser only; the
 *  Match tab asks when it opens). */
export async function fetchReadTogether(handle: string): Promise<TogetherPick[]> {
  const res = await apiFetch(`${API}/api/users/${encodeURIComponent(handle)}/together`, { cache: "no-store" });
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return (await res.json()).picks;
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

/* ── Library import (onboarding): Goodreads or StoryGraph ─────────────────── */

/** Upload a Goodreads or StoryGraph library-export CSV (read client-side as text).
 * The server tells which from the header row, parses + stages the rows and kicks the
 * background kind/genre classifier. (The path predates StoryGraph support.) */
export async function importLibraryCsv(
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
 * recommendations; did-not-finish go to the DNF shelf; read rows stay as the
 * ranking backlog. */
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
