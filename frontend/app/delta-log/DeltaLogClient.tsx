"use client";

import { OrderedCards, OptionalCard } from "@/components/PageCards";
import { bandRange, driftColor, forecastLabel, liveSummary, ratingGap, readWhen, signed } from "@/lib/forecast-history";
import PredActual from "@/components/PredActual";
import EmptyState from "@/components/EmptyState";
import { useState, useEffect } from "react";
import { fetchDeltaLog } from "@/lib/api";
import type { DeltaLogResponse, DeltaLogEntry } from "@/lib/types";
import { PageSkeleton, SkeletonTable } from "@/components/Skeleton";
import Glyph from "@/components/Glyph";
import BookCover from "@/components/BookCover";
import { CoverTintWash } from "@/lib/cover-tint";

function col(comp: string): string {
  return comp.replace(/ /g, "_").replace(/-/g, "_");
}

/* ── Drift summary bar ───────────────────────────────────────────────────── */

function DriftBar({
  components,
  drift,
}: {
  components: string[];
  drift: Record<string, number | null>;
}) {
  return (
    <div
      className="rounded-xl p-5 mb-8"
      style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
    >
      <h2
        className="text-xs font-semibold uppercase tracking-widest mb-4"
        style={{ color: "var(--color-muted)" }}
      >
        Mean delta per component (actual − predicted, all-time)
      </h2>
      <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))" }}>
        {components.map((c) => {
          const v = drift[c] ?? null;
          return (
            <div key={c} className="comp-tile">
              <span className="comp-label">{c}</span>
              <span
                className="comp-value"
                style={{ color: driftColor(v), fontVariantNumeric: "tabular-nums" }}
              >
                {signed(v)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}


/* ── Single entry card ───────────────────────────────────────────────────── */

function EntryCard({
  entry,
  components,
}: {
  entry: DeltaLogEntry;
  components: string[];
}) {
  const range = bandRange(entry);
  const [open, setOpen] = useState(false);

  return (
    <div
      className="rounded-xl mb-2 relative isolate overflow-hidden"
      style={{
        background: "var(--color-surface)",
        boxShadow: "var(--shadow-card)",
        // The edge carries how far off the forecast was (same colours as the badge).
        borderLeft: `4px solid ${driftColor(entry.d_wa)}`,
        padding: "1rem 1.25rem",
      }}
    >
      <CoverTintWash title={entry.title} author={String(entry.pred_author ?? entry.author ?? "")} under />
      {/* Header row */}
      <div className="flex flex-col sm:flex-row items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <BookCover title={entry.title} author={String(entry.pred_author ?? entry.author ?? "")} className="w-10" />
          <div className="min-w-0">
            <p className="font-display font-semibold text-base leading-tight" style={{ color: "var(--color-ink)" }}>
              {entry.title}
            </p>
            <p className="text-xs mt-0.5" style={{ color: "var(--color-faint)" }}>
              {readWhen(entry)}
            </p>
          </div>
        </div>

        {/* WA delta badge */}
        <div className="sm:text-right">
          <p className="text-xs uppercase tracking-widest mb-0.5" style={{ color: "var(--color-muted)" }}>
            Rating − forecast
          </p>
          <span
            className="wa-badge"
            style={{
              background: "transparent",
              border: "1px solid var(--color-rule)",
              color: driftColor(entry.d_wa),
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {signed(ratingGap(entry))}
          </span>
          <p className="text-xs mt-1" style={{ color: "var(--color-faint)" }}>
            {forecastLabel(entry)} {entry.pred_wa?.toFixed(2) ?? "—"} → actual {entry.act_wa?.toFixed(2) ?? "—"}
          </p>
        </div>
      </div>
      <PredActual pred={entry.pred_wa} act={entry.act_wa} color={driftColor(entry.d_wa)} />

      {range && <p className="text-xs mt-2">{range.inside ? "Inside" : "Outside"} the 80% range · {range.low.toFixed(2)}–{range.high.toFixed(2)}</p>}
      {/* Toggle */}
      <button
        className="text-xs mt-3 inline-flex items-center gap-1"
        style={{ color: "var(--color-sage)", background: "none", border: "none", cursor: "pointer", padding: 0 }}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? "Hide components" : "Show components"}
        <Glyph name={open ? "chevron-up" : "chevron-down"} size={12} strokeWidth={2.75} />
      </button>

      {open && (
        <div
          className="grid gap-2 mt-3"
          style={{ gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))" }}
        >
          {components.map((c) => {
            const k = col(c);
            const d = entry[`d_${k}`] as number | null;
            return (
              <div key={c} className="comp-tile">
                <span className="comp-label">{c}</span>
                <span
                  className="comp-value"
                  style={{ color: driftColor(d), fontVariantNumeric: "tabular-nums" }}
                >
                  {signed(d)}
                </span>
                <span
                  className="text-xs"
                  style={{ color: "var(--color-faint)", display: "block", marginTop: 2 }}
                >
                  {(entry[`pred_${k}`] as number | null)?.toFixed(1) ?? "—"} →{" "}
                  {(entry[`act_${k}`] as number | null)?.toFixed(1) ?? "—"}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ── Page ────────────────────────────────────────────────────────────────── */

export default function DeltaLogClient() {
  const [source, setSource] = useState("all");
  const [filter, setFilter] = useState("All");
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<DeltaLogResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchDeltaLog()
      .then(setData)
      .catch((e) => setError(String(e)));
  }, [attempt]);

  if (error) return <p role="alert">Couldn’t load your prediction history. <button className="underline" onClick={() => {
    setError(null);
    setAttempt(n => n + 1);
  }}>Retry</button></p>;
  if (!data)
    return (
      <PageSkeleton title="Prediction History" titleClassName="font-display text-2xl font-semibold">
        <SkeletonTable rows={8} cols={6} />
      </PageSkeleton>
    );

  const summary = liveSummary(data.entries);
  const rows = data.entries.filter(row => {
    const gap = ratingGap(row);
    const origin = ["live", "workbook", "reconstructed"].includes(String(row.forecast_source)) ? row.forecast_source : "unknown";
    return (source === "all" || origin === source) && (filter === "All" ||
      (gap != null && (filter === "Surprises" ? gap > 0 : gap < 0)));
  });
  return (
    <div>
      <h1 className="font-display text-3xl font-bold leading-tight">Prediction History</h1>
      <p className="text-sm text-(--color-muted) mt-2 mb-5">
        Delta Log · Rating minus forecast. Positive gaps mean you rated the book higher than predicted.
      </p>
      {data.entries.length > 0 && <>
        <OrderedCards>
          <OptionalCard id="history">
            <h2 className="section-title">Forecasts at finish</h2>
            <dl className="history-totals">
              <div><dt>Mean absolute error</dt><dd>{summary.error?.toFixed(2) ?? "—"}</dd></div>
              <div><dt>Within the 80% range</dt><dd>{summary.eligible ? Math.round(100 * summary.inside / summary.eligible) + "%" : "—"}</dd>
                <small>{summary.eligible ? `${summary.inside} of ${summary.eligible}` : "No ranges yet"}</small></div>
              <div><dt>Rated forecasts</dt><dd>{summary.count}</dd></div>
            </dl>
            <p className="text-xs text-(--color-muted) mb-4">Only live forecasts with both scores count here. Workbook, reconstructed and unknown sources appear in the log below.</p>
          </OptionalCard>
          {summary.recent.length > 1 && <OptionalCard id="trend">
            <figure className="history-trend">
              <figcaption>Absolute error · last {summary.recent.length} live forecasts, oldest first</figcaption>
              <ol>{summary.recent.map(r => {
                const error = Math.abs(ratingGap(r)!);
                return <li key={r.id} title={r.title}><span className="sr-only">{r.title} </span>{error.toFixed(2)}
                  <i style={{ height: Math.max(2, 60 * error / Math.max(1, ...summary.recent.map(v => Math.abs(ratingGap(v)!)))) }} /></li>;
              })}</ol>
            </figure>
          </OptionalCard>}
          <OptionalCard id="drift">
            <details className="mb-5"><summary className="cursor-pointer text-sm py-3 font-semibold">Component drift · all sources</summary>
              <DriftBar components={data.components} drift={data.drift} />
            </details>
          </OptionalCard>
        </OrderedCards>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex flex-wrap gap-1">
            {["All", "Surprises", "Disappointments"].map(name =>
              <button type="button" className="history-filter" key={name} aria-pressed={name === filter} onClick={() => setFilter(name)}>{name}</button>)}
          </div>
          <select aria-label="Forecast source" value={source} onChange={e => setSource(e.target.value)} className="rounded-xl p-3 bg-(--color-surface)">
            <option value="all">All sources</option><option value="live">Live</option><option value="workbook">Workbook</option>
            <option value="reconstructed">Reconstructed</option><option value="unknown">Unknown source</option>
          </select>
        </div>
      </>}
      {data.entries.length === 0 ? (
        <EmptyState
          title="No forecasts yet"
          body="When you finish and rate a book that had a prediction, how far off it was shows up here."
          action={{ label: "Go to To-Read", href: "/read-queue" }}
        />
      ) : (
        <>
          <p className="text-xs mb-4" style={{ color: "var(--color-faint)" }}>
            {rows.length} of {data.entries.length} records · most recently read first
          </p>
          {!rows.length && <p role="status">No records match these filters.</p>}
          {rows.map((e) => (
            <EntryCard key={e.id} entry={e} components={data.components} />
          ))}
        </>
      )}
    </div>
  );
}
