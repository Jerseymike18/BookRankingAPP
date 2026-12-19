import type { DeltaLogEntry } from "./types";

export function forecastLabel(entry: DeltaLogEntry) {
  switch (entry.forecast_source) {
    case "live": return "Forecast at finish";
    case "workbook": return "Historical workbook forecast";
    case "reconstructed": return "Later reconstruction";
    default: return "Recorded forecast";
  }
}

export function ratingGap(row: DeltaLogEntry) {
  return row.act_wa == null || row.pred_wa == null ? null : row.act_wa - row.pred_wa;
}

/** The served conformal 80% band around the forecast (`wa_low`/`wa_high`,
 *  from the same lookup Predict and the Track Record use). Absent when the
 *  server has no band for the row — never invented here. */
export function bandRange(row: DeltaLogEntry) {
  const { wa_low: low, wa_high: high, act_wa: actual } = row;
  if (typeof low !== "number" || typeof high !== "number" || low > high || actual == null || row.pred_wa == null) return null;
  return { low, high, inside: actual >= low && actual <= high };
}

export function liveSummary(rows: DeltaLogEntry[]) {
  const live = rows.filter(r => r.forecast_source === "live" && ratingGap(r) != null);
  const ranges = live.map(bandRange).filter(r => r != null);
  return {
    count: live.length,
    error: live.length ? live.reduce((sum, r) => sum + Math.abs(ratingGap(r)!), 0) / live.length : null,
    eligible: ranges.length,
    inside: ranges.filter(r => r.inside).length,
    recent: live.slice(0, 12).reverse(),
  };
}

export function largestMiss(row: DeltaLogEntry, components: string[]) {
  let best: { name: string; gap: number } | null = null;
  for (const name of components) {
    const key = name.replace(/[ -]/g, "_");
    const pred = row["pred_" + key], actual = row["act_" + key];
    if (typeof pred !== "number" || typeof actual !== "number") continue;
    const gap = actual - pred;
    if (Math.abs(gap) > Math.abs(best?.gap ?? 0)) best = { name, gap };
  }
  return best;
}
