"use client";

import Link from "next/link";
import { OrderedCards, OptionalCard } from "@/components/PageCards";
import ChartExplorer, { usePlotWidth } from "@/components/ChartExplorer";

import EmptyState from "@/components/EmptyState";
import Stat from "@/components/StatTile";
import type {
  TrackRecord,
  TrackRecordFold,
  TrackRecordRollingPoint,
  TrackRecordGenreRow,
  TrackRecordIntervalRow,
} from "@/lib/types";

/* ── formatting ─────────────────────────────────────────────────────────── */
const f2 = (v: number) => v.toFixed(2);
const f3 = (v: number) => v.toFixed(3);
const pct1 = (v: number) => `${(v * 100).toFixed(1)}%`;

// Accuracy ramp: sage (accurate) → terracotta (big miss). Both are existing
// design tokens (spine-s / spine-c), mixed the way AnalyticsClient does it.
const SAGE = "var(--color-sage)";
const TERRA = "var(--color-spine-c)";
// Mixed in CSS (color-mix) so the ramp follows light/dark mode.
function mixColor(a: string, b: string, t: number) {
  return `color-mix(in srgb, ${b} ${Math.round(Math.max(0, Math.min(1, t)) * 100)}%, ${a})`;
}
const errColor = (absErr: number) => mixColor(SAGE, TERRA, absErr / 2); // ≥2.0 WA = full terracotta

/* ── shared primitives (match CalibrationClient / AnalyticsClient) ──────── */
function SectionHeader({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="section-title mt-10 mb-2" style={{ color: "var(--color-ink)" }}>
      {children}
    </h2>
  );
}


/* ── 1. Rolling-MAE curve ──── */
function RollingChart({ series, lifetimeMae }: { series: TrackRecordRollingPoint[]; lifetimeMae: number }) {
  const { svg, width: W } = usePlotWidth(720);
  if (series.length < 2) return null;
  const H = W < 460 ? 260 : 320, padL = 44, padR = 18, padT = 16, padB = 42;
  const plotW = W - padL - padR, plotH = H - padT - padB;

  const xs = series.map((s) => s.pool_size);
  const xMin = Math.min(...xs), xMax = Math.max(...xs);
  const yVals = series.map((s) => s.honest_rolling_mae);
  const yMax = Math.max(1, Math.ceil(Math.max(...yVals, lifetimeMae) * 2) / 2);
  const xOf = (p: number) => padL + ((p - xMin) / (xMax - xMin || 1)) * plotW;
  const yOf = (m: number) => padT + ((yMax - m) / (yMax || 1)) * plotH;

  const line = series.map((s) => `${xOf(s.pool_size)},${yOf(s.honest_rolling_mae)}`).join(" ");
  const yTicks = Array.from({ length: 5 }, (_, i) => (yMax * i) / 4);
  const xTicks = Array.from({ length: 5 }, (_, i) => Math.round(xMin + ((xMax - xMin) * i) / 4));

  return (
    <div>
      <ChartExplorer name="Rolling prediction error" labels={series.map(s => `${s.title} · after ${s.pool_size} books · rolling MAE ${f3(s.honest_rolling_mae)}`)}>
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Rolling prediction error over your reading history">
        {yTicks.map((v, i) => (
          <g key={i}>
            <line x1={padL} y1={yOf(v)} x2={W - padR} y2={yOf(v)} stroke="var(--color-rule)" strokeWidth={1} />
            <text x={padL - 6} y={yOf(v) + 3.5} textAnchor="end" fontSize={10} fill="var(--color-muted)" style={{ fontVariantNumeric: "tabular-nums" }}>{v.toFixed(2)}</text>
          </g>
        ))}
        {xTicks.map((v, i) => (
          <text key={i} x={xOf(v)} y={H - padB + 16} textAnchor="middle" fontSize={10} fill="var(--color-muted)">{v}</text>
        ))}
        <text x={padL + plotW / 2} y={H - 4} textAnchor="middle" fontSize={11} fill="var(--color-muted)">books you had already read →</text>
        <text x={-(padT + plotH / 2)} y={13} transform="rotate(-90)" textAnchor="middle" fontSize={11} fill="var(--color-muted)">rolling WA error ({series[series.length - 1].window_n}-book window)</text>

        {/* lifetime honest MAE reference */}
        <line x1={padL} y1={yOf(lifetimeMae)} x2={W - padR} y2={yOf(lifetimeMae)} stroke="var(--color-sage)" strokeWidth={1} strokeDasharray="4 4" opacity={0.55} />
        <text x={W - padR} y={yOf(lifetimeMae) - 4} textAnchor="end" fontSize={10} fill="var(--color-sage)" style={{ fontVariantNumeric: "tabular-nums" }}>lifetime {f2(lifetimeMae)}</text>

        {/* the curve */}
        <polyline points={line} fill="none" stroke="var(--color-sage)" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        {series.map((s, i) => (
          <circle key={i} cx={xOf(s.pool_size)} cy={yOf(s.honest_rolling_mae)} r={6} fill="transparent"
            data-point={i} />
        ))}
        {series.map((s, i) => (
          <circle key={`d${i}`} cx={xOf(s.pool_size)} cy={yOf(s.honest_rolling_mae)} r={1.8} fill="var(--color-sage)" pointerEvents="none" />
        ))}
      </svg>
      </ChartExplorer>
      <p className="text-xs mt-1" style={{ color: "var(--color-muted)" }}>
        Each point is the trailing-window average error at that point in your reading history. Lower is better.
      </p>
    </div>
  );
}

/* ── 2. Predicted vs actual scatter ─────────────────────────────────────── */
function PredScatter({ folds }: { folds: TrackRecordFold[] }) {
  const { svg, width: W } = usePlotWidth(560);
  const H = Math.max(280, W - 40), padL = 44, padR = 16, padT = 16, padB = 42;
  const plotW = W - padL - padR, plotH = H - padT - padB;

  if (!folds.length) return <p>No paired scores yet.</p>;
  const all = folds.flatMap((f) => [f.actual_wa, f.predicted_wa]);
  const lo = Math.floor(Math.min(...all) * 2) / 2;
  const hi = Math.ceil(Math.max(...all) * 2) / 2;
  const xOf = (w: number) => padL + ((w - lo) / (hi - lo || 1)) * plotW;
  const yOf = (w: number) => padT + ((hi - w) / (hi - lo || 1)) * plotH;
  // Integer tick labels inside [lo, hi]. Walking `lo + i` and then filtering
  // isInteger dropped the whole tick set whenever lo landed on a half-integer
  // (e.g. lo=2.5 → every generated tick was 2.5, 3.5, …); use ceil(lo) →
  // floor(hi) so the tick set is always the integers actually inside the plot.
  const tickLo = Math.ceil(lo);
  const tickHi = Math.floor(hi);
  const ticks = Array.from({ length: Math.max(0, tickHi - tickLo + 1) }, (_, i) => tickLo + i);

  return (
    <div>
      <ChartExplorer compact name="Prediction errors" labels={folds.map(f => `${f.title} · ${f.genre} · actual ${f2(f.actual_wa)} · predicted ${f2(f.predicted_wa)} · off by ${f2(f.abs_error)}`)}>
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Predicted versus actual score, one point per book">
        {ticks.map((v, i) => (
          <g key={i}>
            <line x1={padL} y1={yOf(v)} x2={W - padR} y2={yOf(v)} stroke="var(--color-rule)" strokeWidth={1} />
            <line x1={xOf(v)} y1={padT} x2={xOf(v)} y2={H - padB} stroke="var(--color-rule)" strokeWidth={1} />
            <text x={padL - 6} y={yOf(v) + 3.5} textAnchor="end" fontSize={10} fill="var(--color-muted)" style={{ fontVariantNumeric: "tabular-nums" }}>{v}</text>
            <text x={xOf(v)} y={H - padB + 16} textAnchor="middle" fontSize={10} fill="var(--color-muted)">{v}</text>
          </g>
        ))}
        {/* perfect-prediction diagonal y = x */}
        <line x1={xOf(lo)} y1={yOf(lo)} x2={xOf(hi)} y2={yOf(hi)} stroke="var(--color-ink)" strokeWidth={1} strokeDasharray="5 4" opacity={0.35} />
        <text x={xOf(hi) - 4} y={yOf(hi) + 14} textAnchor="end" fontSize={10} fill="var(--color-muted)" opacity={0.8}>perfect = on the line</text>

        <text x={padL + plotW / 2} y={H - 4} textAnchor="middle" fontSize={11} fill="var(--color-muted)">the score you gave →</text>
        <text x={-(padT + plotH / 2)} y={13} transform="rotate(-90)" textAnchor="middle" fontSize={11} fill="var(--color-muted)">predicted score (before reading)</text>

        {folds.map((f, i) => (
          <circle
            key={i}
            cx={xOf(f.actual_wa)}
            cy={yOf(f.predicted_wa)}
            r={4}
            style={{ fill: errColor(f.abs_error), stroke: errColor(f.abs_error) }}
            fillOpacity={0.72}
            strokeWidth={0.75}
            data-point={i}
          />
        ))}
      </svg>
      </ChartExplorer>
      <p className="text-xs mt-1 text-center" style={{ color: "var(--color-muted)" }}>
        Sage marks smaller errors and terracotta marks larger ones. Above the line, the prediction was too high. Below it, the prediction was too low.
      </p>
    </div>
  );
}

/* ── 3. Interval coverage bar (served conformal only) ───────────────────── */
function CoverageBar({ row, tone }: { row: TrackRecordIntervalRow; tone: string }) {
  if (row.measured == null) return <p>No measured coverage yet.</p>;
  return (
    <div>
      <div className="flex items-baseline justify-between mb-1">
        <span className="text-sm" style={{ color: "var(--color-ink)" }}>{row.label}</span>
        <span className="text-sm font-semibold tabular-nums" style={{ color: tone }}>
          {pct1(row.measured)}<span className="font-normal" style={{ color: "var(--color-muted)" }}> measured</span>
        </span>
      </div>
      <div className="chart-track chart-interval my-2" aria-hidden="true">
        <i style={{ width: row.measured * 100 + "%", background: tone }} />
        <b style={{ left: row.nominal * 100 + "%" }} />
      </div>
      <p className="text-xs tabular-nums" style={{ color: "var(--color-muted)" }}>
        Target marker · {pct1(row.nominal)}
      </p>
    </div>
  );
}

/* ── graceful empty state ───────────────────────────────────────────────── */
function NotAvailable() {
  return (
    <div>
      <h1 className="font-display text-3xl font-bold leading-tight mb-1" style={{ color: "var(--color-ink)" }}>Track Record</h1>
      <Link href="/delta-log" className="inline-block text-sm text-(--color-sage) py-2 font-semibold">Prediction History →</Link>
      <div className="mt-6">
        <EmptyState
          title="No track record yet"
          body="It fills in once you've predicted books and then read them — every finished prediction adds a row here."
          action={{ label: "Predict a book", href: "/predict" }}
        />
      </div>
    </div>
  );
}

/* ── page ───────────────────────────────────────────────────────────────── */
export default function TrackRecordClient({ data }: { data: TrackRecord | null }) {
  if (!data) return <NotAvailable />;

  const { headline, folds, rolling, mae_by_genre, interval_coverage, caveats } = data;
  const served = interval_coverage.served_conformal;
  const latest = rolling.series.at(-1);
  const improvePct = headline.naive_wa_mae > 0
    ? Math.round(((headline.naive_wa_mae - headline.wa_mae) / headline.naive_wa_mae) * 100)
    : 0;
  // Raw baseline + "Δ honest−raw" only render when there's a raw MAE to
  // compare against — pre-mechanism-metadata rows lack corr_wa.
  const hasRaw = headline.raw_wa_mae != null;

  return (
    <div>
      <h1 className="font-display text-3xl font-bold leading-tight mb-1" style={{ color: "var(--color-ink)" }}>Track Record</h1>
      <Link href="/delta-log" className="inline-block text-sm text-(--color-sage) py-2 font-semibold">Prediction History →</Link>
      <p className="text-sm mb-6" style={{ color: "var(--color-muted)" }}>
        How well the engine predicted <em>your</em> books <em>before</em> you read them — the score it served, next to the score you actually gave.
      </p>

      {/* ── Headline ── */}
      <OptionalCard id="headline">
        <div className="rounded-xl px-5 py-5" style={{ boxShadow: "var(--shadow-card)", background: "var(--color-sage-light)" }}>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-display text-6xl font-extrabold leading-none tabular-nums" style={{ color: "var(--color-sage)" }}>{f2(headline.wa_mae)}</span>
            <span className="text-sm" style={{ color: "var(--color-ink)" }}>average error (WA points, 0–10 scale)</span>
          </div>
          <p className="text-sm mt-2" style={{ color: "var(--color-ink)" }}>
            Across {headline.n_books} books, predictions differed from your ratings by <strong>{f2(headline.wa_mae)}</strong> points on average.
            {headline.naive_wa_mae > 0 && improvePct !== 0 &&
              <> Average error was {Math.abs(improvePct)}% {improvePct > 0 ? "lower" : "higher"} than using your average.</>}
          </p>
          <p className="text-xs mt-2" style={{ color: "var(--color-muted)" }}>
            Each prediction is <strong>frozen at forecast time</strong>: it&apos;s the score the engine served the day you were considering the book,
            not something recomputed later with the benefit of knowing your rating.
          </p>
        </div>
      </OptionalCard>

      {/* Only what the headline doesn't already say: its error and book count
          are stated above, so the tiles carry just the two comparison points. */}
      <div className="grid grid-cols-2 gap-3 mt-4">
        <OrderedCards>
          <OptionalCard id="raw">
            <Stat label="Raw MAE" value={hasRaw ? f3(headline.raw_wa_mae as number) : "—"} note={hasRaw ? "research only, uncorrected" : "not enough rows with correction"} />
          </OptionalCard>
          <OptionalCard id="baseline">
            <Stat label="Naïve baseline" value={f3(headline.naive_wa_mae)} note="predict your average" />
          </OptionalCard>
        </OrderedCards>
      </div>

      {/* ── Rolling curve ── */}
      <OrderedCards>
        <OptionalCard id="rolling">
          <SectionHeader>Prediction error over time</SectionHeader>
          <p className="text-sm mb-3" style={{ color: "var(--color-muted)" }}>
            {latest ? <>The latest {latest.window_n}-book window averaged {f3(latest.honest_rolling_mae)} WA points of error,
              compared with {f3(headline.wa_mae)} across all recorded forecasts.</> : "No rolling estimates yet."}
          </p>
          <RollingChart series={rolling.series} lifetimeMae={headline.wa_mae} />
        </OptionalCard>

        {/* ── Scatter ── */}
        <OptionalCard id="actual">
          <SectionHeader>Predicted vs. actual</SectionHeader>
          <p className="text-sm mb-3" style={{ color: "var(--color-muted)" }}>
            One point per book: what the engine predicted for you (before reading) against the score you ended up giving. The closer to the diagonal, the better the call.
          </p>
          <PredScatter folds={folds} />
        </OptionalCard>

        {/* ── MAE by genre ── */}
        <OptionalCard id="genre">
          <SectionHeader>Where it&apos;s strong and weak (by genre)</SectionHeader>
          <p className="text-sm mb-3" style={{ color: "var(--color-muted)" }}>
            Worst-predicted genres first — an honest look at where your taste is hardest to pin down. Small-<em>n</em> genres are noisy.
          </p>
          <div className="rounded-xl overflow-x-auto text-sm" style={{ boxShadow: "var(--shadow-card)", background: "var(--color-surface)" }}>
            <table className="w-full">
              <thead>
                <tr style={{ background: "var(--color-surface)", borderBottom: "1px solid var(--color-rule)" }}>
                  {(hasRaw
                    ? ["Genre", "n", "Your MAE", "Raw MAE", "Δ your−raw"]
                    : ["Genre", "n", "Your MAE"]
                  ).map((h) => (
                    <th key={h} className={`px-4 py-2 font-medium ${h === "Genre" ? "text-left" : "text-right"}`} style={{ color: "var(--color-muted)" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {mae_by_genre.map((row: TrackRecordGenreRow, i) => {
                  const rawMae = row.raw_mae;
                  const delta = rawMae != null ? row.honest_mae - rawMae : null;
                  return (
                    <tr key={row.genre} style={{ background: i % 2 === 0 ? "transparent" : "var(--color-surface)", borderTop: "1px solid var(--color-rule)" }}>
                      <td className="px-4 py-2" style={{ color: "var(--color-ink)" }}>{row.genre}</td>
                      <td className="px-4 py-2 text-right tabular-nums" style={{ color: "var(--color-muted)" }}>{row.n}</td>
                      <td className="px-4 py-2 text-right tabular-nums font-mono" style={{ color: "var(--color-ink)" }}>{f3(row.honest_mae)}</td>
                      {hasRaw && (
                        <>
                          <td className="px-4 py-2 text-right tabular-nums font-mono" style={{ color: "var(--color-muted)" }}>
                            {rawMae != null ? f3(rawMae) : "—"}
                          </td>
                          <td className="px-4 py-2 text-right tabular-nums font-mono" style={{ color: delta == null ? "var(--color-muted)" : Math.abs(delta) < 0.02 ? "var(--color-muted)" : delta < 0 ? "var(--color-sage)" : "var(--color-spine-c)" }}>
                            {delta == null ? "—" : (delta > 0 ? "+" : "") + f3(delta)}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {hasRaw && (
            <p className="text-xs mt-2" style={{ color: "var(--color-muted)" }}>
              Δ your−raw = the change in error from the author/genre bias-correction; negative (green) means the correction lowered error on your books.
            </p>
          )}
        </OptionalCard>

        {/* ── Interval coverage ── */}
        <OptionalCard id="band">
          <SectionHeader>Is the confidence band honest?</SectionHeader>
          <p className="text-sm mb-4" style={{ color: "var(--color-muted)" }}>
            The target coverage for this prediction band is {pct1(served.nominal)}. Here&apos;s how often it actually did, across your books.
          </p>
          <div className="rounded-xl px-4 py-4" style={{ boxShadow: "var(--shadow-card)", background: "var(--color-surface)" }}>
            <CoverageBar row={served} tone="var(--color-sage)" />
          </div>
          {served.measured != null && (
            <p className="text-xs mt-2" style={{ color: "var(--color-muted)" }}>
              Measured on {served.n ?? "—"} of your predictions: the density-bucketed conformal band covers {pct1(served.measured)} against its {pct1(served.nominal)} claim.
            </p>
          )}
        </OptionalCard>

        {/* ── Caveats ── */}
        <OptionalCard id="caveats">
          <SectionHeader>Caveats</SectionHeader>
          <ul className="flex flex-col gap-2">
            {caveats.map((c, i) => (
              <li key={i} className="text-xs pl-3 border-l-2" style={{ color: "var(--color-muted)", borderColor: "var(--color-rule)" }}>{c}</li>
            ))}
          </ul>
        </OptionalCard>
      </OrderedCards>

      <p className="text-xs mt-8" style={{ color: "var(--color-muted)" }}>
        Computed live from your prediction log ({headline.n_books} finished books). No walk-forward harness runs to serve this page.
      </p>
    </div>
  );
}
