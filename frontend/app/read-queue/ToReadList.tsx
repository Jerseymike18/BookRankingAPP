"use client";

import { SeriesQueueList } from "@/components/SeriesQueueList";
import { matchesQuery, groupSeries, filterSeries, sortSeries, SERIES_COUNT_BANDS, SERIES_LENGTH_BANDS, type SeriesSortField } from "@/lib/series-queue";
import { KindTitle, ViewModeButtons } from "@/components/Switches";
import { MoodPanel, QueueFilterBar, FilterSelect } from "@/components/QueueToolbar";
import EmptyState from "@/components/EmptyState";
import React, { useState, useMemo, useCallback, useEffect } from "react";
import type { BookKind } from "@/lib/types";
import { useReadOnly } from "@/lib/readonly-context";
import { RESTORE_ROW_EVENT } from "@/components/DnfButton";
import { QueueMobileList } from "@/components/QueueMobileList";
import type { SortCategory } from "@/components/SortPicker";

/**
 * THE TO-READ PAGE, for either library. Fiction and nonfiction share all of it —
 * moods, search + filters, Books / Series, sorting, the list — and differ only in
 * what each kind's client passes in: its moods, sort categories, length bands,
 * genre list, wording, the served interval (fiction only) and the row's detail
 * panel. Up Next (`view="queue"`) is the kind's own queue editor, passed in too.
 */

/** The fields of a to-read row the shared list reads (fiction and nonfiction both have them). */
export type ToReadRec = {
  title: string;
  author: string;
  genre: string;
  series: string;
  series_number: number | null;
  words: number | null;
  keywords: string;
  components: Record<string, number | null>;
  category_avgs: Record<string, number>;
  wa: number | null;
  predicted_rank: number | null;
  upside?: number;
};

export type ToReadItem<R> = { rec: R; moodScore: number | null };

/** The three book-length filter options; the bands differ by kind. */
export type LengthOptions = { short: string; medium: string; long: string; lo: number; hi: number };

/** Weighted mean of a book's component scores over the active mood components
 *  (weights from the mood sliders). Null when no mood is dialed up. */
function moodScoreFor(rec: ToReadRec, active: Record<string, number>): number | null {
  let num = 0;
  let den = 0;
  for (const [comp, wt] of Object.entries(active)) {
    const v = rec.components[comp];
    if (v !== null && v !== undefined && !Number.isNaN(v)) {
      num += v * wt;
      den += wt;
    }
  }
  return den > 0 ? num / den : null;
}

/** "mood" | "wa" | "upside", a category name, or "comp:<Component>". */
type SortField = string;
type SortDir = "desc" | "asc";

function sortValue(rec: ToReadRec, moodScore: number | null, field: SortField): number {
  if (field === "mood") return moodScore ?? -Infinity;
  if (field === "wa") return rec.wa ?? -Infinity;
  // Upside = a good outcome (~76th percentile), not the interval ceiling. The
  // point estimate under-rates the top (regression to the mean), so ranking by
  // upside surfaces under-predicted candidates — at a result you'd beat ~1 in 4,
  // not the ~1-in-10 best case. Falls back to the point.
  if (field === "upside") return rec.upside ?? rec.wa ?? -Infinity;
  if (field.startsWith("comp:")) return rec.components?.[field.slice(5)] ?? 0;
  return (rec.category_avgs ?? {})[field] ?? 0;
}

export default function ToReadList<R extends ToReadRec>({
  kind,
  recommendations,
  view,
  upNext,
  moods,
  sortCategories,
  lengths,
  genres,
  showGenreFilter = true,
  listSubtitle,
  emptyTitle,
  emptyBody,
  resultsNote,
  interval,
  renderPanel,
}: {
  kind: BookKind;
  recommendations: R[];
  /** Which page this is: "list" = To-Read (mood scores), "queue" = Up Next. */
  view: "list" | "queue";
  /** The kind's Up Next editor, shown on the "queue" view (not on the read-only build). */
  upNext: React.ReactNode;
  /** Mood name → the components it weights. */
  moods: Record<string, string[]>;
  sortCategories: SortCategory[];
  lengths: LengthOptions;
  genres: string[];
  showGenreFilter?: boolean;
  listSubtitle: string;
  emptyTitle: string;
  emptyBody: string;
  /** Extra text at the right of the Results header, after the upside note. */
  resultsNote?: React.ReactNode;
  /** The served conformal 80% range for a row (fiction only). */
  interval?: (rec: R) => string | null;
  /** The row's detail panel. `onDelete` drops the row from this page's list. */
  renderPanel: (item: ToReadItem<R>, hasMoods: boolean, onDelete: () => void) => React.ReactNode;
}) {
  const ro = useReadOnly();
  const moodNames = useMemo(() => Object.keys(moods), [moods]);
  const [deletedTitles, setDeletedTitles] = useState<Set<string>>(new Set());

  /* Mood weights (0–5 each). Dial a mood up and the list re-ranks to match;
     all at 0 falls back to predicted-rank order. */
  const [moodWeights, setMoodWeights] = useState<Record<string, number>>(
    () => Object.fromEntries(moodNames.map((m) => [m, 0])),
  );
  const setMood = useCallback((name: string, v: number) => {
    setMoodWeights((prev) => ({ ...prev, [name]: v }));
  }, []);
  const resetMoods = useCallback(() => {
    setMoodWeights(Object.fromEntries(moodNames.map((m) => [m, 0])));
  }, [moodNames]);

  /* Filters */
  const [fQuery, setFQuery] = useState("");
  const [fGenre, setFGenre] = useState("All genres");
  const [fLength, setFLength] = useState("Any");
  const [fType, setFType] = useState("Any");
  /* Books or whole series — the same filters apply to either. */
  const [mode, setMode] = useState<"books" | "series">("books");
  const [fCount, setFCount] = useState<string>("Any");
  const [fSeriesLen, setFSeriesLen] = useState<string>("Any");
  const [seriesSort, setSeriesSort] = useState<{ key: SeriesSortField; dir: "asc" | "desc" }>({ key: "mood", dir: "desc" });

  /* Derived: aggregate the dialed moods down to per-component weights. */
  const active = useMemo(() => {
    const impl: Record<string, number> = {};
    for (const [mood, comps] of Object.entries(moods)) {
      const w = moodWeights[mood] ?? 0;
      if (w <= 0) continue;
      for (const c of comps) impl[c] = (impl[c] ?? 0) + w;
    }
    return impl;
  }, [moods, moodWeights]);
  const hasMoods = Object.keys(active).length > 0;

  /* Filtered + scored list (sorting is separate so it can be client-controlled). */
  const results = useMemo(() => {
    let list = recommendations.filter((r) => !deletedTitles.has(r.title));
    // The search box — title, series, author or keyword tag. Also answers "is
    // this book already on my to-read list?".
    if (fQuery.trim()) list = list.filter((r) => matchesQuery(r, fQuery));
    if (fGenre !== "All genres") list = list.filter((r) => r.genre === fGenre);
    if (fLength !== "Any") {
      if (fLength === lengths.short) list = list.filter((r) => r.words !== null && r.words < lengths.lo);
      else if (fLength === lengths.medium) list = list.filter((r) => r.words !== null && r.words >= lengths.lo && r.words <= lengths.hi);
      else list = list.filter((r) => r.words !== null && r.words > lengths.hi);
    }
    if (fType !== "Any") list = list.filter((r) => (fType === "Series" ? r.series.length > 0 : r.series.length === 0));
    return list.map((r): ToReadItem<R> => ({ rec: r, moodScore: hasMoods ? moodScoreFor(r, active) : null }));
  }, [recommendations, deletedTitles, fQuery, fGenre, fLength, fType, hasMoods, active, lengths]);

  const seriesGroups = useMemo(() => {
    const all = recommendations
      .filter((r) => !deletedTitles.has(r.title))
      .map((r): ToReadItem<R> => ({ rec: r, moodScore: hasMoods ? moodScoreFor(r, active) : null }));
    const bands = SERIES_LENGTH_BANDS[kind];
    const len = bands.find((b) => b.id === fSeriesLen) ?? bands[0];
    const groups = filterSeries(groupSeries(all), {
      text: fQuery, genre: fGenre, count: fCount, length: len,
    });
    // Mood sort needs a mood; without one it falls back to the average.
    const key = seriesSort.key === "mood" && !hasMoods ? "avg" : seriesSort.key;
    return sortSeries(groups, key, seriesSort.dir);
  }, [kind, recommendations, deletedTitles, hasMoods, active, fQuery, fGenre, fCount, fSeriesLen, seriesSort]);
  const seriesSortKey: SeriesSortField = seriesSort.key === "mood" && !hasMoods ? "avg" : seriesSort.key;

  // Whether anything other than the title lookup is narrowing the list — a
  // lookup miss only means "not on your to-read list" when nothing else filters.
  const activeFilterCount =
    (fGenre !== "All genres" ? 1 : 0) +
    (mode === "series"
      ? (fSeriesLen !== "Any" ? 1 : 0) + (fCount !== "Any" ? 1 : 0)
      : (fLength !== "Any" ? 1 : 0) + (fType !== "Any" ? 1 : 0));
  const otherFiltersActive = activeFilterCount > 0;
  const clearFilters = () => {
    setFGenre("All genres"); setFLength("Any"); setFType("Any"); setFSeriesLen("Any"); setFCount("Any");
  };

  const [sortField, setSortField] = useState<SortField>("mood");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [expandedTitle, setExpandedTitle] = useState<string | null>(null);

  function handleSortClick(field: SortField) {
    if (field === sortField) setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    else { setSortField(field); setSortDir("desc"); }
  }

  const sortedResults = useMemo(() => {
    const mult = sortDir === "desc" ? -1 : 1;
    return [...results].sort((a, b) => {
      // Mood sort with no moods dialed up falls back to predicted-rank order.
      if (sortField === "mood" && !hasMoods) {
        return (a.rec.predicted_rank ?? Infinity) - (b.rec.predicted_rank ?? Infinity);
      }
      return mult * (sortValue(a.rec, a.moodScore, sortField) - sortValue(b.rec, b.moodScore, sortField));
    });
  }, [results, sortField, sortDir, hasMoods]);

  const dropRow = (title: string) => setDeletedTitles((prev) => new Set([...prev, title]));
  // An undone DNF puts its row back.
  useEffect(() => {
    const back = (e: Event) => {
      const t = (e as CustomEvent<{ title: string }>).detail?.title;
      setDeletedTitles((prev) => { const n = new Set(prev); n.delete(t); return n; });
    };
    window.addEventListener(RESTORE_ROW_EVENT, back);
    return () => window.removeEventListener(RESTORE_ROW_EVENT, back);
  }, []);
  const rowInterval = interval ? ({ rec }: ToReadItem<R>) => interval(rec) : undefined;

  return (
    <div>
      {/* Page header */}
      <div className="mb-6">
        <KindTitle className="font-display text-3xl font-bold leading-tight" style={{ color: "var(--color-ink)" }}>
          {view === "queue" ? "Up Next" : "To-Read"}
        </KindTitle>
        <p className="mt-1 text-sm" style={{ color: "var(--color-muted)" }}>
          {view === "queue" ? "The order you'll read in — drag to reorder." : listSubtitle}
        </p>
      </div>

      {!ro && view === "queue" && upNext}

      {view === "list" && recommendations.length === 0 ? (
        <EmptyState
          title={emptyTitle}
          body={emptyBody}
          action={ro ? undefined : { label: "Predict a book", href: "/predict" }}
        />
      ) : view === "list" ? (
        <>
          <MoodPanel moods={moods} weights={moodWeights} onChange={setMood} onReset={resetMoods} />

          <ViewModeButtons
            ariaLabel="Show"
            className="mb-3"
            modes={[{ id: "books", label: "Books", icon: "bookmark" }, { id: "series", label: "Series", icon: "list" }] as const}
            value={mode}
            onChange={setMode}
          />
          <QueueFilterBar query={fQuery} onQuery={setFQuery} activeCount={activeFilterCount} onClear={clearFilters}>
            {showGenreFilter && (
              <FilterSelect label="Genre" value={fGenre} onChange={setFGenre}>
                <option value="All genres">All genres</option>
                {genres.map((g) => <option key={g} value={g}>{g}</option>)}
              </FilterSelect>
            )}
            {mode === "series" ? (
              <>
                <FilterSelect label="Series length" value={fSeriesLen} onChange={setFSeriesLen}>
                  {SERIES_LENGTH_BANDS[kind].map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                </FilterSelect>
                <FilterSelect label="Books" value={fCount} onChange={setFCount}>
                  {SERIES_COUNT_BANDS.map((b) => <option key={b} value={b}>{b === "Any" ? "Any number of books" : b}</option>)}
                </FilterSelect>
              </>
            ) : (
              <>
                <FilterSelect label="Length" value={fLength} onChange={setFLength}>
                  <option value="Any">Any length</option>
                  <option value={lengths.short}>{lengths.short}</option>
                  <option value={lengths.medium}>{lengths.medium}</option>
                  <option value={lengths.long}>{lengths.long}</option>
                </FilterSelect>
                <FilterSelect label="Type" value={fType} onChange={setFType}>
                  <option value="Any">Any type</option>
                  <option value="Series">Series</option>
                  <option value="Standalone">Standalone</option>
                </FilterSelect>
              </>
            )}
          </QueueFilterBar>

          {/* ── Results ──────────────────────────────────────────────────── */}
          <section>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <h2 className="section-title" style={{ color: "var(--color-ink)" }}>Results</h2>
                <div className="px-3 py-1 rounded-full text-sm font-medium" style={{ background: "var(--color-sage-light)", color: "var(--color-sage)" }}>
                  {mode === "series" ? seriesGroups.length : results.length}
                </div>
              </div>
              {(resultsNote || (mode === "books" && sortField === "upside")) && (
                <span className="text-xs" style={{ color: "var(--color-muted)" }}>
                  {mode === "books" && sortField === "upside" &&
                    `Upside ≈ a 76th-percentile outcome${resultsNote ? " · " : ", one you’d beat about 1 in 4 reads"}`}
                  {resultsNote}
                </span>
              )}
            </div>

            {mode === "series" ? (
              seriesGroups.length === 0 ? (
                <EmptyState
                  compact
                  title="No series match"
                  body="Loosen a filter, or switch to Books to see standalones too."
                />
              ) : (
                <SeriesQueueList
                  kind={kind}
                  groups={seriesGroups}
                  hasMoods={hasMoods}
                  sortField={seriesSortKey}
                  sortDir={seriesSort.dir}
                  onSetSort={setSeriesSort}
                  interval={rowInterval}
                  renderPanel={(item, close) => renderPanel(item, hasMoods, () => { dropRow(item.rec.title); close(); })}
                />
              )
            ) : results.length === 0 ? (
              <EmptyState
                compact
                title={fQuery.trim() && !otherFiltersActive ? `No “${fQuery.trim()}” on your list` : "No books match"}
                body={fQuery.trim() && !otherFiltersActive
                  ? "Predict it and it's saved here, scored for your mood."
                  : "Loosen a filter to see more of your to-read list."}
                action={fQuery.trim() && !otherFiltersActive
                  ? { label: "Predict it", href: `/predict?title=${encodeURIComponent(fQuery.trim())}` }
                  : undefined}
              />
            ) : (
              <QueueMobileList
                kind={kind}
                items={sortedResults}
                sortOptions={[
                  ...(hasMoods ? [{ id: "mood" as SortField, label: "Mood" }] : []),
                  { id: "wa" as SortField, label: "Pred WA" },
                  { id: "upside" as SortField, label: "Upside" },
                ]}
                sortCategories={sortCategories}
                onSetSort={({ key, dir }) => { setSortField(key); setSortDir(dir); }}
                sortField={sortField}
                sortDir={sortDir}
                onSort={handleSortClick}
                sortValue={({ rec, moodScore }, f) =>
                  f === "mood" ? moodScore : f === "wa" ? rec.wa ?? null : f === "upside" ? rec.upside ?? null
                    : f.startsWith("comp:") ? rec.components?.[f.slice(5)] ?? null
                    : (rec.category_avgs ?? {})[f] ?? null
                }
                expandedTitle={expandedTitle}
                onToggle={(t) => setExpandedTitle(expandedTitle === t ? null : t)}
                interval={rowInterval}
                renderPanel={(item) => renderPanel(item, hasMoods, () => { dropRow(item.rec.title); setExpandedTitle(null); })}
              />
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
