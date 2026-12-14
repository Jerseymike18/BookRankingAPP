/**
 * REREADS on the year views (owner, 2026-12-14): a reread book counts in the
 * year of every read. Its own `year_read` is the latest read; `earlier_reads`
 * holds the rest. The book keeps its latest scores in every year. Pure helpers.
 */
import type { Book } from "@/lib/types";

type Readable = Pick<Book, "year_read"> & { earlier_reads?: Book["earlier_reads"] };

/** Every year the book was read, latest read's year first, no duplicates. */
export function readYears(b: Readable): number[] {
  const ys = [b.year_read, ...(b.earlier_reads ?? []).map((r) => r.year_read)];
  return [...new Set(ys.filter((y): y is number => y != null))];
}

/** Whether the book was read in `year` (any read). */
export function readIn(b: Readable, year: number): boolean {
  return b.year_read === year || (b.earlier_reads ?? []).some((r) => r.year_read === year);
}

/** Whether `year` is this book's latest read AND it has earlier ones — the year
 *  to mark it "Reread". With no year given: whether it has been reread at all. */
export function isRereadIn(b: Readable, year?: number | null): boolean {
  const reread = (b.earlier_reads?.length ?? 0) > 0;
  return year == null ? reread : reread && b.year_read === year;
}

/** How many reads fall in `year` (a book read twice in one year counts twice). */
export function readsInYear(b: Readable, year: number): number {
  return (b.year_read === year ? 1 : 0) + (b.earlier_reads ?? []).filter((r) => r.year_read === year).length;
}
