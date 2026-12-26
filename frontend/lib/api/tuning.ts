/** Genre / component weights and rating-scale anchors.
 *  Part of lib/api — import from "@/lib/api", not this file. */
import type {
  BookKind,
  EffectiveWeights,
  ScoreAnchors,
} from "../types";
import { API, STATIC, type ServerToken, apiFetch, assertWritable, base } from "./http";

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
 *  server-side; component splits too when given, else equal). It becomes
 *  selectable when adding books and rankable. */
export async function addGenre(
  name: string,
  weights: Record<string, number>,
  kind: BookKind = "fiction",
  components?: Record<string, Record<string, number>>
): Promise<{ ok: boolean }> {
  assertWritable();
  const res = await apiFetch(`${base(kind)}/weights/genre`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, weights, components }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail ?? `API error ${res.status}`);
  return data;
}

/** Rename one of the caller's private genres; its books and weights follow. */
export async function renameGenre(
  genre: string,
  name: string,
  kind: BookKind = "fiction"
): Promise<{ ok: boolean }> {
  assertWritable();
  const res = await apiFetch(`${base(kind)}/weights/genre/${encodeURIComponent(genre)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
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
