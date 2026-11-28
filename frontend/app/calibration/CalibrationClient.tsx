"use client";

import { useState, useEffect } from "react";
import { runWalkforwardValidation, fetchResearcherComparison } from "@/lib/api";
import { READONLY } from "@/lib/readonly";
import type { CalibrationHealth, WalkforwardResult, ResearcherComparison } from "@/lib/types";
import { ProgressBar } from "@/components/ProgressBar";

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div
      className="comp-tile flex flex-col gap-1"
      style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
    >
      <span className="text-xs font-medium" style={{ color: "var(--color-muted)" }}>
        {label}
      </span>
      <span className="text-xl font-semibold tabular-nums" style={{ color: "var(--color-ink)" }}>
        {value}
      </span>
      {note && (
        <span className="text-xs" style={{ color: "var(--color-muted)" }}>
          {note}
        </span>
      )}
    </div>
  );
}

function SectionHeader({ children }: { children: React.ReactNode }) {
  return (
    <h2
      className="text-sm font-semibold uppercase tracking-wide mt-8 mb-3"
      style={{ color: "var(--color-muted)" }}
    >
      {children}
    </h2>
  );
}

function verdictColor(verdict: string): string {
  if (verdict === "strong" || verdict === "strong signal") return "var(--color-sage)";
  if (verdict === "okay" || verdict === "moderate") return "var(--color-ink)";
  return "var(--color-muted)";
}

function comparisonVerdictColor(verdict: string): string {
  if (verdict.includes("helps")) return "var(--color-sage)";
  if (verdict.includes("HURTS")) return "var(--color-spine-c)";
  return "var(--color-muted)";
}

function deltaColor(delta: number): string {
  if (delta > 0.05) return "var(--color-sage)";
  if (delta < -0.05) return "var(--color-spine-c)";
  return "var(--color-muted)";
}

export default function CalibrationClient({ health }: { health: CalibrationHealth }) {
  const [loo, setLoo] = useState<WalkforwardResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [comparison, setComparison] = useState<ResearcherComparison | null>(null);

  useEffect(() => {
    // Read-only: shows the last compare_researchers.py run if present, silent if not.
    fetchResearcherComparison()
      .then(setComparison)
      .catch(() => setComparison(null));
  }, []);

  async function handleRunLoo() {
    setRunning(true);
    setError(null);
    try {
      const result = await runWalkforwardValidation();
      setLoo(result);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Walk-forward validation failed");
    } finally {
      setRunning(false);
    }
  }

  const genres = Object.entries(health.genre_info).sort((a, b) =>
    a[0].localeCompare(b[0])
  );

  return (
    <main className="max-w-5xl mx-auto px-4 py-8">
      <h1 className="font-display text-3xl font-bold leading-tight mb-1" style={{ color: "var(--color-ink)" }}>
        Model Calibration
      </h1>
      <p className="text-sm mb-6" style={{ color: "var(--color-muted)" }}>
        Regression health metrics from the live engine ({health.n_books} rated books).
        {!READONLY && " Walk-forward accuracy requires a separate run — trigger it below."}
      </p>

      {/* ── Regression health ── */}
      <SectionHeader>Regression health</SectionHeader>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <Stat label="R²" value={health.r2.toFixed(4)} note="fit quality (1 = perfect)" />
        <Stat
          label="Residual SD"
          value={health.resid_sd.toFixed(4)}
          note="WA-vs-category fit residual — not a prediction interval"
        />
        <Stat label="Books" value={String(health.n_books)} />
      </div>
      <p className="text-xs mt-2" style={{ color: "var(--color-muted)" }}>
        Prediction intervals aren&apos;t derived from this residual — the Predict and
        Read-queue pages serve a density-bucketed conformal 80% interval calibrated on
        held-out residuals.
      </p>

      {/* ── Regression coefficients ── */}
      <SectionHeader>Regression coefficients</SectionHeader>
      <div
        className="rounded-xl overflow-hidden text-sm"
        style={{ boxShadow: "var(--shadow-card)", background: "var(--color-surface)" }}
      >
        <table className="w-full">
          <thead>
            <tr style={{ background: "var(--color-surface)", borderBottom: "1px solid var(--color-rule)" }}>
              <th className="px-4 py-2 text-left font-medium" style={{ color: "var(--color-muted)" }}>
                Term
              </th>
              <th className="px-4 py-2 text-right font-medium" style={{ color: "var(--color-muted)" }}>
                Coefficient
              </th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(health.coeffs).map(([k, v], i) => (
              <tr
                key={k}
                style={{
                  background: i % 2 === 0 ? "transparent" : "var(--color-surface)",
                  borderTop: "1px solid var(--color-rule)",
                }}
              >
                <td className="px-4 py-2 capitalize" style={{ color: "var(--color-ink)" }}>
                  {k}
                </td>
                <td
                  className="px-4 py-2 text-right tabular-nums font-mono"
                  style={{ color: "var(--color-ink)" }}
                >
                  {v >= 0 ? "+" : ""}
                  {v.toFixed(4)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* ── Per-genre bias ── */}
      <SectionHeader>Per-genre bias &amp; trust</SectionHeader>
      <div
        className="rounded-xl overflow-hidden text-sm"
        style={{ boxShadow: "var(--shadow-card)", background: "var(--color-surface)" }}
      >
        <table className="w-full">
          <thead>
            <tr style={{ background: "var(--color-surface)", borderBottom: "1px solid var(--color-rule)" }}>
              {["Genre", "n", "Bias", "Trust"].map((h) => (
                <th
                  key={h}
                  className={`px-4 py-2 font-medium ${h === "Genre" ? "text-left" : "text-right"}`}
                  style={{ color: "var(--color-muted)" }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {genres.map(([genre, info], i) => (
              <tr
                key={genre}
                style={{
                  background: i % 2 === 0 ? "transparent" : "var(--color-surface)",
                  borderTop: "1px solid var(--color-rule)",
                }}
              >
                <td className="px-4 py-2" style={{ color: "var(--color-ink)" }}>
                  {genre}
                </td>
                <td className="px-4 py-2 text-right tabular-nums" style={{ color: "var(--color-muted)" }}>
                  {info.n}
                </td>
                <td
                  className="px-4 py-2 text-right tabular-nums font-mono"
                  style={{
                    color:
                      Math.abs(info.bias) < 0.05
                        ? "var(--color-muted)"
                        : Math.abs(info.bias) < 0.2
                        ? "var(--color-ink)"
                        : "var(--color-sage)",
                  }}
                >
                  {info.bias >= 0 ? "+" : ""}
                  {info.bias.toFixed(4)}
                </td>
                <td
                  className="px-4 py-2 text-right tabular-nums"
                  style={{ color: "var(--color-ink)" }}
                >
                  {(info.trust * 100).toFixed(0)}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* ── Walk-forward section (write/compute — hidden on a read-only deploy) ── */}
      {!READONLY && (
      <>
      <SectionHeader>Walk-forward accuracy</SectionHeader>
      <p className="text-sm mb-4" style={{ color: "var(--color-muted)" }}>
        Your books are replayed in read order, and each one is predicted by an engine fit{" "}
        <em>only on the books read before it</em> — no future leakage, unlike leave-one-out.
        The first few books are burn-in (training only). This is slow — it refits the engine
        once per evaluated book.
      </p>

      {!loo && (
        <button
          onClick={handleRunLoo}
          disabled={running}
          className="px-4 py-2 rounded-md text-sm font-medium transition-colors"
          style={{
            background: running ? "var(--color-rule)" : "var(--color-sage-light)",
            color: running ? "var(--color-muted)" : "var(--color-sage)",
            border: "1px solid var(--color-rule)",
            cursor: running ? "not-allowed" : "pointer",
          }}
        >
          {running ? "Running walk-forward validation…" : "Run walk-forward validation"}
        </button>
      )}

      {running && (
        // A full chronological backtest over the library — one fold per rated
        // book, no per-fold progress reported back, so the bar is indeterminate.
        <ProgressBar
          className="mt-3"
          label="Re-predicting every book from what was knowable at the time…"
          hint="This runs the whole backtest — expect it to take a while on a large library."
        />
      )}

      {error && (
        <p className="mt-3 text-sm" style={{ color: "var(--color-spine-c)" }}>
          {error}
        </p>
      )}

      {loo && (
        <div>
          {/* Headline */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
            <Stat
              label="Engine MAE"
              value={loo.engine_mae.toFixed(3)}
              note={`naive baseline: ${loo.naive_mae.toFixed(3)}`}
            />
            <Stat
              label="vs. naive"
              value={`${loo.improvement_pct.toFixed(0)}% better`}
              note="naive = past-only mean"
            />
            <Stat
              label="Within ±0.5"
              value={`${(loo.within_0_5 * 100).toFixed(0)}%`}
              note="of books"
            />
            <Stat
              label="Within ±1.0"
              value={`${(loo.within_1_0 * 100).toFixed(0)}%`}
              note="of books"
            />
          </div>
          <p className="text-xs mb-6" style={{ color: "var(--color-muted)" }}>
            Evaluated {loo.n_evaluated} of {loo.n_books} books in read order (first {loo.burn_in}{" "}
            are burn-in, training only
            {loo.n_unordered > 0 &&
              `; ${loo.n_unordered} without read-order data were placed last`}
            ).
          </p>

          {/* Bias correction */}
          <div
            className="rounded-xl px-4 py-3 text-sm mb-6"
            style={{ boxShadow: "var(--shadow-card)", background: "var(--color-surface)" }}
          >
            <span className="font-medium" style={{ color: "var(--color-ink)" }}>
              Bias correction on held-out books:&nbsp;
            </span>
            <span style={{ color: loo.bias_helps ? "var(--color-sage)" : "var(--color-muted)" }}>
              {loo.bias_helps
                ? `helps by ${loo.bias_delta.toFixed(4)} MAE (${((loo.bias_delta / loo.no_bias_mae) * 100).toFixed(1)}% improvement)`
                : loo.bias_delta < 0
                ? `hurts by ${(-loo.bias_delta).toFixed(4)} MAE out-of-sample`
                : "no measurable difference"}
            </span>
          </div>

          {/* Per-genre */}
          <h3 className="text-sm font-semibold mb-2" style={{ color: "var(--color-muted)" }}>
            Per-genre accuracy
          </h3>
          <div
            className="rounded-xl overflow-hidden text-sm mb-6"
            style={{ boxShadow: "var(--shadow-card)", background: "var(--color-surface)" }}
          >
            <table className="w-full">
              <thead>
                <tr style={{ background: "var(--color-surface)", borderBottom: "1px solid var(--color-rule)" }}>
                  {["Genre", "n", "MAE", "Verdict"].map((h) => (
                    <th
                      key={h}
                      className={`px-4 py-2 font-medium ${h === "Genre" || h === "Verdict" ? "text-left" : "text-right"}`}
                      style={{ color: "var(--color-muted)" }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loo.per_genre.map((row, i) => (
                  <tr
                    key={row.genre}
                    style={{
                      background: i % 2 === 0 ? "transparent" : "var(--color-surface)",
                      borderTop: "1px solid var(--color-rule)",
                    }}
                  >
                    <td className="px-4 py-2" style={{ color: "var(--color-ink)" }}>
                      {row.genre}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums" style={{ color: "var(--color-muted)" }}>
                      {row.n}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums font-mono" style={{ color: "var(--color-ink)" }}>
                      {row.mae.toFixed(3)}
                    </td>
                    <td className="px-4 py-2" style={{ color: verdictColor(row.verdict) }}>
                      {row.verdict}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Per-component */}
          <h3 className="text-sm font-semibold mb-2" style={{ color: "var(--color-muted)" }}>
            Per-component predictability
          </h3>
          <p className="text-xs mb-2" style={{ color: "var(--color-muted)" }}>
            Lower MAE = more predictable from author/genre analogs alone.
            High-MAE components are where researched scores add the most value.
          </p>
          <div
            className="rounded-xl overflow-hidden text-sm"
            style={{ boxShadow: "var(--shadow-card)", background: "var(--color-surface)" }}
          >
            <table className="w-full">
              <thead>
                <tr style={{ background: "var(--color-surface)", borderBottom: "1px solid var(--color-rule)" }}>
                  {["Component", "MAE", "n", "Verdict"].map((h) => (
                    <th
                      key={h}
                      className={`px-4 py-2 font-medium ${h === "Component" || h === "Verdict" ? "text-left" : "text-right"}`}
                      style={{ color: "var(--color-muted)" }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loo.per_component.map((row, i) => (
                  <tr
                    key={row.component}
                    style={{
                      background: i % 2 === 0 ? "transparent" : "var(--color-surface)",
                      borderTop: "1px solid var(--color-rule)",
                    }}
                  >
                    <td className="px-4 py-2" style={{ color: "var(--color-ink)" }}>
                      {row.component}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums font-mono" style={{ color: "var(--color-ink)" }}>
                      {row.mae.toFixed(3)}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums" style={{ color: "var(--color-muted)" }}>
                      {row.n}
                    </td>
                    <td className="px-4 py-2" style={{ color: verdictColor(row.verdict) }}>
                      {row.verdict}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <button
            onClick={handleRunLoo}
            disabled={running}
            className="mt-4 px-3 py-1.5 rounded-md text-sm font-medium transition-colors"
            style={{
              background: "transparent",
              color: "var(--color-muted)",
              border: "1px solid var(--color-rule)",
              cursor: "pointer",
            }}
          >
            Re-run walk-forward
          </button>
        </div>
      )}
      </>
      )}

      {/* ── Researcher comparison (read-only; from compare_researchers.py) ── */}
      {comparison && (
        <div>
          <SectionHeader>Researcher comparison — memory vs web-grounded</SectionHeader>
          <p className="text-sm mb-1" style={{ color: "var(--color-muted)" }}>
            Per-component MAE on the same blind {comparison.n_common}-book sample, scored by the
            memory-based researcher vs the web-grounded one — same rubric and model (
            {comparison.model}); the only difference is web retrieval of reader reviews.
          </p>
          <p className="text-xs mb-4" style={{ color: "var(--color-muted)" }}>
            delta = memory MAE − grounded MAE. Positive = web-grounding lowers error (trust the
            crowd); negative = grounding raises error (trust the reader&apos;s own analogs). LOO =
            leave-one-out MAE (lower = already well-predicted).
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
            <Stat label="WA MAE (memory)" value={comparison.wa_mae.memory.toFixed(3)} />
            <Stat
              label="WA MAE (grounded)"
              value={comparison.wa_mae.grounded.toFixed(3)}
              note={`delta ${comparison.wa_mae.delta >= 0 ? "+" : ""}${comparison.wa_mae.delta.toFixed(3)}`}
            />
            <Stat label="Blind sample" value={`${comparison.n_common} books`} note="scored by both" />
            <Stat
              label="Crowd / Reader / Neutral"
              value={`${comparison.trust_crowd.length} / ${comparison.trust_analogs.length} / ${comparison.neutral.length}`}
              note="components"
            />
          </div>

          <div
            className="rounded-xl overflow-hidden text-sm mb-6"
            style={{ boxShadow: "var(--shadow-card)", background: "var(--color-surface)" }}
          >
            <table className="w-full">
              <thead>
                <tr style={{ background: "var(--color-surface)", borderBottom: "1px solid var(--color-rule)" }}>
                  {["Component", "mem MAE", "web MAE", "delta", "Verdict", "LOO"].map((h) => (
                    <th
                      key={h}
                      className={`px-4 py-2 font-medium ${h === "Component" || h === "Verdict" ? "text-left" : "text-right"}`}
                      style={{ color: "var(--color-muted)" }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {comparison.components.map((row, i) => (
                  <tr
                    key={row.component}
                    style={{
                      background: i % 2 === 0 ? "transparent" : "var(--color-surface)",
                      borderTop: "1px solid var(--color-rule)",
                    }}
                  >
                    <td className="px-4 py-2" style={{ color: "var(--color-ink)" }}>
                      {row.component}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums font-mono" style={{ color: "var(--color-ink)" }}>
                      {row.memory_mae.toFixed(3)}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums font-mono" style={{ color: "var(--color-ink)" }}>
                      {row.grounded_mae.toFixed(3)}
                    </td>
                    <td
                      className="px-4 py-2 text-right tabular-nums font-mono"
                      style={{ color: deltaColor(row.delta) }}
                    >
                      {row.delta >= 0 ? "+" : ""}
                      {row.delta.toFixed(3)}
                    </td>
                    <td className="px-4 py-2" style={{ color: comparisonVerdictColor(row.verdict) }}>
                      {row.verdict}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums font-mono" style={{ color: "var(--color-muted)" }}>
                      {row.loo_mae === null ? "—" : row.loo_mae.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div
              className="rounded-xl px-4 py-3 text-sm"
              style={{ boxShadow: "var(--shadow-card)", background: "var(--color-surface)" }}
            >
              <div className="font-medium mb-1" style={{ color: "var(--color-sage)" }}>
                Trust the crowd — web-ground these
              </div>
              <p style={{ color: "var(--color-muted)" }}>
                {comparison.trust_crowd.length ? comparison.trust_crowd.join(", ") : "none"}
              </p>
            </div>
            <div
              className="rounded-xl px-4 py-3 text-sm"
              style={{ boxShadow: "var(--shadow-card)", background: "var(--color-surface)" }}
            >
              <div className="font-medium mb-1" style={{ color: "var(--color-spine-c)" }}>
                Trust the reader&apos;s own analogs — don&apos;t web-ground these
              </div>
              <p style={{ color: "var(--color-muted)" }}>
                {comparison.trust_analogs.length ? comparison.trust_analogs.join(", ") : "none"}
              </p>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
