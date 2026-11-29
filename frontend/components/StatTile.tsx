import CountUp from "@/components/CountUp";

/**
 * STAT TILE — the one dashboard number card: a small label, the big number
 * (counted up on first view, always landing on the exact text given), an
 * optional footnote and an optional visual beneath. Shared by Stats,
 * Analytics, Track Record, Methodology and Calibration so every page's
 * headline numbers look the same. Presentation only.
 */
export default function StatTile({
  label,
  value,
  note,
  children,
}: {
  label: string;
  /** Already formatted ("0.589", "1,204", "—"). */
  value: string;
  note?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div
      className="rounded-2xl p-4 flex flex-col gap-1 min-w-0"
      style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
    >
      <span className="text-xs font-medium" style={{ color: "var(--color-muted)" }}>{label}</span>
      <span
        className="font-display text-2xl sm:text-3xl font-bold leading-none tabular-nums mt-0.5 whitespace-nowrap truncate"
        style={{ color: "var(--color-ink)" }}
      >
        <CountUp text={value} />
      </span>
      {note && <span className="text-xs mt-1" style={{ color: "var(--color-faint)" }}>{note}</span>}
      {children}
    </div>
  );
}
