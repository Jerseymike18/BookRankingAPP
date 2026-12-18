"use client";

/** The served conformal 80% interval drawn on a 5–10 score scale: a band from
 *  low to high with the point estimate marked. Presentation only — all three
 *  numbers arrive from the server exactly as the text line below prints them.
 *  5–10 rather than 0–10 because predictions live in the upper half, where the
 *  full scale squeezed the band into a sliver; anything under 5 pins to the
 *  left edge (the exact figures are still in the text line). */
const LO = 5;
const HI = 10;

export default function IntervalBar({ point, low, high, reveal = false, tone }: {
  point: number;
  low: number;
  high: number;
  /** Draw the band out from the point on mount (the Predict result reveal). */
  reveal?: boolean;
  /** "forest": on a forest fill (the Stats featured card) — light track and ticks. */
  tone?: "forest";
}) {
  const pct = (v: number) => `${((Math.min(HI, Math.max(LO, v)) - LO) / (HI - LO)) * 100}%`;
  return (
    <div aria-hidden="true" className="pt-1">
      <div className={`interval-track${reveal ? " is-reveal" : ""}${tone === "forest" ? " is-forest" : ""}`}>
        <span className="interval-band" style={{ left: pct(low), width: `calc(${pct(high)} - ${pct(low)})` }} />
        <span className="interval-point" style={{ left: pct(point) }} />
      </div>
      <div
        className="flex justify-between text-xs tabular-nums mt-1.5"
        style={{ color: tone === "forest" ? "var(--color-on-forest-muted)" : "var(--color-muted)" }}
      >
        <span>{LO}</span>
        <span>{HI}</span>
      </div>
    </div>
  );
}
