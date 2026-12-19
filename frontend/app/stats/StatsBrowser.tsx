"use client";

import { OptionalCard } from "@/components/PageCards";
import { useFillPages } from "@/lib/use-fill-pages";
import { paceLine } from "@/lib/reading-pace";
import DnfYearCount from "@/components/DnfYearCount";
import { readIn, readsInYear, readYears } from "@/lib/reads";
import EmptyState from "@/components/EmptyState";
import { useMemo, useState } from "react";
import type { Book, BooksResponse, CombinedRankRow, CombinedStatsResponse } from "@/lib/types";
import type { TypeScope } from "@/lib/scope";
import RankingsView, { type RankingsTiers } from "@/components/views/RankingsView";
import { YearChart, NO_SELECTION, type ChartSelection, type ChartSummary, type GenreCount } from "./StatsClient";
import Glyph from "@/components/Glyph";
import MonthlyActivity from "./MonthlyActivity";
import BookCover from "@/components/BookCover";
import { useReadOnly } from "@/lib/readonly-context";
import ReadingGoal from "@/components/ReadingGoal";
import YearGlance from "./YearGlance";
import { biggestYearLine } from "@/lib/year-glance";

/**
 * The /stats page body: the latest year at a glance (YearGlance — four numbers,
 * the reading pace and the goal), the books-per-year chart under it with a
 * sentence headline, and the Rankings list under that, filtered by whatever
 * part of the chart is selected — a bar segment
 * ("Fiction · 2025"), a year, or a track. The chart replaces the old Fiction /
 * Nonfiction / All toggle and year tabs on this page. Selection is view state
 * only (not persisted); ?type= still seeds the starting track.
 */
export default function StatsBrowser({
  stats,
  period,
  fiction,
  nonfiction,
  combined,
  tiers,
  initialType = "all",
}: {
  period: { year: number; month: number };
  stats: CombinedStatsResponse;
  fiction: BooksResponse;
  nonfiction: BooksResponse;
  combined: CombinedRankRow[];
  tiers: RankingsTiers;
  initialType?: TypeScope;
}) {
  useFillPages();
  const readOnly = useReadOnly();
  const books = useMemo(() => [...fiction.books, ...nonfiction.books], [fiction.books, nonfiction.books]);
  const [rankingReset, setRankingReset] = useState(0);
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
  const prevBooks = latestYear ? stats.per_year.find((r) => r.year === latestYear.year - 1)?.books ?? 0 : 0;
  const headline = biggestYearLine(stats.per_year);
  const active = sel.kind !== "all" || sel.year != null || sel.genre != null;
  const label = [
    sel.genre ? sel.genre : sel.kind === "fiction" ? "Fiction" : sel.kind === "nonfiction" ? "Nonfiction" : "All books",
    sel.year != null ? String(sel.year) : null,
  ].filter(Boolean).join(" · ");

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
        body={readOnly ? "No books have been rated yet." : "Rate a book you've read and it lands here — ranked, tiered and counted. Bring in your Goodreads history to start with everything at once."}
        action={readOnly ? undefined : { label: "Add a book", href: "/add-book" }}
        secondary={readOnly ? undefined : { label: "Import from Goodreads", href: "/import" }}
      />
    );
  }

  const year = sel.year ?? latestYear?.year;
  const jump = (selection: ChartSelection) => {
    // The headline shortcuts promise the entire cohort in WA order.
    setRankingReset(n => n + 1);
    setSel(selection);
    document.getElementById("rankings")?.focus();
  };

  return (
    <div>
      {/* The latest year's four numbers, with the pace and the goal under them. */}
      {latestYear != null && (
        <YearGlance
          year={latestYear.year}
          books={latestYear.books}
          prevBooks={prevBooks}
          fiction={fiction.books}
          nonfiction={nonfiction.books}
          pace={paceLine(books, latestYear.year)}
          goal={
            <ReadingGoal
              year={latestYear.year}
              totals={{
                // The strip's own count, so the goal and the big number agree.
                books: latestYear.books,
                words: [...fiction.books, ...nonfiction.books]
                  .filter((b) => readIn(b, latestYear.year))
                  .reduce((n, b) => n + (b.words ?? 0), 0),
              }}
            />
          }
        />
      )}
      <OptionalCard id="month">
        {year != null ? (
          <MonthlyActivity books={books} year={year} period={period}
            onFocusYear={() => jump({ ...NO_SELECTION, year })} />
        ) : (
          <p className="text-sm text-(--color-muted) mb-4">No reading years recorded. All-time rankings are available below.</p>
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
            <DnfYearCount year={sel.year} className="mt-3" />
          </div>
        )}
      </OptionalCard>

      <OptionalCard id="leaders">
        {combined.length > 0 && (
          <button type="button" onClick={() => jump(NO_SELECTION)}
            className="w-full flex items-center justify-between gap-3 mb-5 text-left">
            <span className="shrink-0 text-sm font-semibold">
              All-time leaders
              <span className="block text-(--color-sage) mt-1">View all →</span>
            </span>
            <span className="flex gap-2 min-w-0 overflow-hidden py-1">
              {combined.slice(0, 5).map(b => (
                <span key={b.rank} className="shrink-0" title={b.title}>
                  <BookCover title={b.title} author={b.author} className="w-8 sm:w-10" />
                </span>
              ))}
            </span>
          </button>
        )}
      </OptionalCard>
      <section id="rankings" tabIndex={-1} className="scroll-mt-24">
        <div className="flex items-center justify-between gap-3 mb-3">
          <h2 className="section-title">Rankings</h2>
          {active && (
            <button
              type="button"
              onClick={() => setSel(NO_SELECTION)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-sm font-semibold"
              style={{ background: "var(--color-sage-light)", color: "var(--color-sage)" }}
              aria-label={`Showing ${label} — clear`}
            >
              {label}
              <Glyph name="close" size={12} strokeWidth={2.5} />
            </button>
          )}
        </div>
        <RankingsView
          key={rankingReset}
          embedded
          fiction={fiction}
          nonfiction={nonfiction}
          combined={combined}
          tiers={tiers}
          selection={sel}
        />
      </section>
    </div>
  );
}
