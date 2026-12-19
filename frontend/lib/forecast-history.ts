import type { DeltaLogEntry } from "./types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "read Jul 2026" from the book's read date, falling back to the log date. */
export function readWhen(entry: DeltaLogEntry): string {
  if (entry.read_year != null && entry.read_month != null) {
    return `read ${MONTHS[entry.read_month - 1] ?? entry.read_month} ${entry.read_year}`;
  }
  if (entry.read_year != null) return `read ${entry.read_year}`;
  return `logged ${entry.logged_at.slice(0, 10)}`;
}

/** A signed gap to two decimals: "+0.42", "-0.10", "—". */
export function signed(v: number | null): string {
  if (v == null) return "—";
  return (v >= 0 ? "+" : "") + v.toFixed(2);
}

/** How far off a forecast was, as a colour: close, off, or well off. */
export function driftColor(v: number | null): string {
  if (v == null) return "var(--color-faint)";
  const abs = Math.abs(v);
  if (abs < 0.3) return "var(--color-sage)";
  if (abs < 0.7) return "var(--color-spine-b)";
  return "var(--color-spine-c)";
}

/** The most recently read book with both a forecast and a rating. Entries
 *  arrive most-recently-read first (delta_log_view). */
export function latestVerdict(rows: DeltaLogEntry[]) {
  return rows.find(r => ratingGap(r) != null) ?? null;
}

export function forecastLabel(entry: DeltaLogEntry) {
  switch (entry.forecast_source) {
    case "live": return "Forecast at finish";
    case "workbook": return "Historical workbook forecast";
    case "reconstructed": return "Later reconstruction";
    default: return "Recorded forecast";
  }
}

/** How the rating landed against the forecast, in words. */
export function gapVerdict(gap: number) {
  return Math.abs(gap) < .005 ? "Exact to two decimals" :
    Math.abs(gap) <= .25 ? "Within a quarter point" : gap > 0 ? "Rated higher than predicted" : "Rated lower than predicted";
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
