"use client";

/** The served conformal 80% interval drawn on the 0–10 score scale: a band from
 *  low to high with the point estimate marked. Presentation only — all three
 *  numbers arrive from the server exactly as the text line below prints them. */
export default function IntervalBar({ point, low, high }: { point: number; low: number; high: number }) {
  const pct = (v: number) => `${(Math.min(10, Math.max(0, v)) / 10) * 100}%`;
  return (
    <div aria-hidden="true" className="pt-1">
      <div className="interval-track">
        <span className="interval-band" style={{ left: pct(low), width: `calc(${pct(high)} - ${pct(low)})` }} />
        <span className="interval-point" style={{ left: pct(point) }} />
      </div>
      <div className="flex justify-between text-xs tabular-nums mt-1.5" style={{ color: "var(--color-muted)" }}>
        <span>0</span>
        <span>5</span>
        <span>10</span>
      </div>
    </div>
  );
}
