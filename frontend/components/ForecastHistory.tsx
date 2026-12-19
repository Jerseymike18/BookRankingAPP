import { useState } from "react";
import { fetchDeltaLog } from "@/lib/api";
import Link from "next/link";
import { forecastLabel, largestMiss, recordedRange, ratingGap } from "@/lib/forecast-history";
import type { Book, DeltaLogEntry } from "@/lib/types";

export default function ForecastHistory({ book }: { book: Pick<Book, "title" | "wa"> }) {
  const [components, setComponents] = useState<string[]>([]);
  const [result, setResult] = useState<DeltaLogEntry | "idle" | "loading" | "error" | "missing">("idle");
  async function load() {
    setResult("loading");
    try {
      const { entries, components } = await fetchDeltaLog();
      setComponents(components ?? []);
      const row = entries.find(e => e.title.trim().toLowerCase() === book.title.trim().toLowerCase());
      setResult(row?.pred_wa != null ? row : "missing");
    } catch {
      setResult("error");
    }
  }
  const row = typeof result === "string" ? null : result;
  const gap = row && ratingGap(row);
  const range = row && recordedRange(row);
  const miss = row && largestMiss(row, components);
  return (
    <div className="my-3 text-sm" aria-live="polite">
      {typeof result !== "string" ? (
        <div className="rounded-xl p-3 tabular-nums" style={{ background: "var(--color-surface-2)" }}>
          <div className="forecast-pair">
            <p>{forecastLabel(result)} <strong>{result.pred_wa?.toFixed(2)}</strong></p>
            <p>Rating on record <strong>{result.act_wa?.toFixed(2) ?? "Unavailable"}</strong></p>
          </div>
          {gap != null && <p className="my-2 font-semibold">
            {gap > 0 ? "+" : ""}{gap.toFixed(2)} · {Math.abs(gap) < .005 ? "Exact to two decimals" :
              Math.abs(gap) <= .25 ? "Within a quarter point" : gap > 0 ? "Rated higher than predicted" : "Rated lower than predicted"}
          </p>}
          {range && <p>{range.inside ? "Inside" : "Outside"} the recorded range of {range.low.toFixed(2)}–{range.high.toFixed(2)}.</p>}
          {miss && <p>Largest component gap · {miss.name} {miss.gap > 0 ? "+" : ""}{miss.gap.toFixed(2)}</p>}
          <Link className="inline-block underline py-2" href="/track-record">Track Record</Link>
          {result.act_wa != null && result.act_wa.toFixed(2) !== book.wa.toFixed(2) &&
            <p>Current weighted average {book.wa.toFixed(2)}</p>}
        </div>
      ) : result === "missing" ? "No forecast on record." : (
        <button type="button" className="btn-quiet" disabled={result === "loading"} onClick={load}>
          {result === "loading" ? "Checking forecast…" : result === "error" ? "Forecast unavailable. Retry" : "Show forecast and rating"}
        </button>
      )}
    </div>
  );
}
