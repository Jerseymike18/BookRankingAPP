/** To-Read, Up Next, tiers, reading stats, series, timeline, delta log and saved recommendations.
 *  Part of lib/api — import from "@/lib/api", not this file. */
import type {
  DeltaLogResponse,
  ReadQueueResponse,
  RecommendationDetail,
  NonfictionReadQueueResponse,
  TiersResponse,
  ReadingStatsResponse,
  ReadingStatusResponse,
  SeriesResponse,
  SeriesTiersResponse,
  TimelineResponse,
  AddSeriesResult,
  BookKind,
  CombinedStatsResponse,
  RepredictOneReport,
} from "../types";
import { leanRecommendation } from "../lean-recommendation";
import { API, STATIC, type ServerToken, apiFetch, assertWritable, base, getJSON } from "./http";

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

/** The fiction TBR list, always LEAN: no `blurb` or `why`, which only an opened book
 *  shows and which were two thirds of this payload on a large TBR. An opened book pulls
 *  its own through fetchRecommendationDetail(). The public-profile list
 *  (fetchUserReadQueue) still carries both inline, which is why the card keys its lazy
 *  load on `blurb === undefined` rather than on a mode flag. */
export async function fetchReadQueue(token?: ServerToken): Promise<ReadQueueResponse> {
  if (STATIC) {
    const full = await getJSON<ReadQueueResponse>(STATIC_READ_QUEUE);
    return { ...full, recommendations: full.recommendations.map(leanRecommendation) };
  }
  const res = await apiFetch(`${API}/api/read-queue?lean=1`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

const STATIC_READ_QUEUE = "fiction/read-queue.json";

/** The snapshot's full list, read once per page load: it never changes under a page. */
let staticFull: Promise<ReadQueueResponse> | null = null;

/** What an opened To-Read book shows beyond its list row. `blurb` is "" when the book has
 *  none yet (so the card can offer to generate one). Throws only on a real failure. */
export async function fetchRecommendationDetail(title: string): Promise<RecommendationDetail> {
  if (STATIC) {
    staticFull ??= getJSON<ReadQueueResponse>(STATIC_READ_QUEUE);
    const full = await staticFull.catch((e) => { staticFull = null; throw e; });
    const rec = full.recommendations.find((r) => r.title === title);
    return { blurb: rec?.blurb ?? "", why: rec?.why };
  }
  const res = await apiFetch(
    `${API}/api/recommendations/${encodeURIComponent(title)}/detail`,
    { cache: "no-store" },
  );
  if (!res.ok) throw new Error(`API error ${res.status}`);
  const data = await res.json();
  return { blurb: typeof data.blurb === "string" ? data.blurb : "", why: data.why ?? undefined };
}

// ── Nonfiction TBR (recommendations) ──
export interface SaveNonfictionRecPayload {
  save_id?: string;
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

export async function followReview(id: string, signal: AbortSignal): Promise<string> {
  for (let attempt = 0; attempt < 90; attempt++) {
    await new Promise(resolve => setTimeout(resolve, attempt < 5 ? 1000 : 5000));
    if (signal.aborted) break;
    const res = await apiFetch(`${API}/api/prediction-reviews/${id}`, { signal, cache: "no-store" });
    if (!res.ok) break;
    const { status, wa } = await res.json();
    if (status === "queued") continue;
    if (status === "updated" && typeof wa === "number") return `review score ${wa.toFixed(2)} on To-Read`;
    if (status === "unchanged") return "reviews checked, score unchanged";
    if (status === "skipped") return "review update skipped";
    break;
  }
  return "review status unavailable";
}

export interface SavedRecommendation {
  review_id?: string | null;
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
  title: string, saveId?: string
): Promise<{ ok: boolean; message: string }> {
  assertWritable();
  const res = await apiFetch(`${base("nonfiction")}/recommendations/${encodeURIComponent(title)}${saveId ? "?save_id=" + encodeURIComponent(saveId) : ""}`, {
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

export async function deleteRecommendation(title: string, saveId?: string): Promise<{ ok: boolean; message: string }> {
  assertWritable();
  const res = await apiFetch(`${API}/api/recommendations/${encodeURIComponent(title)}${saveId ? "?save_id=" + encodeURIComponent(saveId) : ""}`, {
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

export async function fetchStats(token?: ServerToken): Promise<CombinedStatsResponse> {
  if (STATIC) return getJSON<CombinedStatsResponse>("stats.json");
  const res = await apiFetch(`${API}/api/stats`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

export async function fetchDeltaLog(token?: ServerToken): Promise<DeltaLogResponse> {
  if (STATIC) return getJSON<DeltaLogResponse>("delta-log.json");
  const res = await apiFetch(`${API}/api/delta-log`, { cache: "no-store" }, token);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

export async function saveRecommendation(payload: {
  save_id?: string;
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

export async function appendToQueue(title: string, kind: BookKind): Promise<number> {
  assertWritable();
  const res = await apiFetch(`${API}/api/queue/append`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, nonfiction: kind === "nonfiction" }),
  });
  if (!res.ok) throw new Error("Could not confirm queue position");
  return (await res.json()).position;
}
