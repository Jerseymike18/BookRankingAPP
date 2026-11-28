"use client";

import { useState } from "react";
import type { TimelineResponse, TimelineRow, TimelineMonthRow, BookKind } from "@/lib/types";
import { TypeToggle, type TypeScope } from "@/components/TypeToggle";
import BookCover from "@/components/BookCover";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Jul 2026" — full label for tables. */
function monthLabel(m: TimelineMonthRow): string {
  return `${MONTHS[m.month - 1] ?? m.month} ${m.year}`;
}

/** "Jul '26" — compact label for chart axes. */
function monthAxis(m: TimelineMonthRow): string {
  return `${MONTHS[m.month - 1] ?? m.month} '${String(m.year).slice(2)}`;
}


/* ── Mini line chart (SVG) ────────────────────────────────────────────────── */

const CAT_COLORS: Record<string, string> = {
  Story:        "var(--color-sage)",
  Character:    "var(--color-spine-b)",
  Aesthetics:   "var(--color-spine-c)",
  Theme:        "var(--color-spine-d)",
  Worldbuilding:"var(--color-spine-a)",
  Quality:      "var(--color-sage)",  // nonfiction
};

type LinePoint = { label: string; [key: string]: number | string | null };

function LineChart({
  points,
  categories,
  title,
}: {
  points: LinePoint[];
  categories: string[];
  title: string;
}) {
  if (points.length < 2) return null;

  const w = Math.max(500, points.length * 80);
  const h = 140;
  const padL = 36;
  const padR = 16;
  const padT = 12;
  const padB = 24;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const allVals = categories.flatMap((cat) =>
    points.map((p) => (p[cat.toLowerCase()] as number | null) ?? null)
  ).filter((v): v is number => v !== null);
  const minV = Math.min(...allVals, 0);
  const maxV = Math.max(...allVals, 10);

  function xOf(i: number) {
    return padL + (i / (points.length - 1)) * plotW;
  }
  function yOf(v: number) {
    return padT + ((maxV - v) / (maxV - minV)) * plotH;
  }

  return (
    <div className="mb-8 rounded-xl p-4" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}>
      <h3
        className="font-display font-semibold text-base mb-3"
        style={{ color: "var(--color-ink)" }}
      >
        {title}
      </h3>
      {/* Legend */}
      <div className="flex flex-wrap gap-3 mb-3">
        {categories.map((cat) => (
          <div key={cat} className="flex items-center gap-1.5">
            <span
              className="inline-block w-3 h-3 rounded-full"
              style={{ background: CAT_COLORS[cat] ?? "var(--color-muted)" }}
            />
            <span className="text-xs" style={{ color: "var(--color-muted)" }}>{cat}</span>
          </div>
        ))}
      </div>
      <div style={{ overflowX: "auto" }}>
        <svg width={w} height={h} style={{ display: "block" }}>
          {/* Y grid lines */}
          {[...Array(5)].map((_, i) => {
            const v = minV + ((maxV - minV) * i) / 4;
            const y = yOf(v);
            return (
              <g key={i}>
                <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="var(--color-rule)" strokeWidth={1} />
                <text x={padL - 4} y={y + 4} textAnchor="end" fontSize={9} fill="var(--color-faint)">
                  {v.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* Category lines */}
          {categories.map((cat) => {
            const key = cat.toLowerCase();
            const pts = points
              .map((p, i) => {
                const v = p[key] as number | null;
                return v != null ? `${xOf(i)},${yOf(v)}` : null;
              })
              .filter(Boolean);
            if (pts.length < 2) return null;
            return (
              <g key={cat}>
                <polyline
                  points={pts.join(" ")}
                  fill="none"
                  stroke={CAT_COLORS[cat] ?? "var(--color-muted)"}
                  strokeWidth={2.5}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {points.map((p, i) => {
                  const v = p[key] as number | null;
                  return v == null ? null : (
                    <circle
                      key={i}
                      cx={xOf(i)}
                      cy={yOf(v)}
                      r={3.5}
                      fill={CAT_COLORS[cat] ?? "var(--color-muted)"}
                      stroke="var(--color-surface)"
                      strokeWidth={1.5}
                    >
                      <title>{`${cat} · ${p.label}: ${v.toFixed(2)}`}</title>
                    </circle>
                  );
                })}
              </g>
            );
          })}

          {/* X labels */}
          {points.map((p, i) => (
            <text
              key={`${p.label}-${i}`}
              x={xOf(i)}
              y={h - 4}
              textAnchor="middle"
              fontSize={10}
              fill="var(--color-faint)"
            >
              {p.label}
            </text>
          ))}
        </svg>
      </div>
    </div>
  );
}

/* ── Table view ───────────────────────────────────────────────────────────── */

function TimelineTable({ rows, categories }: { rows: TimelineRow[]; categories: string[] }) {
  const headers = ["Year", "Books", "Avg WA", ...categories, "Avg Words"];
  return (
    <div className="mb-8 rounded-xl overflow-hidden" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}>
      <div style={{ overflowX: "auto" }}>
        <table className="w-full text-sm">
          <thead>
            <tr style={{ background: "var(--color-surface-2)" }}>
              {headers.map((h) => (
                <th
                  key={h}
                  className="px-3 py-2.5 text-left font-semibold text-xs uppercase tracking-wider whitespace-nowrap"
                  style={{ color: "var(--color-muted)" }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const catVals = categories.map((cat) => {
                const v = r[cat.toLowerCase() as keyof TimelineRow] as number | null;
                return v?.toFixed(2) ?? "—";
              });
              const avgWords = r.avg_words != null
                ? r.avg_words >= 1_000_000
                  ? `${(r.avg_words / 1_000_000).toFixed(1)}M`
                  : r.avg_words >= 1_000
                  ? `${Math.round(r.avg_words / 1_000)}K`
                  : `${r.avg_words}`
                : "—";
              return (
                <tr key={r.year} style={{ borderTop: i === 0 ? "none" : "1px solid var(--color-rule)" }}>
                  <td className="px-3 py-2.5 font-display font-bold text-base" style={{ color: "var(--color-ink)" }}>{r.year}</td>
                  <td className="px-3 py-2.5" style={{ color: "var(--color-ink)" }}>{r.books}</td>
                  <td className="px-3 py-2">
                    {r.avg_wa != null ? (
                      <span className="wa-badge" style={{ width: "2.25rem", height: "2.25rem", fontSize: "0.7rem" }}>{r.avg_wa.toFixed(2)}</span>
                    ) : "—"}
                  </td>
                  {catVals.map((v, j) => (
                    <td key={j} className="px-3 py-2.5" style={{ color: "var(--color-muted)" }}>{v}</td>
                  ))}
                  <td className="px-3 py-2.5" style={{ color: "var(--color-muted)" }}>{avgWords}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ── By-month table ───────────────────────────────────────────────────────── */

function fmtWords(w: number | null): string {
  if (w == null) return "—";
  if (w >= 1_000_000) return `${(w / 1_000_000).toFixed(1)}M`;
  if (w >= 1_000) return `${Math.round(w / 1_000)}K`;
  return `${w}`;
}

function num(v: number | string | null | undefined): string {
  return typeof v === "number" ? v.toFixed(2) : "—";
}

function MonthlyTable({ months, categories }: { months: TimelineMonthRow[]; categories: string[] }) {
  const headers = [
    "Month", "Books", "Total Words", "Avg Words", "Avg WA", "Total Avg",
    ...categories, "Standout",
  ];
  // Newest month first (data arrives oldest→newest).
  const rows = [...months].reverse();
  return (
    <div className="mb-8 rounded-xl overflow-hidden" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}>
      <div style={{ overflowX: "auto" }}>
        <table className="w-full text-sm">
          <thead>
            <tr style={{ background: "var(--color-surface-2)" }}>
              {headers.map((h) => (
                <th
                  key={h}
                  className="px-3 py-2.5 text-left font-semibold text-xs uppercase tracking-wider whitespace-nowrap"
                  style={{ color: "var(--color-muted)" }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={`${r.year}-${r.month}`} style={{ borderTop: i === 0 ? "none" : "1px solid var(--color-rule)" }}>
                <td className="px-3 py-2.5 font-semibold whitespace-nowrap" style={{ color: "var(--color-ink)" }}>{monthLabel(r)}</td>
                <td className="px-3 py-2.5" style={{ color: "var(--color-ink)" }}>{r.books}</td>
                <td className="px-3 py-2.5" style={{ color: "var(--color-muted)" }}>{fmtWords(r.total_words)}</td>
                <td className="px-3 py-2.5" style={{ color: "var(--color-muted)" }}>{fmtWords(r.avg_words)}</td>
                <td className="px-3 py-2.5" style={{ color: "var(--color-sage)", fontWeight: 600 }}>{num(r.avg_wa)}</td>
                <td className="px-3 py-2.5" style={{ color: "var(--color-muted)" }}>{num(r.avg_total_average)}</td>
                {categories.map((cat) => (
                  <td key={cat} className="px-3 py-2.5" style={{ color: "var(--color-muted)" }}>{num(r[cat.toLowerCase()])}</td>
                ))}
                <td className="px-3 py-2.5 whitespace-nowrap" style={{ color: "var(--color-ink)" }}>
                  {typeof r.top_book === "string" ? (
                    <span className="inline-flex items-center gap-2">
                      <BookCover title={r.top_book} author="" className="w-6" />
                      <span>
                        {r.top_book}
                        {typeof r.top_wa === "number" && <span style={{ color: "var(--color-sage)" }}> {r.top_wa.toFixed(2)}</span>}
                      </span>
                    </span>
                  ) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ── Main export ──────────────────────────────────────────────────────────── */

function TimelineSingle({
  data,
  kind = "fiction",
}: {
  data: TimelineResponse;
  kind?: BookKind;
}) {
  if (data.rows.length === 0) {
    return (
      <div>
        <h1 className="font-display text-3xl font-bold mb-2" style={{ color: "var(--color-ink)" }}>
          Timeline
        </h1>
        <p className="text-sm" style={{ color: "var(--color-muted)" }}>
          No {kind === "nonfiction" ? "nonfiction " : ""}books have a year_read set yet.
        </p>
      </div>
    );
  }

  const months = data.months ?? [];
  const hasMonths = months.length > 0;

  return (
    <div>
      <div className="mb-6">
        <h1
          className="font-display text-3xl font-bold leading-tight"
          style={{ color: "var(--color-ink)" }}
        >
          Timeline
        </h1>
      </div>

      {/* By year */}
      <h2 className="font-display text-xl font-semibold mb-4" style={{ color: "var(--color-ink)" }}>
        By year
      </h2>
      {/* The table carries the exact figures (books, avg WA, category averages,
          words); the line chart is the one picture of how the categories trend.
          Bar charts that only restated table columns were dropped. */}
      <TimelineTable rows={data.rows} categories={data.categories} />
      <LineChart
        points={data.rows.map((r) => ({ ...r, label: String(r.year) }))}
        categories={data.categories}
        title="Category averages per year"
      />

      {/* By month */}
      <h2 className="font-display text-xl font-semibold mb-1 mt-12" style={{ color: "var(--color-ink)" }}>
        By month
      </h2>
      {hasMonths ? (
        <>
          <MonthlyTable months={months} categories={data.categories} />
          <LineChart
            points={months.map((m) => ({ ...m, label: monthAxis(m) }))}
            categories={data.categories}
            title="Category averages per month"
          />
        </>
      ) : (
        <p className="text-sm mt-1" style={{ color: "var(--color-muted)" }}>
          No month-level read dates recorded yet — the by-month breakdown appears once
          books have a read month.
        </p>
      )}
    </div>
  );
}

/* ── Timeline view (wrapper) ──────────────────────────────────────────────
   Fiction / Nonfiction toggle only — no "All". The per-year / per-month tables
   and charts use each track's own category schema and WA scale, and there is
   no combined-timeline endpoint, so a merged view would mix scales or require
   reimplementing the backend aggregation. Default is Fiction (from ?type=). */

export default function TimelineView({
  fiction,
  nonfiction,
  initialType = "fiction",
}: {
  fiction: TimelineResponse;
  nonfiction: TimelineResponse;
  initialType?: TypeScope;
}) {
  const [type, setType] = useState<TypeScope>(initialType === "nonfiction" ? "nonfiction" : "fiction");
  const isNon = type === "nonfiction";
  return (
    <div>
      <TypeToggle value={isNon ? "nonfiction" : "fiction"} onChange={setType} includeAll={false} />
      <TimelineSingle data={isNon ? nonfiction : fiction} kind={isNon ? "nonfiction" : "fiction"} />
    </div>
  );
}
