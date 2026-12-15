import type { DnfBook } from "./types";

/** DNF books in `year` (every year when null). */
export function dnfIn(books: DnfBook[], year: number | null): DnfBook[] {
  return year == null ? books : books.filter((b) => b.year === year);
}

/** The shelf grouped by the year each book was abandoned, newest year first. */
export function dnfByYear(books: DnfBook[]): { year: number; books: DnfBook[] }[] {
  const m = new Map<number, DnfBook[]>();
  for (const b of books) m.set(b.year, [...(m.get(b.year) ?? []), b]);
  return [...m.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, list]) => ({
      year,
      books: [...list].sort((a, b) => (b.month ?? 0) - (a.month ?? 0) || b.recorded_at.localeCompare(a.recorded_at)),
    }));
}

/** "Stopped at 35%" / "Stopped in March" style label pieces. */
export function dnfWhen(b: Pick<DnfBook, "year" | "month">): string {
  if (b.month == null) return String(b.year);
  const m = new Date(2000, b.month - 1, 1).toLocaleString("en-US", { month: "short" });
  return `${m} ${b.year}`;
}
