/** Calibration, validation, track record, influence split and engine parameters.
 *  Part of lib/api — import from "@/lib/api", not this file. */
import type {
  CalibrationHealth,
  WalkforwardResult,
  ResearcherComparison,
  TrackRecord,
  EngineValidation,
  EngineParameters,
  InfluenceSplitResponse,
} from "../types";
import { API, STATIC, type ServerToken, apiFetch, assertWritable, getJSON } from "./http";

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
