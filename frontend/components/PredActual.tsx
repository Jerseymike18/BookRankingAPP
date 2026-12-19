/* ── Predicted → actual on the 0–10 scale ──────────────────────────────────
   A hollow dot for the forecast, a filled one for the rating, joined by a line
   in the entry's drift colour. Both numbers are the logged ones, as printed. */
export default function PredActual({ pred, act, color }: { pred: number | null; act: number | null; color: string }) {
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
