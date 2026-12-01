"use client";

import { formatInterval, DANGER, NonfictionComponentScores, BuyLink } from "./queue-parts";
import NonfictionUpNextQueue from "./NonfictionUpNextQueue";
import { KindTitle, ViewModeButtons } from "@/components/Switches";
import { MoodPanel, QueueFilterBar, FilterSelect } from "@/components/QueueToolbar";
import { SeriesQueueList } from "@/components/SeriesQueueList";
import { matchesQuery, groupSeries, filterSeries, sortSeries, SERIES_COUNT_BANDS, SERIES_LENGTH_BANDS, type SeriesSortField } from "@/lib/series-queue";
import EmptyState from "@/components/EmptyState";
import React, { useState, useMemo, useRef, useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import type { NonfictionReadQueueResponse, NonfictionRecommendation } from "@/lib/types";
import { deleteNonfictionRecommendation } from "@/lib/api";
import { usePredictJobs, queueRepredictKey } from "@/lib/predict-jobs";
import { PredictNotifyPrompt } from "@/components/PredictJobStatus";
import { seriesLabel, componentLabel } from "@/lib/format";
import { useReadOnly } from "@/lib/readonly-context";
import { ProgressBar } from "@/components/ProgressBar";
import { QueueMobileList } from "@/components/QueueMobileList";
import type { SortCategory } from "@/components/SortPicker";
import { COMPONENT_CATEGORIES_BY_KIND, compSortKey } from "@/lib/component-schema";

/* ── Mood engine: 6 nonfiction moods, each a subset of the 12 components.
 *    Parallels the fiction Read-Queue mood engine (ReadQueueClient MOOD_COMPONENTS),
 *    but mapped to nonfiction's rubric. Dialing a mood up re-ranks the to-read list. ── */
const NF_MOOD_COMPONENTS: Record<string, string[]> = {
  Informative:         ["Informativeness", "Accuracy", "Evidence"],
  Rigorous:            ["Argumentation", "Evidence", "Accuracy"],
  "Thought-Provoking": ["Insights", "Thought-Provokingness", "Originality"],
  Accessible:          ["Clarity", "Structure"],
  "Well-Written":      ["Prose", "Voice"],
  Entertaining:        ["Entertainment", "Voice"],
};
const NF_MOOD_NAMES = Object.keys(NF_MOOD_COMPONENTS);

/* ── Helpers ──────────────────────────────────────────────────────────── */
/** Weighted mean of a book's component scores over the active mood components
 *  (weights from the mood sliders). Null when no mood is dialed up. Mirrors the
 *  fiction moodScoreFor. */
function moodScoreFor(rec: NonfictionRecommendation, active: Record<string, number>): number | null {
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

/* ── Sort types ───────────────────────────────────────────────────────── */
/** "mood" | "wa" | "upside", a category name, or "comp:<Component>". */
type NfSortField = string;
type SortDir = "desc" | "asc";

function sortValue(rec: NonfictionRecommendation, moodScore: number | null, field: NfSortField): number {
  if (field === "mood") return moodScore ?? -Infinity;
  if (field === "wa") return rec.wa ?? -Infinity;
  // Upside = a realistic good outcome (~76th pct), not the range ceiling; falls
  // back to the point WA. Mirrors the fiction read-queue upside sort.
  if (field === "upside") return rec.upside ?? rec.wa ?? -Infinity;
  if (field.startsWith("comp:")) return rec.components?.[field.slice(5)] ?? 0;
  return (rec.category_avgs ?? {})[field] ?? 0;
}

/** The sort picker's categories, each with its components (nonfiction schema). */
const NF_SORT_CATEGORIES: SortCategory[] = Object.entries(COMPONENT_CATEGORIES_BY_KIND.nonfiction).map(
  ([cat, comps]) => ({
    key: cat,
    label: cat,
    components: comps.map((c) => ({ key: compSortKey(c), label: componentLabel(c, "nonfiction") })),
  }),
);

/* ── Expandable row panel ─────────────────────────────────────────────── */
function RecExpandedPanel({ rec, moodScore, onDelete }: { rec: NonfictionRecommendation; moodScore?: number | null; onDelete: () => void }) {
  const ro = useReadOnly();
  const router = useRouter();
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // ── Re-predict this one book ────────────────────────────────────────────
  // Gated behind a confirm step, unlike the fiction button: nonfiction has no
  // correction layer, so this ALWAYS re-researches and always costs an API call.
  // A one-click spend would be too easy to trigger by accident.
  // The CONFIRM step stays local — it is a question to this card, not a job.
  // It matters more here than on the fiction side: a nonfiction re-predict has no
  // cached path and always spends one Opus call (a nonfiction book's scores don't
  // depend on the library, so re-running the cached path would return a
  // byte-identical vector forever). Backgrounding the work must not make it
  // easier to fire by accident.
  const [repredictConfirm, setRepredictConfirm] = useState(false);

  // The work itself lives in the root-layout provider, so it survives this card
  // collapsing or the reader leaving the page — and it always makes a live web
  // call here, so it is the slow one by construction.
  const jobs = usePredictJobs();
  const repredictJob = jobs.queueRepredicts[queueRepredictKey("nonfiction", rec.title)];
  const repredicting = repredictJob?.status === "running";
  const repredictReport = repredictJob?.status === "done" ? repredictJob.report : null;
  const repredictError = repredictJob?.status === "error" ? repredictJob.error : null;
  // A cancel is not a failure — but for THIS endpoint it is not a clean nothing
  // either, because it persists: the server may have finished and written the row
  // before the browser stopped listening. The note says so, and the refresh below
  // treats a cancel exactly like a completion so the row on screen is whatever
  // actually landed.
  const repredictCancelled =
    repredictJob?.status === "cancelled" ? repredictJob.error : null;

  function handleRepredict() {
    setRepredictConfirm(false);
    jobs.startQueueRepredict("nonfiction", rec.title);
  }

  // Refresh the route once, when a finished job actually rewrote the stored row.
  // Keyed on the job's settle timestamp so remounting this card cannot fire it
  // again.
  // Seeded from the job as it stands AT MOUNT: a job that finished before this
  // card instance existed is already reflected in the server data this render
  // came from, so it must not trigger another refresh. Only a job that settles
  // while this instance is watching does.
  const refreshedAt = useRef<number | null>(
    repredictJob && repredictJob.status !== "running" ? repredictJob.at : null,
  );
  useEffect(() => {
    if (!repredictJob) return;
    if (repredictJob.status === "done") {
      if (!repredictJob.report?.written) return;
    } else if (repredictJob.status !== "cancelled") {
      return;
    }
    if (refreshedAt.current === repredictJob.at) return;
    refreshedAt.current = repredictJob.at;
    router.refresh();
  }, [repredictJob, router]);

  return (
    <div className="px-5 py-4 space-y-4" style={{ background: "var(--color-surface-2)", borderTop: "1px solid var(--color-rule)" }}>
      {/* Stats row */}
      <div className="flex flex-wrap gap-4 text-sm" style={{ color: "var(--color-muted)" }}>
        {rec.wa != null && (
          <span>Predicted WA: <strong style={{ color: "var(--color-ink)" }}>{rec.wa.toFixed(2)}</strong></span>
        )}
        {formatInterval(rec) && (
          <span>
            Range: <strong style={{ color: "var(--color-ink)" }}>{formatInterval(rec)}</strong>
            {rec.interval_label ? <span style={{ color: "var(--color-faint)" }}> ({rec.interval_label})</span> : null}
          </span>
        )}
        {rec.upside != null && (
          <span>Upside: <strong style={{ color: "var(--color-ink)" }}>{rec.upside.toFixed(2)}</strong></span>
        )}
        {moodScore != null && (
          <span>Mood score: <strong style={{ color: "var(--color-sage)" }}>{moodScore.toFixed(2)}</strong></span>
        )}
        {rec.predicted_rank != null && (
          <span>Predicted rank: <strong style={{ color: "var(--color-ink)" }}>#{rec.predicted_rank}</strong></span>
        )}
        <span className="genre-chip">{rec.genre}</span>
        {rec.words && (
          <span>Words: <strong style={{ color: "var(--color-ink)" }}>{rec.words.toLocaleString()}</strong></span>
        )}
        {rec.series && (
          <span style={{ color: "var(--color-faint)" }}>Series: {seriesLabel(rec.series, rec.series_number)}</span>
        )}
      </div>

      <BuyLink title={rec.title} author={rec.author} />

      {/* Blurb */}
      {rec.blurb && (
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest mb-1" style={{ color: "var(--color-muted)" }}>Blurb</p>
          <p className="text-sm leading-relaxed" style={{ color: "var(--color-ink)" }}>{rec.blurb}</p>
        </div>
      )}

      {/* Keywords */}
      {rec.keywords && (
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest mb-1.5" style={{ color: "var(--color-muted)" }}>Keywords</p>
          <div className="flex flex-wrap gap-1.5">
            {rec.keywords.split(",").map((kw) => kw.trim()).filter(Boolean).map((kw) => (
              <span
                key={kw}
                className="text-xs px-2 py-0.5 rounded-full"
                style={{ background: "var(--color-surface-2)", color: "var(--color-muted)", border: "1px solid var(--color-rule)" }}
              >
                {kw}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Component scores */}
      <NonfictionComponentScores components={rec.components} />

      {/* Re-predict + remove (mutations — hidden on a read-only deploy) */}
      {!ro && (
        <div className="pt-2 border-t space-y-3" style={{ borderColor: "var(--color-rule)" }}>
        <div className="flex items-center gap-3">
          {/* Re-predict: two-step, because it always spends an API call */}
          {!deleteConfirm && (repredictConfirm ? (
            <>
              <span className="text-xs" style={{ color: "var(--color-muted)" }}>
                Re-research this book? Costs one API call.
              </span>
              <button
                onClick={handleRepredict}
                className="text-xs px-3 py-1.5 rounded-lg font-semibold"
                style={{ background: "var(--color-sage)", color: "var(--color-on-accent)" }}
              >
                Yes, re-predict
              </button>
              <button
                onClick={() => setRepredictConfirm(false)}
                className="text-xs px-3 py-1.5 rounded-lg"
                style={{ background: "var(--color-surface-2)", color: "var(--color-muted)", border: "1px solid var(--color-rule)" }}
              >
                Cancel
              </button>
            </>
          ) : (
            <button
              onClick={() => setRepredictConfirm(true)}
              disabled={repredicting}
              title="Re-research this book and rewrite its prediction (spends one API call)"
              className="text-xs px-3 py-1.5 rounded-lg transition-colors disabled:opacity-60"
              style={{
                background: repredicting ? "var(--color-sage-light)" : "var(--color-surface-2)",
                color: repredicting ? "var(--color-sage)" : "var(--color-muted)",
                border: "1px solid var(--color-rule)",
              }}
            >
              {repredicting ? "Re-predicting…" : "Re-predict"}
            </button>
          ))}

          {!repredictConfirm && (!deleteConfirm ? (
            <button
              onClick={() => setDeleteConfirm(true)}
              className="text-xs px-3 py-1.5 rounded-lg transition-colors"
              style={{ background: "var(--color-surface-2)", color: "var(--color-muted)", border: "1px solid var(--color-rule)" }}
            >
              Remove from TBR
            </button>
          ) : (
            <>
              <span className="text-xs" style={{ color: DANGER }}>Remove permanently?</span>
              <button
                onClick={async () => {
                  setIsDeleting(true);
                  setDeleteError(null);
                  try {
                    await deleteNonfictionRecommendation(rec.title);
                    onDelete();
                  } catch (e: unknown) {
                    setDeleteError(e instanceof Error ? e.message : "Delete failed.");
                    setDeleteConfirm(false);
                  } finally {
                    setIsDeleting(false);
                  }
                }}
                disabled={isDeleting}
                className="text-xs px-3 py-1.5 rounded-lg font-semibold disabled:opacity-40"
                style={{ background: DANGER, color: "var(--color-on-accent)" }}
              >
                {isDeleting ? "Removing…" : "Yes, remove"}
              </button>
              <button
                onClick={() => setDeleteConfirm(false)}
                className="text-xs px-3 py-1.5 rounded-lg"
                style={{ background: "var(--color-surface-2)", color: "var(--color-muted)", border: "1px solid var(--color-rule)" }}
              >
                Cancel
              </button>
            </>
          ))}
          {deleteError && <span className="text-xs" style={{ color: DANGER }}>{deleteError}</span>}
        </div>

        {/* Re-prediction outcome. Unlike fiction, "no change" here means the model
            returned the same scores on a genuinely fresh look — not that the
            baseline sat still (nonfiction has no baseline to move). */}
        {repredicting && (
          <ProgressBar
            label="Re-researching this book…"
            hint="A forced fresh research call — this usually takes under a minute. You can collapse this card or leave the page — it keeps running, and you'll be told when it lands."
          />
        )}
        {repredicting && <PredictNotifyPrompt className="self-start" />}
        {repredicting && (
          <button
            onClick={() => jobs.cancelQueueRepredict("nonfiction", rec.title)}
            className="text-xs px-2.5 py-1 rounded-md self-start"
            style={{
              background: "var(--color-surface-2)",
              color: "var(--color-muted)",
              border: "1px solid var(--color-rule)",
            }}
            title="Stop waiting. The Opus call is already spent, and the server may already have saved the new prediction."
          >
            Stop
          </button>
        )}
        {repredictReport && !repredicting && (
          <div className="text-xs space-y-1" style={{ color: "var(--color-muted)" }}>
            {repredictReport.changed ? (
              <>
                <p>
                  Re-predicted:{" "}
                  <strong style={{ color: "var(--color-ink)" }}>
                    WA {repredictReport.old_wa?.toFixed(2) ?? "—"} → {repredictReport.new_wa.toFixed(2)}
                  </strong>
                  {repredictReport.d_wa != null && (
                    <span style={{ color: repredictReport.d_wa >= 0 ? "var(--color-sage)" : "var(--color-warning)" }}>
                      {" "}({repredictReport.d_wa >= 0 ? "+" : ""}{repredictReport.d_wa.toFixed(2)})
                    </span>
                  )}
                  {repredictReport.old_rank != null && (
                    <span style={{ color: "var(--color-faint)" }}>
                      {" "}· rank #{repredictReport.old_rank} → #{repredictReport.new_rank} of{" "}
                      {repredictReport.total}
                    </span>
                  )}
                </p>
                {repredictReport.drivers.length > 0 && (
                  <p style={{ color: "var(--color-faint)" }}>
                    Biggest moves:{" "}
                    {repredictReport.drivers
                      .filter((d) => Math.abs(d.delta) >= 0.01)
                      .map((d) => `${componentLabel(d.component, "nonfiction")} ${d.delta >= 0 ? "+" : ""}${d.delta.toFixed(2)}`)
                      .join(" · ") || "none"}
                  </p>
                )}
              </>
            ) : (
              <p>
                Re-researched — <strong style={{ color: "var(--color-ink)" }}>no change</strong>{" "}
                <span style={{ color: "var(--color-faint)" }}>
                  (still WA {repredictReport.new_wa.toFixed(2)}; a fresh look landed on the
                  same scores)
                </span>
              </p>
            )}
          </div>
        )}
        {repredictError && <p className="text-xs" style={{ color: DANGER }}>{repredictError}</p>}
        {repredictCancelled && (
          <p className="text-xs" style={{ color: "var(--color-muted)" }}>{repredictCancelled}</p>
        )}
        {/* The result now outlives this panel — it lives in the job provider, so
            collapsing the card or leaving the page no longer discards it. That is
            the point, but it also means the reader needs a way to put it away. */}
        {repredictJob && !repredicting && (
          <button
            onClick={() => jobs.clearQueueRepredict("nonfiction", rec.title)}
            className="text-xs underline self-start"
            style={{ color: "var(--color-faint)" }}
          >
            Dismiss
          </button>
        )}
        </div>
      )}
    </div>
  );
}

/* ── Main client ──────────────────────────────────────────────────────── */
export default function NonfictionReadQueueClient({
  data,
  initialQueue,
  view = "list",
}: {
  data: NonfictionReadQueueResponse;
  initialQueue: string[];
  /** Which page this is: "list" = To-Read, "queue" = Up Next. */
  view?: "list" | "queue";
}) {
  const ro = useReadOnly();
  const { recommendations } = data;
  const [deletedTitles, setDeletedTitles] = useState<Set<string>>(new Set());
  const tab: "list" | "queue" = view;
  const [sortField, setSortField] = useState<NfSortField>("mood");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [expandedTitle, setExpandedTitle] = useState<string | null>(null);

  /* Mood weights (0–5 each). Dial a mood up and the to-read list re-ranks to match;
     all at 0 falls back to predicted-rank (WA) order. Mirrors the fiction read-queue. */
  const [moodWeights, setMoodWeights] = useState<Record<string, number>>(
    () => Object.fromEntries(NF_MOOD_NAMES.map((m) => [m, 0])),
  );
  const setMood = useCallback((name: string, v: number) => {
    setMoodWeights((prev) => ({ ...prev, [name]: v }));
  }, []);
  const resetMoods = useCallback(() => {
    setMoodWeights(Object.fromEntries(NF_MOOD_NAMES.map((m) => [m, 0])));
  }, []);
  // Aggregate the dialed moods down to per-component weights.
  const active = useMemo(() => {
    const impl: Record<string, number> = {};
    for (const [mood, comps] of Object.entries(NF_MOOD_COMPONENTS)) {
      const w = moodWeights[mood] ?? 0;
      if (w <= 0) continue;
      for (const c of comps) impl[c] = (impl[c] ?? 0) + w;
    }
    return impl;
  }, [moodWeights]);
  const hasMoods = Object.keys(active).length > 0;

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

  const genreOptions = useMemo(
    () => Array.from(new Set(recommendations.map((r) => r.genre).filter(Boolean))).sort(),
    [recommendations],
  );

  const results = useMemo(() => {
    let list = recommendations.filter((r) => !deletedTitles.has(r.title));
    // The search box — title, series, author or keyword tag.
    if (fQuery.trim()) list = list.filter((r) => matchesQuery(r, fQuery));
    if (fGenre !== "All genres") list = list.filter((r) => r.genre === fGenre);
    if (fLength !== "Any") {
      if (fLength === "Short (<100K)") list = list.filter((r) => r.words !== null && r.words < 100_000);
      else if (fLength === "Medium (100–200K)") list = list.filter((r) => r.words !== null && r.words >= 100_000 && r.words <= 200_000);
      else list = list.filter((r) => r.words !== null && r.words > 200_000);
    }
    if (fType !== "Any") list = list.filter((r) => (fType === "Series" ? r.series.length > 0 : r.series.length === 0));
    // Attach a mood score (null when no mood is active) so sort + render can use it.
    return list.map((r) => ({ rec: r, moodScore: hasMoods ? moodScoreFor(r, active) : null }));
  }, [recommendations, deletedTitles, fQuery, fGenre, fLength, fType, hasMoods, active]);

  const seriesGroups = useMemo(() => {
    const all = recommendations
      .filter((r) => !deletedTitles.has(r.title))
      .map((r) => ({ rec: r, moodScore: hasMoods ? moodScoreFor(r, active) : null }));
    const len = SERIES_LENGTH_BANDS.nonfiction.find((b) => b.id === fSeriesLen) ?? SERIES_LENGTH_BANDS.nonfiction[0];
    const groups = filterSeries(groupSeries(all), {
      text: fQuery, genre: fGenre, count: fCount, length: len,
    });
    // Mood sort needs a mood; without one it falls back to the average.
    const key = seriesSort.key === "mood" && !hasMoods ? "avg" : seriesSort.key;
    return sortSeries(groups, key, seriesSort.dir);
  }, [recommendations, deletedTitles, hasMoods, active, fQuery, fGenre, fCount, fSeriesLen, seriesSort]);
  const seriesSortKey: SeriesSortField = seriesSort.key === "mood" && !hasMoods ? "avg" : seriesSort.key;

  // A lookup miss only means "not on your to-read list" when nothing else filters.
  const activeFilterCount =
    (fGenre !== "All genres" ? 1 : 0) +
    (mode === "series"
      ? (fSeriesLen !== "Any" ? 1 : 0) + (fCount !== "Any" ? 1 : 0)
      : (fLength !== "Any" ? 1 : 0) + (fType !== "Any" ? 1 : 0));
  const otherFiltersActive = activeFilterCount > 0;
  const clearFilters = () => {
    setFGenre("All genres"); setFLength("Any"); setFType("Any"); setFSeriesLen("Any"); setFCount("Any");
  };

  const sortedResults = useMemo(() => {
    const mult = sortDir === "desc" ? -1 : 1;
    return [...results].sort((a, b) => {
      // Mood sort with no moods dialed up falls back to predicted-rank (WA) order.
      if (sortField === "mood" && !hasMoods) {
        return (a.rec.predicted_rank ?? Infinity) - (b.rec.predicted_rank ?? Infinity);
      }
      return mult * (sortValue(a.rec, a.moodScore, sortField) - sortValue(b.rec, b.moodScore, sortField));
    });
  }, [results, sortField, sortDir, hasMoods]);

  function handleSortClick(field: NfSortField) {
    if (field === sortField) setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    else { setSortField(field); setSortDir("desc"); }
  }

  return (
    <div>
      {/* Header */}
      <div className="mb-6">
        <KindTitle className="font-display text-3xl font-bold leading-tight" style={{ color: "var(--color-ink)" }}>
          {tab === "queue" ? "Up Next" : "To-Read"}
        </KindTitle>
        <p className="mt-1 text-sm" style={{ color: "var(--color-muted)" }}>
          {tab === "queue"
            ? "The order you'll read in — drag to reorder."
            : "Every nonfiction book you've predicted."}
        </p>
      </div>

      {!ro && tab === "queue" && <NonfictionUpNextQueue initialQueue={initialQueue} recommendations={recommendations} />}

      {tab === "list" && recommendations.length === 0 ? (
        <EmptyState
          title="No nonfiction to read yet"
          body="Predict a nonfiction book and it's saved here, ranked by how much you'll likely enjoy it."
          action={ro ? undefined : { label: "Predict a book", href: "/predict" }}
        />
      ) : tab === "list" ? (
        <>
          <MoodPanel moods={NF_MOOD_COMPONENTS} weights={moodWeights} onChange={setMood} onReset={resetMoods} />

          <ViewModeButtons
            ariaLabel="Show"
            className="mb-3"
            modes={[{ id: "books", label: "Books", icon: "bookmark" }, { id: "series", label: "Series", icon: "list" }] as const}
            value={mode}
            onChange={setMode}
          />
          <QueueFilterBar query={fQuery} onQuery={setFQuery} activeCount={activeFilterCount} onClear={clearFilters}>
            {genreOptions.length > 1 && (
              <FilterSelect label="Genre" value={fGenre} onChange={setFGenre}>
                <option value="All genres">All genres</option>
                {genreOptions.map((g) => <option key={g} value={g}>{g}</option>)}
              </FilterSelect>
            )}
            {mode === "series" ? (
              <>
                <FilterSelect label="Series length" value={fSeriesLen} onChange={setFSeriesLen}>
                  {SERIES_LENGTH_BANDS.nonfiction.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                </FilterSelect>
                <FilterSelect label="Books" value={fCount} onChange={setFCount}>
                  {SERIES_COUNT_BANDS.map((b) => <option key={b} value={b}>{b === "Any" ? "Any number of books" : b}</option>)}
                </FilterSelect>
              </>
            ) : (
              <>
                <FilterSelect label="Length" value={fLength} onChange={setFLength}>
                  <option value="Any">Any length</option>
                  <option value="Short (<100K)">Short (&lt;100K)</option>
                  <option value="Medium (100–200K)">Medium (100–200K)</option>
                  <option value="Long (>200K)">Long (&gt;200K)</option>
                </FilterSelect>
                <FilterSelect label="Type" value={fType} onChange={setFType}>
                  <option value="Any">Any type</option>
                  <option value="Series">Series</option>
                  <option value="Standalone">Standalone</option>
                </FilterSelect>
              </>
            )}
          </QueueFilterBar>

          {/* Results */}
          <section>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <h2 className="section-title" style={{ color: "var(--color-ink)" }}>Results</h2>
                <div className="px-3 py-1 rounded-full text-sm font-medium" style={{ background: "var(--color-sage-light)", color: "var(--color-sage)" }}>
                  {mode === "series" ? seriesGroups.length : results.length}
                </div>
              </div>
              <span className="text-xs" style={{ color: "var(--color-muted)" }}>
                {mode === "books" && sortField === "upside" && "Upside ≈ a 76th-percentile outcome · "}
                <span title="Small-sample directional band from the nonfiction leave-one-out residuals — the same width for every book and NOT yet calibrated (n≈6).">range is directional</span>
              </span>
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
                  kind="nonfiction"
                  groups={seriesGroups}
                  hasMoods={hasMoods}
                  sortField={seriesSortKey}
                  sortDir={seriesSort.dir}
                  onSetSort={setSeriesSort}
                  renderPanel={({ rec, moodScore }, close) => (
                    <RecExpandedPanel
                      rec={rec}
                      moodScore={moodScore}
                      onDelete={() => {
                        setDeletedTitles((prev) => new Set([...prev, rec.title]));
                        close();
                      }}
                    />
                  )}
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
              <>
              <QueueMobileList
                kind="nonfiction"
                items={sortedResults}
                sortOptions={[
                  ...(hasMoods ? [{ id: "mood" as NfSortField, label: "Mood" }] : []),
                  { id: "wa" as NfSortField, label: "Pred WA" },
                  { id: "upside" as NfSortField, label: "Upside" },
                ]}
                sortCategories={NF_SORT_CATEGORIES}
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
                renderPanel={({ rec, moodScore }) => (
                  <RecExpandedPanel
                    rec={rec}
                    moodScore={moodScore}
                    onDelete={() => {
                      setDeletedTitles((prev) => new Set([...prev, rec.title]));
                      setExpandedTitle(null);
                    }}
                  />
                )}
              />
              </>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
