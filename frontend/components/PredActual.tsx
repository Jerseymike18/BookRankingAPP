/* ── Predicted → actual on the 0–10 scale ──────────────────────────────────
   A hollow dot for the forecast, a filled one for the rating, joined by a line
   in the entry's drift colour. Both numbers are the logged ones, as printed.
   With `band`, the served 80% range (wa_low–wa_high) shades the track behind
   them. Used by the Delta Log cards and the home page's Latest verdict. */
export default function PredActual({ pred, act, color, band, className = "mt-3" }: {
  pred: number | null;
  act: number | null;
  color: string;
  band?: { low: number; high: number } | null;
  className?: string;
}) {
  if (pred == null || act == null) return null;
  const pct = (v: number) => (Math.min(10, Math.max(0, v)) / 10) * 100;
  const lo = Math.min(pct(pred), pct(act));
  const hi = Math.max(pct(pred), pct(act));
  return (
    <div className={`relative h-4 ${className}`} aria-hidden="true">
      <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full" style={{ background: "var(--color-surface-2)" }} />
      {band && (
        <div className="absolute top-1/2 h-2.5 -translate-y-1/2 rounded-full"
          style={{ left: `${pct(band.low)}%`, width: `${pct(band.high) - pct(band.low)}%`,
            background: "color-mix(in srgb, var(--color-sage) 22%, transparent)" }}
          title={`80% range ${band.low.toFixed(2)}–${band.high.toFixed(2)}`} />
      )}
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
