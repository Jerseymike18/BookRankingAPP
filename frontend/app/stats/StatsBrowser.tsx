"use client";

import { OrderedCards, OptionalCard } from "@/components/PageCards";
import { useFillPages } from "@/lib/use-fill-pages";
import DnfYearCount from "@/components/DnfYearCount";
import { readIn, readsInYear, readYears } from "@/lib/reads";
import EmptyState from "@/components/EmptyState";
import { useMemo, useState } from "react";
import Link from "next/link";
import type { Book, BooksResponse, CombinedRankRow, CombinedStatsResponse } from "@/lib/types";
import type { TypeScope } from "@/lib/scope";
import { filterLabel, rankingsHref } from "@/lib/rankings-link";
import { YearChart, NO_SELECTION, type ChartSelection, type ChartSummary, type GenreCount } from "./StatsClient";
import MonthlyActivity from "./MonthlyActivity";
import { LatestYearGlance } from "./YearGlance";
import BookCover from "@/components/BookCover";
import { useReadOnly } from "@/lib/readonly-context";
import { biggestYearLine } from "@/lib/year-glance";
import { topRanked } from "@/lib/home-glimpses";
import { historyHref } from "@/lib/reading-history";

/**
 * The /stats page body: the latest year at a glance (four numbers, the pace
 * and the goal), the month-by-month strip, the books-per-year chart with a
 * sentence headline and the all-time leaders. Picking part of the chart — a
 * bar segment ("Fiction · 2025"), a year or a track — sets the summary strip
 * under it, and its link opens /rankings filtered the same way
 * (lib/rankings-link). Selection is view state only (not persisted); ?type=
 * seeds the starting track.
 */
export default function StatsBrowser({
  stats,
  period,
  fiction,
  nonfiction,
  combined,
  initialType = "all",
}: {
  period: { year: number; month: number };
  stats: CombinedStatsResponse;
  fiction: BooksResponse;
  nonfiction: BooksResponse;
  combined: CombinedRankRow[];
  initialType?: TypeScope;
}) {
  useFillPages();
  const readOnly = useReadOnly();
  const books = useMemo(() => [...fiction.books, ...nonfiction.books], [fiction.books, nonfiction.books]);
  const [sel, setSel] = useState<ChartSelection>({ kind: initialType, year: null, genre: null });
  // Fiction books per genre per year — the genre bands in each fiction stack.
  const genreCounts = useMemo<GenreCount[]>(() => {
    const m = new Map<string, GenreCount>();
    for (const b of fiction.books) {
      if (!b.genre) continue;
      // A reread counts in every year it was read.
      for (const y of readYears(b)) {
        const k = `${y}|${b.genre}`;
        const c = m.get(k) ?? { year: y, genre: b.genre, books: 0 };
        c.books += readsInYear(b, y);
        m.set(k, c);
      }
    }
    return [...m.values()];
  }, [fiction.books]);
  const latestYear = stats.per_year.reduce<(typeof stats.per_year)[number] | null>(
    (m, r) => (m == null || r.year > m.year ? r : m), null);
  const headline = biggestYearLine(stats.per_year);
  const active = sel.kind !== "all" || sel.year != null || sel.genre != null;
  const label = filterLabel(sel);

  // The strip under the chart follows the selection: every read book when
  // nothing is picked, else just the picked track and/or year.
  const summary = useMemo<ChartSummary[]>(() => {
    const inYear = (b: Book) => sel.year == null || readIn(b, sel.year);
    const sum = (lbl: string, f: Book[], nf: Book[], split: boolean): ChartSummary => {
      const all = [...f, ...nf];
      const was = all.map((b) => b.wa).filter((w) => Number.isFinite(w) && w > 0);
      const years = new Set(all.flatMap((b) => readYears(b)));
      return {
        label: lbl,
        books: all.length,
        fiction: split ? f.length : null,
        nonfiction: split ? nf.length : null,
        words: all.reduce((n, b) => n + (b.words ?? 0), 0),
        pages: all.reduce((n, b) => n + (b.pages ?? 0), 0),
        years: sel.year == null ? years.size : null,
        avgWa: was.length ? was.reduce((x, w) => x + w, 0) / was.length : null,
      };
    };
    const f = fiction.books.filter((b) => inYear(b) && (sel.genre == null || b.genre === sel.genre));
    const nf = nonfiction.books.filter(inYear);
    if (sel.kind === "fiction") return [sum(label, f, [], false)];
    if (sel.kind === "nonfiction") return [sum(label, [], nf, false)];
    // Both tracks in view (a whole year, or nothing picked = all time): one
    // strip per track, so each has its own figures.
    const when = sel.year != null ? String(sel.year) : "All time";
    return [
      sum(`Fiction · ${when}`, f, [], false),
      sum(`Nonfiction · ${when}`, [], nf, false),
    ].filter((r) => r.books > 0);
  }, [sel, label, fiction.books, nonfiction.books]);

  if (fiction.books.length === 0 && nonfiction.books.length === 0) {
    return (
      <EmptyState
        title="Your library is empty"
        body={readOnly ? "No books have been rated yet." : "Rate a book you've read and it lands here — ranked, tiered and counted. Bring in your Goodreads or StoryGraph history to start with everything at once."}
        action={readOnly ? undefined : { label: "Add a book", href: "/add-book" }}
        secondary={readOnly ? undefined : { label: "Import your library", href: "/import" }}
      />
    );
  }

  const year = sel.year ?? latestYear?.year;

  return (
    <div>
      {/* The latest year's four numbers, with the pace and the goal under them. */}
      <LatestYearGlance stats={stats} fiction={fiction.books} nonfiction={nonfiction.books} />
      <OrderedCards>
        <OptionalCard id="month">
          {year != null ? (
            <MonthlyActivity books={books} year={year} period={period}
              rankings={rankingsHref({ ...NO_SELECTION, year })} />
          ) : (
            <p className="text-sm text-(--color-muted) mb-4">No reading years recorded yet. <Link href="/rankings" className="font-semibold text-(--color-sage)">See your rankings →</Link></p>
          )}
        </OptionalCard>
        <OptionalCard id="year">
          {stats.per_year.length > 0 && (
            <div className="mb-8">
              <YearChart
                rows={stats.per_year}
                selection={sel}
                onSelect={setSel}
                summary={summary}
                genres={genreCounts}
                headline={headline && (
                  <>
                    <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--color-muted)" }}>
                      Books by year
                    </p>
                    <p className="font-display text-xl sm:text-2xl font-semibold leading-snug mt-1" style={{ color: "var(--color-ink)" }}>
                      {headline}
                    </p>
                  </>
                )}
              />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <DnfYearCount year={sel.year} />
                <Link href={historyHref("timeline", sel.year, sel.kind)} className="text-sm font-semibold text-(--color-sage) py-1">
                  {sel.year != null ? `Explore ${sel.year} in Reading History →` : "Explore Reading History →"}
                </Link>
                <Link href={rankingsHref(sel)} className="ml-auto text-sm font-semibold text-(--color-sage) py-1">
                  {active ? `${label} in Rankings →` : "See all rankings →"}
                </Link>
              </div>
            </div>
          )}
        </OptionalCard>

        <OptionalCard id="leaders">
          {combined.length > 0 && (
            <Link href="/rankings"
              className="w-full flex items-center justify-between gap-3 mb-5 text-left no-underline text-(--color-ink)">
              <span className="shrink-0 text-sm font-semibold">
                All-time leaders
                <span className="block text-(--color-sage) mt-1">View all →</span>
              </span>
              <span className="flex gap-2 min-w-0 overflow-hidden py-1">
                {topRanked(combined, 5).map(b => (
                  <span key={`${b.type}:${b.title}`} className="shrink-0" title={b.title}>
                    <BookCover title={b.title} author={b.author} className="w-8 sm:w-10" />
                  </span>
                ))}
              </span>
            </Link>
          )}
        </OptionalCard>
      </OrderedCards>
    </div>
  );
}
