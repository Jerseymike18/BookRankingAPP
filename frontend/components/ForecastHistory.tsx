import { useState } from "react";
import { fetchDeltaLog } from "@/lib/api";
import { forecastLabel } from "@/lib/forecast-history";
import type { Book, DeltaLogEntry } from "@/lib/types";

export default function ForecastHistory({ book }: { book: Pick<Book, "title" | "wa"> }) {
  const [result, setResult] = useState<DeltaLogEntry | "idle" | "loading" | "error" | "missing">("idle");
  async function load() {
    setResult("loading");
    try {
      const { entries } = await fetchDeltaLog();
      const row = entries.find(e => e.title.trim().toLowerCase() === book.title.trim().toLowerCase());
      setResult(row?.pred_wa != null ? row : "missing");
    } catch {
      setResult("error");
    }
  }
  return (
    <div className="my-3 text-sm" aria-live="polite">
      {typeof result !== "string" ? (
        <div className="rounded-xl p-3 tabular-nums" style={{ background: "var(--color-surface-2)" }}>
          <p>{forecastLabel(result)} <strong>{result.pred_wa?.toFixed(2)}</strong></p>
          <p>Rating on record <strong>{result.act_wa?.toFixed(2) ?? "Unavailable"}</strong></p>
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
