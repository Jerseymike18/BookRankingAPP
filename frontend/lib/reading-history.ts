import type { TypeScope } from "@/lib/scope";
import type { Book, BookKind, TimelineResponse, TimelineRow } from "@/lib/types";
import { readYears } from "@/lib/reads";

export type HistoryView = "timeline" | "calendar" | "review";

export function timelineHistoryView(raw: string | null): Exclude<HistoryView, "review"> {
  return raw === "calendar" ? "calendar" : "timeline";
}

/** A real year selection survives a change of view or shelf. All years is
 *  available in Timeline only; the single-year views fall back to the latest
 *  available year. Invalid or missing years never create a phantom review. */
export function historyYear(
  raw: string | null,
  years: readonly number[],
  view: HistoryView,
  latest?: number,
): number | null {
  const chosen = raw && /^\d{4}$/.test(raw) ? Number(raw) : null;
  if (chosen != null && years.includes(chosen)) return chosen;
  if (view === "timeline") return null;
  return latest != null && years.includes(latest) ? latest : years.length ? Math.max(...years) : null;
}

/** The existing route paths deliberately remain: card customizations are
 *  stored by path. All three views are one destination in the app shell. */
export function historyHref(view: HistoryView, year: number | null, type: TypeScope): string {
  const path = view === "review" ? "/year-in-review" : "/timeline";
  const params = new URLSearchParams({ type });
  if (view === "calendar") params.set("view", "calendar");
  if (year != null) params.set("year", String(year));
  else if (view === "timeline") params.set("year", "all");
  return path + "?" + params.toString();
}

/** Select only existing served rows: no counts, averages or ratings change. */
export function historyTimeline(data: TimelineResponse, year: number | null): TimelineResponse {
  if (year == null) return data;
  return {
    ...data,
    rows: data.rows.filter((row) => row.year === year),
    months: data.months?.filter((row) => row.year === year),
    month_books: data.month_books && Object.fromEntries(
      Object.entries(data.month_books).filter(([key]) => key.startsWith(year + "-")),
    ),
  };
}

export function historyYearChoices(rows: readonly TimelineRow[]) {
  return [...rows].sort((a, b) => a.year - b.year)
    .map(({ year, books }) => ({ id: String(year), label: String(year), count: books }));
}

/** Cover strips show a title once in each year it was read, including earlier
 * reads. Counts and averages remain the served timeline's own numbers. */
export type HistoryBook = { title: string; author: string; wa: number; kind?: BookKind; pages?: number | null };
type HistorySourceBook = Pick<Book, "title" | "author" | "wa" | "pages" | "year_read" | "earlier_reads"> & { kind?: BookKind };

export function historyBooksByYear(books: HistorySourceBook[], kind?: BookKind): Record<number, HistoryBook[]> {
  const out: Record<number, HistoryBook[]> = {};
  for (const b of books) {
    for (const year of readYears(b)) {
      (out[year] ??= []).push({ title: b.title, author: b.author, wa: b.wa, kind: b.kind ?? kind, pages: b.pages });
    }
  }
  for (const list of Object.values(out)) list.sort((a, b) => b.wa - a.wa);
  return out;
}
