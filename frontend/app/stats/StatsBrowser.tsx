"use client";

import EmptyState from "@/components/EmptyState";
import { useMemo, useState } from "react";
import type { BooksResponse, CombinedRankRow, CombinedStatsResponse } from "@/lib/types";
import type { TypeScope } from "@/lib/scope";
import RankingsView, { type RankingsTiers } from "@/components/views/RankingsView";
import { YearChart, NO_SELECTION, type ChartSelection, type ChartSummary } from "./StatsClient";
import Glyph from "@/components/Glyph";
import ReadingGoal from "@/components/ReadingGoal";

/**
 * The /stats page body: the books-per-year chart on top, and the Rankings list
 * under it filtered by whatever part of the chart is selected — a bar segment
 * ("Fiction · 2025"), a year, or a track. The chart replaces the old Fiction /
 * Nonfiction / All toggle and year tabs on this page. Selection is view state
 * only (not persisted); ?type= still seeds the starting track.
 */
export default function StatsBrowser({
  stats,
  fiction,
  nonfiction,
  combined,
  tiers,
  initialType = "all",
}: {
  stats: CombinedStatsResponse;
  fiction: BooksResponse;
  nonfiction: BooksResponse;
  combined: CombinedRankRow[];
  tiers: RankingsTiers;
  initialType?: TypeScope;
}) {
  const [sel, setSel] = useState<ChartSelection>({ kind: initialType, year: null });
  const latestYear = stats.per_year.reduce<(typeof stats.per_year)[number] | null>(
    (m, r) => (m == null || r.year > m.year ? r : m), null);
  const active = sel.kind !== "all" || sel.year != null;
  const label = [
    sel.kind === "fiction" ? "Fiction" : sel.kind === "nonfiction" ? "Nonfiction" : "All books",
    sel.year != null ? String(sel.year) : null,
  ].filter(Boolean).join(" · ");

  // The strip under the chart follows the selection: every read book when
  // nothing is picked, else just the picked track and/or year.
  const summary = useMemo<ChartSummary>(() => {
    const inKind = (k: "fiction" | "nonfiction") => sel.kind === "all" || sel.kind === k;
    const inYear = (b: { year_read: number | null }) => sel.year == null || b.year_read === sel.year;
    const f = inKind("fiction") ? fiction.books.filter(inYear) : [];
    const nf = inKind("nonfiction") ? nonfiction.books.filter(inYear) : [];
    const all = [...f, ...nf];
    const was = all.map((b) => b.wa).filter((w) => Number.isFinite(w) && w > 0);
    const years = new Set(all.map((b) => b.year_read).filter((y) => y != null));
    return {
      label: active ? label : "All time",
      books: all.length,
      fiction: sel.kind === "all" ? f.length : null,
      nonfiction: sel.kind === "all" ? nf.length : null,
      words: all.reduce((n, b) => n + (b.words ?? 0), 0),
      years: sel.year == null ? years.size : null,
      avgWa: was.length ? was.reduce((a, w) => a + w, 0) / was.length : null,
    };
  }, [sel, active, label, fiction.books, nonfiction.books]);

  if (fiction.books.length === 0 && nonfiction.books.length === 0) {
    return (
      <EmptyState
        title="Your library is empty"
        body="Rate a book you've read and it lands here — ranked, tiered and counted. Bring in your Goodreads history to start with everything at once."
        action={{ label: "Add a book", href: "/add-book" }}
        secondary={{ label: "Import from Goodreads", href: "/import" }}
      />
    );
  }

  return (
    <div>
      {stats.per_year.length > 0 && (
        <div className="mb-8">
          <YearChart
            rows={stats.per_year}
            selection={sel}
            onSelect={setSel}
            summary={summary}
            goal={latestYear != null && (
              <ReadingGoal
                year={latestYear.year}
                totals={{
                  // The card's own count, so the goal and the big number agree.
                  books: latestYear.books,
                  words: [...fiction.books, ...nonfiction.books]
                    .filter((b) => b.year_read === latestYear.year)
                    .reduce((n, b) => n + (b.words ?? 0), 0),
                }}
              />
            )}
          />
        </div>
      )}

      <section id="rankings" className="scroll-mt-24">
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
