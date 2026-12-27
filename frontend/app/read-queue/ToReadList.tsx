"use client";

import { QueuePositions } from "@/components/QueueAction";
import { bookSortValue, sortBooks } from "@/lib/to-read-sort";
import { SeriesQueueList, SERIES_SORT_LABEL } from "@/components/SeriesQueueList";
import { matchesQuery, groupSeries, filterSeries, sortSeries, SERIES_COUNT_BANDS, SERIES_LENGTH_BANDS, type SeriesSortField } from "@/lib/series-queue";
import { KindTitle, ViewModeButtons } from "@/components/Switches";
import { QueueSearch, MoodPanel, QueueFilterBar, FilterSelect } from "@/components/QueueToolbar";
import EmptyState from "@/components/EmptyState";
import React, { useState, useMemo, useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import type { BookKind } from "@/lib/types";
import { useReadOnly } from "@/lib/readonly-context";
import { findLinkedBook, withoutLinkedBook } from "@/lib/to-read-link";
import { RESTORE_ROW_EVENT } from "@/components/DnfButton";
import { comparisonBook } from "@/lib/prediction-comparison";
import { QueueMobileList, ComparisonShelf } from "@/components/QueueMobileList";
import SortPicker, { type SortCategory } from "@/components/SortPicker";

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

export default function ToReadList<R extends ToReadRec>({
  kind,
  recommendations,
  view,
  upNext,
  queueTitles,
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
  openBook,
}: {
  kind: BookKind;
  recommendations: R[];
  /** Which page this is: "list" = To-Read (mood scores), "queue" = Up Next. */
  view: "list" | "queue";
  /** The kind's Up Next editor, shown on the "queue" view (not on the read-only build). */
  upNext: React.ReactNode;
  queueTitles: string[];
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
  /** A book to open on arrival (a link from Predict). */
  openBook?: string;
}) {
  const ro = useReadOnly();
  const router = useRouter();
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

  const [queuedOnly, setQueuedOnly] = useState(false);
  const positions = useMemo(() => new Map(queueTitles.map((title, i) => [title.trim().toLowerCase(), i + 1])), [queueTitles]);
  const shortlist = useMemo(() => queuedOnly ? recommendations.filter(r => positions.has(r.title.trim().toLowerCase()))
    : recommendations, [queuedOnly, positions, recommendations]);

  /* Filtered + scored list (sorting is separate so it can be client-controlled). */
  const results = useMemo(() => {
    let list = shortlist.filter((r) => !deletedTitles.has(r.title));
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
  }, [shortlist, deletedTitles, fQuery, fGenre, fLength, fType, hasMoods, active, lengths]);

  const seriesGroups = useMemo(() => {
    const all = shortlist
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
  }, [kind, shortlist, deletedTitles, hasMoods, active, fQuery, fGenre, fCount, fSeriesLen, seriesSort]);
  const seriesSortKey: SeriesSortField = seriesSort.key === "mood" && !hasMoods ? "avg" : seriesSort.key;

  // Whether anything other than the title lookup is narrowing the list — a
  // lookup miss only means "not on your to-read list" when nothing else filters.
  const activeFilterCount =
    (queuedOnly ? 1 : 0) +
    (fGenre !== "All genres" ? 1 : 0) +
    (mode === "series"
      ? (fSeriesLen !== "Any" ? 1 : 0) + (fCount !== "Any" ? 1 : 0)
      : (fLength !== "Any" ? 1 : 0) + (fType !== "Any" ? 1 : 0));
  const otherFiltersActive = activeFilterCount > 0;
  const clearFilters = () => {
    setQueuedOnly(false);
    setFGenre("All genres"); setFLength("Any"); setFType("Any"); setFSeriesLen("Any"); setFCount("Any");
  };

  const [sortField, setSortField] = useState<SortField>("mood");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [expandedTitle, setExpandedTitle] = useState<string | null>(null);

  // A link to one book: open it, whatever the list was filtered to. If it isn't here,
  // search for it, which says so. In an effect because a sheet can't render on the server.
  useEffect(() => {
    if (!openBook) return;
    const found = findLinkedBook(recommendations, openBook);
    /* eslint-disable react-hooks/set-state-in-effect -- one-shot, driven by the address */
    setMode("books");
    setQueuedOnly(false);
    setFGenre("All genres"); setFLength("Any"); setFType("Any");
    setFQuery(found ? "" : openBook);
    if (found) setDeletedTitles((prev) => { const n = new Set(prev); n.delete(found.title); return n; });
    setExpandedTitle(found?.title ?? null);
    /* eslint-enable react-hooks/set-state-in-effect */
    // Through the router, not history.replaceState: that leaves the router's own record
    // naming the book, and closing Predict's sheet over this page then reloads it.
    router.replace(withoutLinkedBook(window.location.href), { scroll: false });
  }, [openBook, recommendations, router]);

  const [moodOpen, setMoodOpen] = useState(false);
  const moodCount = Object.values(moodWeights).filter((v) => v > 0).length;
  const toolbar = React.useRef<HTMLDivElement>(null);
  const views = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    // The dials stay in document flow even when the toolbar sticks.
    if (moodOpen && views.current && toolbar.current) {
      const offset = views.current.getBoundingClientRect().bottom - toolbar.current.getBoundingClientRect().top;
      if (offset < -1) window.scrollBy({ top: offset, behavior: "instant" });
    }
  }, [moodOpen]);
  // The phone header can grow when a background prediction is running.
  useEffect(() => {
    const bar = toolbar.current;
    if (!bar) return;
    const headers = Array.from(document.querySelectorAll<HTMLElement>("header.app-chrome"));
    const measure = () => bar.style.setProperty("--queue-top", Math.max(0, ...headers.map(h => h.offsetHeight)) + "px");
    const observer = new ResizeObserver(measure);
    headers.forEach(h => observer.observe(h));
    measure();
    return () => observer.disconnect();
  }, [view, recommendations.length]);

  const fallback = sortField === "mood" && !hasMoods;
  const bookKey = fallback ? "wa" : sortField;
  const bookOptions = [
    ...(hasMoods ? [{ key: "mood", label: "Mood" }] : []),
    { key: "wa", label: "Predicted score" },
    { key: "upside", label: "Upside" },
  ];
  const bookLabel = bookOptions.find(o => o.key === bookKey)?.label ??
    sortCategories.flatMap(c => [c, ...c.components]).find(c => c.key === bookKey)?.label ?? "";
  const seriesFields: SeriesSortField[] = [...(hasMoods ? (["mood"] as const) : []), "avg", "best", "books", "words"];
  const resultCount = mode === "series" ? seriesGroups.length : results.length;
  const sortedResults = useMemo(
    () => sortBooks(results, sortField, sortDir, hasMoods),
    [results, sortField, sortDir, hasMoods],
  );

  // Compare the same filtered list and direction with its no-mood order.
  const moved = useMemo(() => {
    if (!hasMoods) return null;
    if (mode === "series") {
      if (seriesSortKey !== "mood") return null;
      const base = sortSeries(seriesGroups, "avg", seriesSort.dir);
      return seriesGroups.filter((group, i) => group !== base[i]).length;
    }
    if (sortField !== "mood") return null;
    const base = sortBooks(results, "mood", sortDir, false);
    return sortedResults.filter((book, i) => book !== base[i]).length;
  }, [hasMoods, mode, seriesSortKey, seriesGroups, seriesSort.dir, sortField, results, sortDir, sortedResults]);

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
  // Only build the comparison shelf when a book sheet is open. Search and
  // filters may hide the second choice, so include the whole active shelf.
  const comparisonShelf = useCallback(() => recommendations.flatMap(rec => {
    if (deletedTitles.has(rec.title)) return [];
    const book = comparisonBook(rec, kind, hasMoods ? moodScoreFor(rec, active) : null);
    return book ? [book] : [];
  }), [recommendations, deletedTitles, kind, hasMoods, active]);

  const rowInterval = interval ? ({ rec }: ToReadItem<R>) => interval(rec) : undefined;

  return (
    <QueuePositions.Provider value={ro ? null : positions}>
    <ComparisonShelf.Provider value={comparisonShelf}>
      {/* Page header */}
      <div className={view === "queue" ? "mb-6" : "mb-2"}>
        <KindTitle className="font-display text-3xl font-bold leading-tight" style={{ color: "var(--color-ink)" }}>
          {view === "queue" ? "Up Next" : (
            <span className="flex items-center gap-2">
              To-Read
              <span className="queue-count" aria-live="polite" aria-atomic="true">
                {resultCount}<span className="sr-only"> {mode === "series" ? "series" : "books"}</span>
              </span>
            </span>
          )}
        </KindTitle>
        <p className={view === "queue" ? "mt-1 text-sm" : "sr-only"} style={{ color: "var(--color-muted)" }}>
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
          <QueueSearch query={fQuery} onQuery={setFQuery} />
          <div className="queue-views" ref={views}>
            <ViewModeButtons
              ariaLabel="Show"
              className="queue-modes"
              modes={[{ id: "books", label: "Books", icon: "bookmark" }, { id: "series", label: "Series", icon: "list" }] as const}
              value={mode}
              onChange={setMode}
            />
            {!ro && (positions.size > 0 || queuedOnly) && (
              <button type="button" className="queue-chip" aria-pressed={queuedOnly}
                onClick={() => setQueuedOnly(!queuedOnly)}>
                {queuedOnly && <span aria-hidden="true">✓ </span>}Up Next
              </button>
            )}
          </div>
          <div className="queue-tools" ref={toolbar} role="group" aria-label="To-Read controls">
            <button type="button" className="sort-trigger font-semibold"
              aria-expanded={moodOpen} onClick={() => setMoodOpen(!moodOpen)}>
              Mood{moodCount > 0 && ` · ${moodCount}`}
            </button>
            <QueueFilterBar activeCount={activeFilterCount} onClear={clearFilters}>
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
            {mode === "series" ? (
              <SortPicker className="queue-sort"
                overall={seriesFields.map(key => ({ key, label: SERIES_SORT_LABEL[key] }))}
                value={{ key: seriesSortKey, dir: seriesSort.dir }}
                onChange={({ key, dir }) => setSeriesSort({ key: key as SeriesSortField, dir })}
              />
            ) : (
              <SortPicker className="queue-sort"
                overall={bookOptions} categories={sortCategories}
                value={{ key: bookKey, dir: sortDir }}
                onChange={({ key, dir }) => {
                  // Changing direction on the fallback should still follow future moods.
                  if (!(fallback && key === "wa")) setSortField(key);
                  setSortDir(dir);
                }}
              />
            )}
          </div>
          <MoodPanel kind={kind} moved={moved} open={moodOpen} moods={moods} weights={moodWeights} onChange={setMood} onReset={resetMoods} />

          <section aria-label="Results" className="queue-results">
            {(resultsNote || (mode === "books" && sortField === "upside")) && (
              <span className="block mb-2 text-xs" style={{ color: "var(--color-muted)" }}>
                {mode === "books" && sortField === "upside" &&
                  `Upside ≈ a 76th-percentile outcome${resultsNote ? " · " : ", one you’d beat about 1 in 4 reads"}`}
                {resultsNote}
              </span>
            )}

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
                  sortField={seriesSortKey}
                  sortDir={seriesSort.dir}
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
                action={!ro && fQuery.trim() && !otherFiltersActive
                  ? { label: "Predict it", href: `/predict?title=${encodeURIComponent(fQuery.trim())}` }
                  : undefined}
              />
            ) : (
              <QueueMobileList
                positions={ro ? undefined : positions}
                kind={kind}
                items={sortedResults}
                sortLabel={bookLabel}
                sortField={bookKey}
                sortDir={sortDir}
                sortValue={bookSortValue}
                expandedTitle={expandedTitle}
                onToggle={(t) => setExpandedTitle(expandedTitle === t ? null : t)}
                interval={rowInterval}
                renderPanel={(item) => renderPanel(item, hasMoods, () => { dropRow(item.rec.title); setExpandedTitle(null); })}
              />
            )}
          </section>
        </>
      ) : null}
    </ComparisonShelf.Provider>
    </QueuePositions.Provider>
  );
}
