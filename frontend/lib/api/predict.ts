/** Lookup, prediction, Discover and Genre Prediction calls.
 *  Part of lib/api — import from "@/lib/api", not this file. */
import type {
  LookupResult,
  InstantPrediction,
  ResearchResult,
  DiscoverCandidatesResponse,
  GenreRecommendResponse,
} from "../types";
import { API, apiFetch, assertWritable, base } from "./http";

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
): Promise<import("../types").DemoPrediction> {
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
): Promise<import("../types").NonfictionPrediction> {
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
  signal?: AbortSignal,
  series = false,
): Promise<import("../types").NonfictionDiscoverResponse> {
  assertWritable();
  const res = await apiFetch(`${base("nonfiction")}/discover/candidates`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ request, n: n ?? null, series }),
    signal,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

export async function discoverCandidates(
  request: string,
  maxCandidates?: number,
  signal?: AbortSignal,
  /** The reader chose "A series": a name that is also a book means the series. */
  series = false,
): Promise<DiscoverCandidatesResponse> {
  assertWritable();
  const res = await apiFetch(`${API}/api/discover/candidates`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      request,
      max_candidates: maxCandidates ?? null,
      series,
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
