/**
 * One component (or category) score out of 10: the label, the number, and a
 * thin meter filled to the score — so a grid of them reads at a glance instead
 * of as a wall of numbers. Display only; the value is shown exactly as given.
 * A stored 0 means "not scored" (CLAUDE.md), shown as "—" with an empty meter.
 */
export default function ScoreTile({
  label,
  value,
  digits = 1,
}: {
  label: string;
  value: number | null | undefined;
  digits?: number;
}) {
  const scored = value != null && value !== 0 && Number.isFinite(value);
  const pct = scored ? Math.min(10, Math.max(0, value)) * 10 : 0;
  return (
    <div className="score-tile" title={scored ? `${label}: ${value.toFixed(2)}` : `${label}: not scored`}>
      <div className="score-tile-top">
        <span className="score-tile-label">{label}</span>
        <span className={`score-tile-value${scored ? "" : " is-empty"}`}>
          {scored ? value.toFixed(digits) : "—"}
        </span>
      </div>
      <span className="score-tile-meter" aria-hidden="true">
        <span style={{ width: `${pct}%` }} />
      </span>
    </div>
  );
}

/** The grid the tiles sit in — wide enough for a label beside its number. */
export const SCORE_GRID_STYLE = { gridTemplateColumns: "repeat(auto-fill, minmax(8.5rem, 1fr))" } as const;
