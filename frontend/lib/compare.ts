/**
 * HEAD-TO-HEAD COMPARE — two rated books side by side, category by category
 * and component by component. Presentation only: every value is the server's
 * (a book's category averages and stored component scores). The only arithmetic
 * is the difference between two shown values, for highlighting; nothing is
 * re-scored, re-weighted or averaged.
 *
 * A stored 0 (or null) means "not scored": it shows as "—" and never wins.
 */
import type { Book } from "@/lib/types";

export type Side = number | null;
export type CompRow = { comp: string; a: Side; b: Side; diff: number | null };
export type CatRow = { category: string; a: Side; b: Side; diff: number | null; comps: CompRow[] };

export type Comparison = {
  rows: CatRow[];
  /** Categories each book leads (scored on both sides, strictly higher). */
  leads: { a: number; b: number; even: number };
  /** Components with the largest gap, biggest first (both sides scored). */
  biggest: (CompRow & { category: string })[];
  /** a.wa − b.wa, as the server gave them. */
  waDiff: number;
  sameGenre: boolean;
};

const scored = (v: number | null | undefined): Side =>
  v != null && Number.isFinite(v) && v > 0 ? v : null;
const gap = (a: Side, b: Side) => (a != null && b != null ? a - b : null);

/** Differences below this read as even (scores are stored to 0.01). */
export const EVEN = 0.005;

/**
 * `showCategory(book, category)` says whether a category applies to that book
 * (the worldbuilding mask): a category neither book has is dropped; one only
 * one book has shows "—" on the other side.
 */
export function compareBooks(
  a: Book,
  b: Book,
  categoryOrder: string[],
  showCategory: (book: Book, category: string) => boolean = () => true,
  topN = 3,
): Comparison {
  const rows: CatRow[] = [];
  for (const category of categoryOrder) {
    const hasA = showCategory(a, category), hasB = showCategory(b, category);
    if (!hasA && !hasB) continue;
    const compsA = a.components?.[category] ?? {}, compsB = b.components?.[category] ?? {};
    const names = [...Object.keys(compsA), ...Object.keys(compsB).filter((c) => !(c in compsA))];
    const comps = names.map((comp) => {
      const va = hasA ? scored(compsA[comp]) : null, vb = hasB ? scored(compsB[comp]) : null;
      return { comp, a: va, b: vb, diff: gap(va, vb) };
    });
    const ca = hasA ? scored(a.category_avgs?.[category]) : null;
    const cb = hasB ? scored(b.category_avgs?.[category]) : null;
    rows.push({ category, a: ca, b: cb, diff: gap(ca, cb), comps });
  }
  const leads = { a: 0, b: 0, even: 0 };
  for (const r of rows) {
    if (r.diff == null) continue;
    if (Math.abs(r.diff) < EVEN) leads.even += 1;
    else if (r.diff > 0) leads.a += 1;
    else leads.b += 1;
  }
  const biggest = rows
    .flatMap((r) => r.comps.map((c) => ({ ...c, category: r.category })))
    .filter((c) => c.diff != null && Math.abs(c.diff) >= EVEN)
    .sort((x, y) => Math.abs(y.diff!) - Math.abs(x.diff!))
    .slice(0, topN);
  return {
    rows,
    leads,
    biggest,
    waDiff: (a.wa ?? 0) - (b.wa ?? 0),
    sameGenre: (a.genre ?? "").trim() === (b.genre ?? "").trim(),
  };
}

/** "+1.50" / "−0.25" / "even". */
export function fmtDiff(d: number | null, digits = 2): string {
  if (d == null) return "";
  if (Math.abs(d) < EVEN) return "even";
  return `${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(digits)}`;
}
