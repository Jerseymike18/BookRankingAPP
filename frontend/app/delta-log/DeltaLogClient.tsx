"use client";

import { OptionalCard } from "@/components/PageCards";
import { forecastLabel } from "@/lib/forecast-history";
import EmptyState from "@/components/EmptyState";
import { useState, useEffect } from "react";
import { fetchDeltaLog } from "@/lib/api";
import type { DeltaLogResponse, DeltaLogEntry } from "@/lib/types";
import { PageSkeleton, SkeletonTable } from "@/components/Skeleton";
import Glyph from "@/components/Glyph";
import BookCover from "@/components/BookCover";
import { CoverTintWash } from "@/lib/cover-tint";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function col(comp: string): string {
  return comp.replace(/ /g, "_").replace(/-/g, "_");
}

/** "read Jul 2026" from the book's read date, falling back to the log date. */
function readWhen(entry: DeltaLogEntry): string {
  if (entry.read_year != null && entry.read_month != null) {
    return `read ${MONTHS[entry.read_month - 1] ?? entry.read_month} ${entry.read_year}`;
  }
  if (entry.read_year != null) return `read ${entry.read_year}`;
  return `logged ${entry.logged_at.slice(0, 10)}`;
}

function sign(v: number | null): string {
  if (v == null) return "—";
  return (v >= 0 ? "+" : "") + v.toFixed(2);
}

function driftColor(v: number | null): string {
  if (v == null) return "var(--color-faint)";
  const abs = Math.abs(v);
  if (abs < 0.3) return "var(--color-sage)";
  if (abs < 0.7) return "var(--color-spine-b)";
  return "var(--color-spine-c)";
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
                {sign(v)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ── Predicted → actual on the 0–10 scale ──────────────────────────────────
   A hollow dot for the forecast, a filled one for the rating, joined by a line
   in the entry's drift colour. Both numbers are the logged ones, as printed. */
function PredActual({ pred, act, color }: { pred: number | null; act: number | null; color: string }) {
  if (pred == null || act == null) return null;
  const pct = (v: number) => (Math.min(10, Math.max(0, v)) / 10) * 100;
  const lo = Math.min(pct(pred), pct(act));
  const hi = Math.max(pct(pred), pct(act));
  return (
    <div className="relative h-4 mt-3" aria-hidden="true">
      <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full" style={{ background: "var(--color-surface-2)" }} />
      <div className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full" style={{ left: `${lo}%`, width: `${hi - lo}%`, background: color }} />
      <span
        className="absolute top-1/2 w-3 h-3 rounded-full -translate-x-1/2 -translate-y-1/2"
        style={{ left: `${pct(pred)}%`, background: "var(--color-surface)", boxShadow: `inset 0 0 0 2px ${color}` }}
        title={`predicted ${pred.toFixed(2)}`}
      />
      <span
        className="absolute top-1/2 w-3 h-3 rounded-full -translate-x-1/2 -translate-y-1/2"
        style={{ left: `${pct(act)}%`, background: color, boxShadow: "0 0 0 2px var(--color-surface)" }}
        title={`actual ${act.toFixed(2)}`}
      />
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
      <CoverTintWash title={entry.title} author={(entry.author as string | undefined) ?? ""} under />
      {/* Header row */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <BookCover title={entry.title} author={(entry.author as string | undefined) ?? ""} className="w-10" />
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
        <div className="flex-shrink-0 text-right">
          <p className="text-xs uppercase tracking-widest mb-0.5" style={{ color: "var(--color-muted)" }}>
            WA delta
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
            {sign(entry.d_wa)}
          </span>
          <p className="text-xs mt-1" style={{ color: "var(--color-faint)" }}>
            {forecastLabel(entry)} {entry.pred_wa?.toFixed(2) ?? "—"} → actual {entry.act_wa?.toFixed(2) ?? "—"}
          </p>
        </div>
      </div>
      <PredActual pred={entry.pred_wa} act={entry.act_wa} color={driftColor(entry.d_wa)} />

      {/* Toggle */}
      <button
        className="text-xs mt-3 inline-flex items-center gap-1"
        style={{ color: "var(--color-sage)", background: "none", border: "none", cursor: "pointer", padding: 0 }}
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
                  {sign(d)}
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
  const [data, setData] = useState<DeltaLogResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchDeltaLog()
      .then(setData)
      .catch((e) => setError(String(e)));
  }, []);

  if (error) return <p style={{ color: "var(--color-spine-c)" }}>{error}</p>;
  if (!data)
    return (
      <PageSkeleton title="Delta Log" titleClassName="font-display text-2xl font-semibold">
        <SkeletonTable rows={8} cols={6} />
      </PageSkeleton>
    );

  return (
    <div>
      <h1
        className="font-display text-3xl font-bold leading-tight mb-1"
        style={{ color: "var(--color-ink)" }}
      >
        Delta Log
      </h1>
      <p className="text-sm mb-8" style={{ color: "var(--color-muted)" }}>
        Prediction accuracy for books that had a stored forecast before being rated,
        in reading order — most recently read first.
        Delta = actual − predicted. A positive value means the rating exceeded the forecast.
      </p>

      {data.entries.length > 0 && (
        <OptionalCard id="drift">
          <DriftBar components={data.components} drift={data.drift} />
        </OptionalCard>
      )}

      {data.entries.length === 0 ? (
        <EmptyState
          title="No deltas yet"
          body="When you finish and rate a book that had a prediction, how far off it was shows up here."
          action={{ label: "Go to To-Read", href: "/read-queue" }}
        />
      ) : (
        <>
          <p className="text-xs mb-4" style={{ color: "var(--color-faint)" }}>
            {data.entries.length} prediction{data.entries.length !== 1 ? "s" : ""} recorded
          </p>
          {data.entries.map((e) => (
            <EntryCard key={e.id} entry={e} components={data.components} />
          ))}
        </>
      )}
    </div>
  );
}
