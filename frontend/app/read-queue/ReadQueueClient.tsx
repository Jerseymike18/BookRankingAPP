"use client";

import { showScoreCategory, useWorldbuildingGenres } from "@/lib/worldbuilding";
import { SeriesQueueList } from "@/components/SeriesQueueList";
import { groupSeries, filterSeries, sortSeries, SERIES_COUNT_BANDS, SERIES_LENGTH_BANDS, type SeriesSortField } from "@/lib/series-queue";
import { KindTitle, ViewModeButtons } from "@/components/Switches";
import EmptyState from "@/components/EmptyState";
import ScoreTile, { SCORE_GRID_STYLE } from "@/components/ScoreTile";
import React, { useState, useMemo, useCallback, useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ReadQueueResponse, Recommendation } from "@/lib/types";
import { saveQueue, generateRecommendationMeta, addSeriesToQueue, deleteRecommendation, updateRecommendationMetadata, fetchRecommendationBlurb } from "@/lib/api";
import { usePredictJobs, queueRepredictKey } from "@/lib/predict-jobs";
import { PredictNotifyPrompt } from "@/components/PredictJobStatus";
import type { RecommendationMetadataPayload } from "@/lib/api";
import { seriesLabel, componentLabel } from "@/lib/format";
import { useReadOnly } from "@/lib/readonly-context";
import { ProgressBar } from "@/components/ProgressBar";
import { QueueMobileList } from "@/components/QueueMobileList";
import Glyph from "@/components/Glyph";
import type { SortCategory } from "@/components/SortPicker";
import { COMPONENT_CATEGORIES_BY_KIND, compSortKey } from "@/lib/component-schema";
import { CoverTintWash } from "@/lib/cover-tint";
import BookCover, { CoverScore } from "@/components/BookCover";
import { tierCircleStyle } from "@/lib/tier-tint";

/* ── Mood engine constants (mirrors app.py MOODS exactly) ──────────────── */
const MOOD_COMPONENTS: Record<string, string[]> = {
  "Action-Heavy":    ["Action", "Plot", "Entertainment"],
  "Theme-Heavy":     ["Insights", "Thought-Provokingness"],
  "Emotion-Heavy":   ["Emotional Impact", "Depth"],
  "Immersion-Heavy": ["Depth2", "Originality", "Prose"],
  "Story-Heavy":     ["Plot", "Ending", "Entertainment"],
  "Character-Heavy": ["Depth", "Motivations"],
};
const MOOD_NAMES = Object.keys(MOOD_COMPONENTS);

/* ── Helpers ──────────────────────────────────────────────────────────── */

function formatWords(words: number | null): string | null {
  if (!words) return null;
  if (words >= 1_000_000) return `${(words / 1_000_000).toFixed(1)}M`;
  if (words >= 1_000) return `${Math.round(words / 1_000)}K`;
  return `${words}`;
}

/** The 80% prediction range "7.9–9.6", or null when no interval is present. The
 *  point WA is a shrunk expected value; this shows the calibrated spread. */
function formatInterval(rec: Recommendation): string | null {
  if (rec.wa_low == null || rec.wa_high == null) return null;
  return `${rec.wa_low.toFixed(2)}–${rec.wa_high.toFixed(2)}`;
}

function moodScoreFor(rec: Recommendation, active: Record<string, number>): number | null {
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

/* ── Sub-components ───────────────────────────────────────────────────── */

function MoodInput({
  name,
  value,
  onChange,
}: {
  name: string;
  value: number;
  onChange: (v: number) => void;
}) {
  const comps = MOOD_COMPONENTS[name];
  const active = value > 0;
  return (
    <div
      className="rounded-xl p-3 flex flex-col gap-2"
      style={{
        background: active ? "var(--color-sage-light)" : "var(--color-surface)",
        border: `1px solid ${active ? "var(--color-sage)" : "var(--color-rule)"}`,
        transition: "background 150ms, border-color 150ms",
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className="text-sm font-semibold leading-tight"
          style={{ color: active ? "var(--color-sage)" : "var(--color-ink)", fontFamily: "var(--font-display)" }}
        >
          {name}
        </span>
        <div className="flex items-center gap-1 flex-shrink-0">
          <button
            onClick={() => onChange(Math.max(0, value - 1))}
            disabled={value === 0}
            className="w-6 h-6 rounded flex items-center justify-center disabled:opacity-30"
            style={{ background: "var(--color-surface-2)", color: "var(--color-ink)", border: "1px solid var(--color-rule)" }}
            aria-label={`Decrease ${name}`}
          >
            <Glyph name="minus" size={12} />
          </button>
          <span className="mood-pips" role="img" aria-label={`${name}: ${value} of 5`}>
            {[1, 2, 3, 4, 5].map((n) => (
              <span key={n} className={`mood-pip${n <= value ? " is-on" : ""}`} />
            ))}
          </span>
          <button
            onClick={() => onChange(Math.min(5, value + 1))}
            disabled={value === 5}
            className="w-6 h-6 rounded flex items-center justify-center disabled:opacity-30"
            style={{ background: "var(--color-surface-2)", color: "var(--color-ink)", border: "1px solid var(--color-rule)" }}
            aria-label={`Increase ${name}`}
          >
            <Glyph name="plus" size={12} />
          </button>
        </div>
      </div>
      <p className="text-xs leading-tight" style={{ color: "var(--color-muted)" }}>
        {comps.join(" · ")}
      </p>
    </div>
  );
}

/* ── Sort types ───────────────────────────────────────────────────────── */

/** "mood" | "wa" | "upside", a category name, or "comp:<Component>". */
type RecSortField = string;
type RecSortDir = "desc" | "asc";


function getRecSortValue(rec: Recommendation, moodScore: number | null, field: RecSortField): number {
  if (field === "mood") return moodScore ?? -Infinity;
  if (field === "wa") return rec.wa;
  // Upside = a good outcome (~76th percentile), not the interval ceiling. The
  // point estimate under-rates the top (regression to the mean), so ranking by
  // upside surfaces under-predicted candidates — at a result you'd beat ~1 in 4,
  // not the ~1-in-10 best case. Falls back to the point.
  if (field === "upside") return rec.upside ?? rec.wa;
  if (field.startsWith("comp:")) return rec.components?.[field.slice(5)] ?? 0;
  return (rec.category_avgs ?? {})[field] ?? 0;
}

/** The sort picker's categories, each with its components (fiction schema). */
const FICTION_SORT_CATEGORIES: SortCategory[] = Object.entries(COMPONENT_CATEGORIES_BY_KIND.fiction).map(
  ([cat, comps]) => ({
    key: cat,
    label: cat,
    components: comps.map((c) => ({ key: compSortKey(c), label: componentLabel(c) })),
  }),
);

/* ── Expandable row panel ─────────────────────────────────────────────── */

/** A recommendation's blurb, pulled on demand.
 *
 *  The list is fetched without blurbs (they are ~40% of that payload), so a card
 *  pulls its one blurb when it opens. `undefined` means "not loaded"; `""` means
 *  "loaded, there isn't one" — the distinction is what keeps the Generate button
 *  from flashing before the real answer arrives. Callers that DO ship blurbs
 *  inline — the static snapshot, the public-profile view — hand us a string, so
 *  this never fires for them (and must not: it would read the VIEWER's own
 *  recommendations, not the profile owner's). Shared by the Recommendations and
 *  Queue tabs so the two can't disagree about a book's blurb. */
function useLazyBlurb(title: string, initial: string | undefined) {
  const [blurb, setBlurb] = useState(initial);
  const [loading, setLoading] = useState(initial === undefined);
  useEffect(() => {
    if (initial !== undefined) return;
    let live = true;
    fetchRecommendationBlurb(title)
      .then((b) => { if (live) setBlurb(b); })
      .catch(() => { if (live) setBlurb(""); })   // fall back to "no blurb yet"
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [title, initial]);
  return { blurb, setBlurb, loading };
}

function BlurbBlock({ blurb }: { blurb: string | undefined }) {
  if (!blurb) return null;
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-widest mb-1" style={{ color: "var(--color-muted)" }}>
        Blurb
      </p>
      <p className="text-sm leading-relaxed" style={{ color: "var(--color-ink)" }}>
        {blurb}
      </p>
    </div>
  );
}

function RecExpandedPanel({
  rec,
  moodScore,
  hasMoods,
  genres,
  onDelete,
}: {
  rec: Recommendation;
  moodScore: number | null;
  hasMoods: boolean;
  genres: string[];
  onDelete: () => void;
}) {
  const ro = useReadOnly();
  const router = useRouter();
  const { blurb, setBlurb, loading: blurbLoading } = useLazyBlurb(rec.title, rec.blurb);
  const [keywords, setKeywords] = useState(rec.keywords);
  const [genError, setGenError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // ── Re-predict this one book (granular, on demand) ──────────────────────
  // The job itself lives in the root-layout provider, not here: it is a
  // synchronous server call that can run past a minute on a book that has never
  // been web-grounded, and this card unmounts the moment the reader collapses it
  // or leaves the page. Keeping the work here meant the answer had nowhere to
  // land. Now the card is just a view of the job, and the reader gets a banner
  // (and an OS notification, if they turned those on) wherever they have gone.
  const jobs = usePredictJobs();
  const repredictJob = jobs.queueRepredicts[queueRepredictKey("fiction", rec.title)];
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
    jobs.startQueueRepredict("fiction", rec.title);
  }

  // Refresh the route once, when a finished job actually rewrote the stored row.
  // An unchanged re-prediction has nothing to re-render, and a needless refresh
  // would collapse this panel (and its result) for no reason. Keyed on the job's
  // settle timestamp so remounting the card — which happens every time the reader
  // comes back to this page — cannot trigger the refresh a second time.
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

  // ── Edit metadata (author/genre/series/series_number/words — no title/year) ──
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const emptyForm = useCallback(() => ({
    author: rec.author ?? "",
    genre: rec.genre ?? "",
    series: rec.series ?? "",
    series_number: rec.series_number != null ? String(rec.series_number) : "",
    words: rec.words != null ? String(rec.words) : "",
  }), [rec]);
  const [form, setForm] = useState(emptyForm);

  function startEdit() {
    setForm(emptyForm());
    setSaveError(null);
    setEditing(true);
  }

  const setNumField = (k: "series_number" | "words") =>
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const raw = e.target.value;
      if (raw === "" || /^\d*\.?\d*$/.test(raw)) setForm((f) => ({ ...f, [k]: raw }));
    };

  // Only send fields the user actually changed (omit-unchanged, matching the
  // ranked-book metadata editor). Blank numeric = leave the stored value as-is.
  function buildRecPayload(): RecommendationMetadataPayload {
    const p: RecommendationMetadataPayload = {};
    const a = form.author.trim();
    if (a && a !== (rec.author ?? "")) p.author = a;
    if (form.genre && form.genre !== rec.genre) p.genre = form.genre;
    const s = form.series.trim();
    if (s && s !== (rec.series ?? "")) p.series = s;
    const sn = form.series_number.trim();
    if (sn !== "") { const v = parseFloat(sn); if (!isNaN(v) && v !== rec.series_number) p.series_number = v; }
    const w = form.words.trim();
    if (w !== "") { const v = parseInt(w, 10); if (!isNaN(v) && v !== rec.words) p.words = v; }
    return p;
  }

  async function handleSaveMeta() {
    const payload = buildRecPayload();
    if (Object.keys(payload).length === 0) { setEditing(false); return; }
    setSaving(true);
    setSaveError(null);
    try {
      await updateRecommendationMetadata(rec.title, payload);
      setEditing(false);
      router.refresh(); // refetch so the row, this panel, and the re-weighted WA update
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }

  const metaInputStyle: React.CSSProperties = {
    background: "var(--color-surface)",
    borderColor: "var(--color-rule)",
    color: "var(--color-ink)",
  };
  const metaInputCls = "w-full px-2 py-1.5 rounded-lg text-sm border focus:outline-none focus:ring-2";
  const genreOptions = Array.from(new Set([...genres, ...(rec.genre ? [rec.genre] : [])])).sort();

  function handleGenerate() {
    setGenError(null);
    startTransition(async () => {
      try {
        const result = await generateRecommendationMeta(rec.title, rec.author, rec.genre);
        setBlurb(result.blurb);
        setKeywords(result.keywords);
      } catch (e) {
        setGenError(e instanceof Error ? e.message : "Generation failed.");
      }
    });
  }

  return (
    <div
      className="px-5 py-4 space-y-4"
      style={{ background: "var(--color-surface-2)", borderTop: "1px solid var(--color-rule)" }}
    >
      {/* Stats row */}
      <div className="flex flex-wrap gap-4 text-sm" style={{ color: "var(--color-muted)" }}>
        {hasMoods && moodScore !== null && (
          <span>
            Mood score: <strong style={{ color: "var(--color-sage)" }}>{moodScore.toFixed(2)}</strong>
          </span>
        )}
        <span>
          Predicted WA: <strong style={{ color: "var(--color-ink)" }}>{rec.wa.toFixed(2)}</strong>
          {rec.wa_low != null && rec.wa_high != null && (
            <span style={{ color: "var(--color-faint)" }}>
              {" "}· 80% likely {rec.wa_low.toFixed(2)}–{rec.wa_high.toFixed(2)}
              {rec.interval_label ? ` (${rec.interval_label})` : ""}
              {/* The payload has always carried this and this page never showed it,
                  so a band calibrated against a superseded engine read here as if
                  it were current — while the Predict page, showing the SAME number
                  for the same book, marked it. */}
              {rec.interval_stale ? " · stale" : ""}
            </span>
          )}
        </span>
        <span className="genre-chip">{rec.genre}</span>
        {rec.words && (
          <span>
            Words: <strong style={{ color: "var(--color-ink)" }}>{rec.words.toLocaleString()}</strong>
          </span>
        )}
        {rec.series && (
          <span style={{ color: "var(--color-faint)" }}>Series: {seriesLabel(rec.series, rec.series_number)}</span>
        )}
      </div>

      <BlurbBlock blurb={blurb} />

      {/* Keywords */}
      {keywords && (
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest mb-1.5" style={{ color: "var(--color-muted)" }}>
            Keywords
          </p>
          <div className="flex flex-wrap gap-1.5">
            {keywords.split(",").map((kw) => kw.trim()).filter(Boolean).map((kw) => (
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

      {/* Generate blurb & keywords (LLM spend — hidden on a read-only deploy).
          Withheld while the blurb is still loading, so a book that HAS one never
          flashes an offer to generate a second. */}
      {!ro && !blurbLoading && !blurb && !keywords && (
        <div>
          <button
            onClick={handleGenerate}
            disabled={isPending}
            className="btn-quiet text-sm px-3 py-1.5 rounded-lg transition-colors"
            style={{
              background: isPending ? "var(--color-sage-light)" : undefined,
              color: isPending ? "var(--color-sage)" : "var(--color-muted)",
            }}
          >
            {isPending ? "Generating…" : "Generate blurb & keywords"}
          </button>
          {isPending && <ProgressBar className="mt-2" label="Writing a blurb and keywords…" />}
          {genError && (
            <p className="mt-2 text-xs" style={{ color: "var(--color-warning)" }}>{genError}</p>
          )}
        </div>
      )}

      {/* Component scores */}
      <ComponentScores components={rec.components} genre={rec.genre} />

      {/* Edit metadata + remove (mutations — hidden on a read-only deploy) */}
      {!ro && (
      <div className="pt-2 border-t space-y-3" style={{ borderColor: "var(--color-rule)" }}>
        {editing && (
          <div className="space-y-2">
            <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(10rem, 1fr))" }}>
              <label className="block">
                <span className="block text-xs mb-1" style={{ color: "var(--color-muted)" }}>Author</span>
                <input type="text" value={form.author}
                  onChange={(e) => setForm((f) => ({ ...f, author: e.target.value }))}
                  className={metaInputCls} style={metaInputStyle} />
              </label>
              <label className="block">
                <span className="block text-xs mb-1" style={{ color: "var(--color-muted)" }}>Genre</span>
                <select value={form.genre}
                  onChange={(e) => setForm((f) => ({ ...f, genre: e.target.value }))}
                  className={metaInputCls} style={metaInputStyle}>
                  {!form.genre && <option value="">— choose —</option>}
                  {genreOptions.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="block text-xs mb-1" style={{ color: "var(--color-muted)" }}>Series</span>
                <input type="text" value={form.series}
                  onChange={(e) => setForm((f) => ({ ...f, series: e.target.value }))}
                  className={metaInputCls} style={metaInputStyle} />
              </label>
              <label className="block">
                <span className="block text-xs mb-1" style={{ color: "var(--color-muted)" }}>Series #</span>
                <input type="text" inputMode="decimal" value={form.series_number}
                  onChange={setNumField("series_number")}
                  className={metaInputCls} style={metaInputStyle} />
              </label>
              <label className="block">
                <span className="block text-xs mb-1" style={{ color: "var(--color-muted)" }}>Words</span>
                <input type="text" inputMode="numeric" value={form.words}
                  onChange={setNumField("words")}
                  className={metaInputCls} style={metaInputStyle} />
              </label>
            </div>
            <p className="text-xs" style={{ color: "var(--color-faint)" }}>
              Blank leaves a field unchanged. Changing the genre re-weights the predicted WA. The title isn’t editable here.
            </p>
          </div>
        )}

        <div className="flex items-center gap-3">
          {!editing && !deleteConfirm && (
            <button
              onClick={startEdit}
              className="btn-quiet text-xs px-3 py-1.5 rounded-lg transition-colors"
              style={{ color: "var(--color-muted)" }}
            >
              Edit details
            </button>
          )}

          {/* Re-predict just this book against the current library. Can take a
              couple of minutes the first time a book is web-grounded. */}
          {!editing && !deleteConfirm && (
            <button
              onClick={handleRepredict}
              disabled={repredicting}
              title="Re-run this book's prediction against your library as it stands now"
              className="btn-quiet text-xs px-3 py-1.5 rounded-lg transition-colors disabled:opacity-60"
              style={{
                background: repredicting ? "var(--color-sage-light)" : undefined,
                color: repredicting ? "var(--color-sage)" : "var(--color-muted)",
              }}
            >
              {repredicting ? "Re-predicting…" : "Re-predict"}
            </button>
          )}

          {editing && (
            <>
              <button
                onClick={handleSaveMeta}
                disabled={saving}
                className="text-xs px-3 py-1.5 rounded-lg font-semibold disabled:opacity-40 transition-colors"
                style={{ background: "var(--color-sage)", color: "var(--color-on-accent)" }}
              >
                {saving ? "Saving…" : "Save changes"}
              </button>
              <button
                onClick={() => setEditing(false)}
                className="text-xs px-3 py-1.5 rounded-lg"
                style={{ background: "var(--color-surface-2)", color: "var(--color-muted)", border: "1px solid var(--color-rule)" }}
              >
                Cancel
              </button>
              {saveError && <span className="text-xs" style={{ color: "var(--color-danger)" }}>{saveError}</span>}
            </>
          )}

          {!editing && (!deleteConfirm ? (
            <button
              onClick={() => setDeleteConfirm(true)}
              className="text-xs px-3 py-1.5 rounded-lg transition-colors"
              style={{ background: "var(--color-surface-2)", color: "var(--color-muted)", border: "1px solid var(--color-rule)" }}
            >
              Remove from TBR
            </button>
          ) : (
            <>
              <span className="text-xs" style={{ color: "var(--color-danger)" }}>Remove permanently?</span>
              <button
                onClick={async () => {
                  setIsDeleting(true);
                  setDeleteError(null);
                  try {
                    await deleteRecommendation(rec.title);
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
                style={{ background: "var(--color-danger)", color: "var(--color-on-accent)" }}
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
          {deleteError && (
            <span className="text-xs" style={{ color: "var(--color-danger)" }}>{deleteError}</span>
          )}
        </div>

        {/* Re-prediction outcome. "No change" is a real result, not a failure —
            the prediction was re-run and landed on the same answer. */}
        {repredicting && (
          // Indeterminate on purpose: a warm research cache returns in a second
          // and a never-grounded book makes a live web call that can run past a
          // minute, so there is no honest percentage to show.
          <ProgressBar
            label="Re-running the prediction…"
            hint="This can take a minute or two if the book hasn't been researched before. You can collapse this card or leave the page — it keeps running, and you'll be told when it lands."
          />
        )}
        {repredicting && <PredictNotifyPrompt className="self-start" />}
        {repredicting && (
          <button
            onClick={() => jobs.cancelQueueRepredict("fiction", rec.title)}
            className="text-xs px-2.5 py-1 rounded-md self-start"
            style={{
              background: "var(--color-surface-2)",
              color: "var(--color-muted)",
              border: "1px solid var(--color-rule)",
            }}
            title="Stop waiting. The server may already have finished and saved the new prediction."
          >
            Stop
          </button>
        )}
        {repredictReport && !repredicting && (
          <div className="text-xs space-y-1" style={{ color: "var(--color-muted)" }}>
            {repredictReport.changed ? (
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
            ) : (
              <p>
                Re-predicted — <strong style={{ color: "var(--color-ink)" }}>no change</strong>{" "}
                <span style={{ color: "var(--color-faint)" }}>
                  (still WA {repredictReport.new_wa.toFixed(2)}; your library hasn&apos;t moved
                  this book&apos;s baseline)
                </span>
              </p>
            )}
            {repredictReport.changed && repredictReport.drivers.length > 0 && (
              <p style={{ color: "var(--color-faint)" }}>
                Biggest moves:{" "}
                {repredictReport.drivers
                  .filter((d) => Math.abs(d.delta) >= 0.01)
                  .map((d) => `${componentLabel(d.component)} ${d.delta >= 0 ? "+" : ""}${d.delta.toFixed(2)}`)
                  .join(" · ") || "none"}
              </p>
            )}
          </div>
        )}
        {repredictError && (
          <p className="text-xs" style={{ color: "var(--color-danger)" }}>{repredictError}</p>
        )}
        {repredictCancelled && (
          <p className="text-xs" style={{ color: "var(--color-muted)" }}>{repredictCancelled}</p>
        )}
        {/* The result now outlives this panel — it lives in the job provider, so
            collapsing the card or leaving the page no longer discards it. That is
            the point, but it also means the reader needs a way to put it away. */}
        {repredictJob && !repredicting && (
          <button
            onClick={() => jobs.clearQueueRepredict("fiction", rec.title)}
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

/* A component the app has no score for. 0 is the "not scored" sentinel used
   throughout (RankingsView already renders a stored 0 as "—"), and the predictor
   masks the three worldbuilding components to it for genres that have no
   worldbuilding. One convention covers both. */
function isUnscored(v: number | null | undefined): v is null | undefined {
  return v === null || v === undefined || v === 0;
}

function ComponentScores({ components, genre }: { components: Record<string, number | null>; genre: string }) {
  const wb = useWorldbuildingGenres();
  // Group by category order matching the Python engine
  const CATEGORIES: Record<string, string[]> = {
    Story:         ["Plot", "Entertainment", "Action", "Ending"],
    Character:     ["Depth", "Emotional Impact", "Motivations"],
    Aesthetics:    ["Prose", "Narration"],
    Theme:         ["Insights", "Thought-Provokingness"],
    Worldbuilding: ["Depth2", "Integration", "Originality"],
  };
  const CAT_ORDER = ["Story", "Character", "Aesthetics", "Theme", "Worldbuilding"];

  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--color-muted)" }}>
        Component Scores
      </p>
      {CAT_ORDER.map((cat) => {
        const comps = CATEGORIES[cat];
        // 0 is the app-wide "not scored" component sentinel (RankingsView renders
        // a stored 0 as "—"), and the predictor masks worldbuilding to it for
        // genres that have none (research_predict.mask_worldbuilding). So an
        // all-zero category is an absent one — drop it rather than showing three
        // 0.0 tiles, which read as "terrible worldbuilding" instead of "none".
        const hasAny = comps.some((c) => !isUnscored(components[c]));
        if (!hasAny) return null;
        // …and a genre without worldbuilding never shows it, whatever is stored.
        if (!showScoreCategory(cat, genre, wb)) return null;
        return (
          <div key={cat}>
            <p className="text-xs uppercase tracking-wider mb-1.5" style={{ color: "var(--color-faint)" }}>
              {cat}
            </p>
            <div
              className="grid gap-1.5"
              style={SCORE_GRID_STYLE}
            >
              {comps.map((comp) => {
                const v = components[comp];
                return (
                  <ScoreTile key={comp} label={componentLabel(comp)} value={isUnscored(v) ? null : v} />
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ── Input helper ─────────────────────────────────────────────────────── */

function FilterSelect({
  value,
  onChange,
  children,
}: {
  value: string;
  onChange: (v: string) => void;
  children: React.ReactNode;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="px-3 py-2 rounded-lg text-sm border focus:outline-none focus:ring-2"
      style={{
        background: "var(--color-surface-2)",
        border: "1px solid transparent",
        color: "var(--color-ink)",
        fontFamily: "var(--font-body)",
      }}
    >
      {children}
    </select>
  );
}

function FilterText({
  placeholder,
  value,
  onChange,
}: {
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <input
      type="text"
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="px-3 py-2 rounded-lg text-sm border focus:outline-none focus:ring-2 min-w-0"
      style={{
        background: "var(--color-surface-2)",
        border: "1px solid transparent",
        color: "var(--color-ink)",
        fontFamily: "var(--font-body)",
      }}
    />
  );
}

/* ── Queue tab ────────────────────────────────────────────────────────── */

function QueueExpandedPanel({ rec }: { rec: Recommendation }) {
  const { blurb, loading } = useLazyBlurb(rec.title, rec.blurb);
  return (
    <div
      className="px-5 py-4 space-y-4"
      style={{ background: "var(--color-surface-2)", borderTop: "1px solid var(--color-rule)" }}
    >
      <div className="flex flex-wrap gap-4 text-sm" style={{ color: "var(--color-muted)" }}>
        <span>
          Predicted WA: <strong style={{ color: "var(--color-ink)" }}>{rec.wa.toFixed(2)}</strong>
          {rec.wa_low != null && rec.wa_high != null && (
            <span style={{ color: "var(--color-faint)" }}>
              {" "}· 80% likely {rec.wa_low.toFixed(2)}–{rec.wa_high.toFixed(2)}
              {rec.interval_label ? ` (${rec.interval_label})` : ""}
              {/* The payload has always carried this and this page never showed it,
                  so a band calibrated against a superseded engine read here as if
                  it were current — while the Predict page, showing the SAME number
                  for the same book, marked it. */}
              {rec.interval_stale ? " · stale" : ""}
            </span>
          )}
        </span>
        <span>
          Predicted rank: <strong style={{ color: "var(--color-ink)" }}>#{rec.predicted_rank}</strong>
        </span>
        <span className="genre-chip">{rec.genre}</span>
        {rec.words && (
          <span>Words: <strong style={{ color: "var(--color-ink)" }}>{rec.words.toLocaleString()}</strong></span>
        )}
        {rec.series && (
          <span style={{ color: "var(--color-faint)" }}>Series: {seriesLabel(rec.series, rec.series_number)}</span>
        )}
      </div>
      {loading ? (
        <p className="text-xs animate-pulse" style={{ color: "var(--color-faint)" }}>Loading blurb…</p>
      ) : blurb ? (
        <BlurbBlock blurb={blurb} />
      ) : (
        <p className="text-xs" style={{ color: "var(--color-faint)" }}>
          No blurb yet — open this book on the Mood Scores tab to generate one.
        </p>
      )}
      <ComponentScores components={rec.components} genre={rec.genre} />
    </div>
  );
}

function QueueCard({
  title,
  rec,
  rank,
  isDragging,
  isOver,
  isExpanded,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onRemove,
  onToggleExpand,
}: {
  title: string;
  rec: Recommendation | undefined;
  rank: number;
  isDragging: boolean;
  isOver: boolean;
  isExpanded: boolean;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: () => void;
  onDragEnd: () => void;
  onRemove: () => void;
  onToggleExpand: () => void;
}) {
  const words = rec ? formatWords(rec.words) : null;
  const next = rank === 1;

  return (
    <article
      className={`queue-card${next ? " is-next" : ""}`}
      style={{
        opacity: isDragging ? 0.4 : 1,
        // A drop target gets the accent ring, the same signal the old spine gave.
        boxShadow: isOver ? "0 0 0 2px var(--color-sage), var(--shadow-card)" : undefined,
        background: isOver ? "var(--color-sage-light)" : undefined,
      }}
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <CoverTintWash title={title} author={rec?.author ?? ""} under />
      <div
        className="px-4 py-3 flex items-center gap-3 select-none cursor-pointer"
        onClick={onToggleExpand}
      >
        {/* Drag handle — stops propagation so dragging doesn't also toggle expand */}
        <svg
          className="w-4 h-4 flex-shrink-0"
          style={{ color: "var(--color-faint)", cursor: "grab" }}
          fill="currentColor"
          viewBox="0 0 20 20"
          onClick={(e) => e.stopPropagation()}
        >
          <path d="M7 4a1 1 0 100-2 1 1 0 000 2zM7 8a1 1 0 100-2 1 1 0 000 2zM7 12a1 1 0 100-2 1 1 0 000 2zM7 16a1 1 0 100-2 1 1 0 000 2zM13 4a1 1 0 100-2 1 1 0 000 2zM13 8a1 1 0 100-2 1 1 0 000 2zM13 12a1 1 0 100-2 1 1 0 000 2zM13 16a1 1 0 100-2 1 1 0 000 2z" />
        </svg>

        <span className={`rank-num${next ? " is-podium" : ""}`}>{rank}</span>
        {rec ? (
          <CoverScore
            title={title}
            author={rec.author}
            score={rec.wa.toFixed(2)}
            badgeStyle={tierCircleStyle(rec)}
            className={next ? "w-14 sm:w-16" : "w-10 sm:w-11"}
          />
        ) : (
          <BookCover title={title} author="" className={next ? "w-14 sm:w-16" : "w-10 sm:w-11"} />
        )}

        {/* Title / author / series */}
        <div className="flex-1 min-w-0">
          {next && <p className="queue-next-label">Up next</p>}
          <h3
            className={`font-display font-semibold leading-tight ${next ? "text-lg line-clamp-2" : "text-base truncate"}`}
            style={{ color: "var(--color-ink)" }}
          >
            {title}
          </h3>
          {rec && (
            <p className="text-sm mt-0.5 truncate" style={{ color: "var(--color-muted)" }}>
              {rec.author}
              {rec.series ? (
                <span style={{ color: "var(--color-faint)" }}> · {seriesLabel(rec.series, rec.series_number)}</span>
              ) : null}
            </p>
          )}
        </div>

        {/* Genre + words */}
        {rec && (
          <div className="hidden sm:flex flex-col items-end gap-1 flex-shrink-0">
            <span className="genre-chip">{rec.genre}</span>
            {words && (
              <span className="text-xs" style={{ color: "var(--color-faint)" }}>{words} words</span>
            )}
          </div>
        )}

        {/* Chevron */}
        <svg
          className="w-4 h-4 flex-shrink-0 transition-transform"
          style={{ color: "var(--color-faint)", transform: isExpanded ? "rotate(180deg)" : "rotate(0deg)" }}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 8.5l7 7 7-7" />
        </svg>

        {/* Remove */}
        <button
          onClick={(e) => { e.stopPropagation(); onRemove(); }}
          className="flex-shrink-0 w-7 h-7 rounded flex items-center justify-center transition-colors"
          style={{
            background: "var(--color-surface-2)",
            color: "var(--color-muted)",
            border: "1px solid var(--color-rule)",
          }}
          aria-label={`Remove ${title}`}
          onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.color = "var(--color-danger)"; }}
          onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.color = "var(--color-muted)"; }}
        >
          <Glyph name="close" size={12} />
        </button>
      </div>

      {/* Expanded prediction panel */}
      {isExpanded && (
        rec ? (
          <QueueExpandedPanel rec={rec} />
        ) : (
          <div
            className="px-5 py-4"
            style={{ background: "var(--color-surface-2)", borderTop: "1px solid var(--color-rule)" }}
          >
            <p className="text-sm" style={{ color: "var(--color-muted)" }}>
              No prediction yet —{" "}
              <a href={`/predict?title=${encodeURIComponent(title)}`} style={{ color: "var(--color-sage)" }}>
                research on Predict page
              </a>
            </p>
          </div>
        )
      )}
    </article>
  );
}

function QueueTab({
  initialQueue,
  recommendations,
}: {
  initialQueue: string[];
  recommendations: Recommendation[];
}) {
  const [items, setItems] = useState<string[]>(initialQueue);
  const [textMode, setTextMode] = useState(false);
  const [text, setText] = useState(() => initialQueue.join("\n"));
  const [addInput, setAddInput] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [saving, setSaving] = useState(false);
  // The queue as the server last stored it, for the unsaved-changes marker. STATE,
  // not a ref: `isDirty` below is computed during render, and a ref read there is
  // not tracked — the marker only happened to update because every writer also
  // called setItems. A writer that changed the saved list without touching `items`
  // would leave "unsaved changes" showing over a saved queue.
  const [savedTitles, setSavedTitles] = useState<string[]>(initialQueue);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [expandedQueueTitle, setExpandedQueueTitle] = useState<string | null>(null);
  const [seriesInput, setSeriesInput] = useState("");
  const [seriesLoading, setSeriesLoading] = useState(false);
  const [seriesStatus, setSeriesStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  const recByTitle = useMemo(() => {
    const m = new Map<string, Recommendation>();
    for (const r of recommendations) m.set(r.title, r);
    return m;
  }, [recommendations]);

  const isDirty = JSON.stringify(items) !== JSON.stringify(savedTitles);

  async function handleSave(overrideTitles?: string[]) {
    setSaving(true);
    setStatus(null);
    try {
      const titles = overrideTitles ?? items;
      const res = await saveQueue(titles);
      setSavedTitles(titles);
      setItems(titles);
      setText(titles.join("\n"));
      setStatus({ ok: true, msg: res.message || `Queue updated (${titles.length} books).` });
    } catch (e: unknown) {
      setStatus({ ok: false, msg: e instanceof Error ? e.message : "Save failed." });
    } finally {
      setSaving(false);
    }
  }

  function handleTextSave() {
    const titles = text.split("\n").map((t) => t.trim()).filter(Boolean);
    handleSave(titles);
  }

  function handleRemove(idx: number) {
    setItems((prev) => prev.filter((_, i) => i !== idx));
    setStatus(null);
  }

  function handleAdd() {
    const t = addInput.trim();
    if (!t) return;
    setItems((prev) => (prev.includes(t) ? prev : [...prev, t]));
    setAddInput("");
    setStatus(null);
  }

  function handleDragStart(idx: number) {
    setDragIdx(idx);
  }

  function handleDragOver(e: React.DragEvent, idx: number) {
    e.preventDefault();
    setDragOverIdx(idx);
  }

  function handleDrop(idx: number) {
    if (dragIdx === null || dragIdx === idx) {
      setDragIdx(null);
      setDragOverIdx(null);
      return;
    }
    setItems((prev) => {
      const next = [...prev];
      const [moved] = next.splice(dragIdx, 1);
      next.splice(idx, 0, moved);
      return next;
    });
    setDragIdx(null);
    setDragOverIdx(null);
    setStatus(null);
  }

  function handleDragEnd() {
    setDragIdx(null);
    setDragOverIdx(null);
  }

  async function handleAddSeries() {
    const name = seriesInput.trim();
    if (!name) return;
    setSeriesLoading(true);
    setSeriesStatus(null);
    try {
      const result = await addSeriesToQueue(name);
      if (result.ambiguous || !result.ok) {
        setSeriesStatus({ ok: false, msg: result.message });
      } else {
        setSeriesStatus({ ok: true, msg: result.message });
        if (result.appended_titles && result.appended_titles.length > 0) {
          setItems((prev) => [...prev, ...result.appended_titles!.filter((t) => !prev.includes(t))]);
          // Appended server-side, so they are already saved — fold them into the
          // baseline too, or the queue would read as dirty the moment it loaded.
          setSavedTitles((prev) => [...prev, ...result.appended_titles!.filter((t) => !prev.includes(t))]);
        }
        setSeriesInput("");
      }
    } catch (e: unknown) {
      setSeriesStatus({ ok: false, msg: e instanceof Error ? e.message : "Failed to add series." });
    } finally {
      setSeriesLoading(false);
    }
  }

  function toggleTextMode() {
    if (!textMode) {
      setText(items.join("\n"));
    }
    setTextMode((m) => !m);
    setStatus(null);
  }

  if (textMode) {
    const lines = text.split("\n").filter((t) => t.trim()).length;
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <p className="text-sm" style={{ color: "var(--color-muted)" }}>
            One title per line — top is next up.
          </p>
          <button
            onClick={toggleTextMode}
            className="btn-quiet text-xs px-3 py-1.5 rounded-lg"
            style={{ color: "var(--color-muted)" }}
          >
            Card view
          </button>
        </div>
        <textarea
          value={text}
          onChange={(e) => { setText(e.target.value); setStatus(null); }}
          rows={18}
          className="w-full rounded-xl px-4 py-3 text-sm font-mono focus:outline-none focus:ring-2 resize-y"
          style={{
            background: "var(--color-surface-2)",
            border: "1px solid transparent",
            color: "var(--color-ink)",
            lineHeight: "1.7",
          }}
          placeholder="Paste or type one book title per line…"
          spellCheck={false}
        />
        <div className="flex items-center gap-3">
          <button
            onClick={handleTextSave}
            disabled={saving}
            className="px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-40 transition-opacity"
            style={{ background: "var(--color-sage)", color: "var(--color-on-accent)" }}
          >
            {saving ? "Saving…" : "Save queue"}
          </button>
          <span className="text-xs" style={{ color: "var(--color-faint)" }}>
            {lines} title{lines !== 1 ? "s" : ""}
          </span>
          {status && (
            <span className="text-sm" style={{ color: status.ok ? "var(--color-sage)" : "var(--color-danger)" }}>
              {status.ok ? "✓ " : "✗ "}{status.msg}
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm" style={{ color: "var(--color-muted)" }}>
          Drag to reorder — top is next up. Changes are saved with the button below.
        </p>
        <button
          onClick={toggleTextMode}
          className="btn-quiet text-xs px-3 py-1.5 rounded-lg flex-shrink-0"
          style={{ color: "var(--color-muted)" }}
        >
          Edit as text
        </button>
      </div>

      {/* Card list */}
      <div className="space-y-2">
        {items.length === 0 && (
          <EmptyState compact title="Your queue is empty" body="Add a book or a whole series below to line up what you'll read next." />
        )}
        {items.map((title, i) => (
          <QueueCard
            key={title}
            title={title}
            rec={recByTitle.get(title)}
            rank={i + 1}
            isDragging={dragIdx === i}
            isOver={dragOverIdx === i}
            isExpanded={expandedQueueTitle === title}
            onDragStart={() => handleDragStart(i)}
            onDragOver={(e) => handleDragOver(e, i)}
            onDrop={() => handleDrop(i)}
            onDragEnd={handleDragEnd}
            onRemove={() => handleRemove(i)}
            onToggleExpand={() => setExpandedQueueTitle((t) => t === title ? null : title)}
          />
        ))}
      </div>

      {/* Add book */}
      <div className="flex gap-2 pt-1">
        <input
          type="text"
          placeholder="Add a book title…"
          value={addInput}
          onChange={(e) => setAddInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") handleAdd(); }}
          className="flex-1 px-3 py-2 rounded-lg text-sm border focus:outline-none focus:ring-2 min-w-0"
          style={{
            background: "var(--color-surface-2)",
            border: "1px solid transparent",
            color: "var(--color-ink)",
            fontFamily: "var(--font-body)",
          }}
        />
        <button
          onClick={handleAdd}
          disabled={!addInput.trim()}
          className="btn-quiet px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-40 transition-opacity"
          style={{ color: "var(--color-ink)" }}
        >
          Add
        </button>
      </div>

      {/* Save bar */}
      <div className="flex items-center gap-3 pt-1">
        <button
          onClick={() => handleSave()}
          disabled={saving || !isDirty}
          className="px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-40 transition-opacity"
          style={{ background: "var(--color-sage)", color: "var(--color-on-accent)" }}
        >
          {saving ? "Saving…" : "Save queue"}
        </button>
        <span className="text-xs" style={{ color: "var(--color-faint)" }}>
          {items.length} title{items.length !== 1 ? "s" : ""}
          {isDirty ? " · unsaved changes" : ""}
        </span>
        {status && (
          <span className="text-sm" style={{ color: status.ok ? "var(--color-sage)" : "var(--color-danger)" }}>
            {status.ok ? "✓ " : "✗ "}{status.msg}
          </span>
        )}
      </div>

      {/* Add series */}
      <div
        className="rounded-xl p-4 space-y-3 mt-2"
        style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
      >
        <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--color-muted)" }}>
          Add series to queue
        </p>
        <p className="text-xs" style={{ color: "var(--color-faint)" }}>
          Type a series name and all unread books will be appended in reading order. Missing books are added to your TBR first.
        </p>
        <div className="flex gap-2">
          <input
            type="text"
            placeholder="e.g. Mistborn Era 1, The Stormlight Archive…"
            value={seriesInput}
            onChange={(e) => { setSeriesInput(e.target.value); setSeriesStatus(null); }}
            onKeyDown={(e) => { if (e.key === "Enter" && !seriesLoading) handleAddSeries(); }}
            disabled={seriesLoading}
            className="flex-1 px-3 py-2 rounded-lg text-sm border focus:outline-none focus:ring-2 min-w-0 disabled:opacity-50"
            style={{
              background: "var(--color-surface-2)",
              border: "1px solid transparent",
              color: "var(--color-ink)",
              fontFamily: "var(--font-body)",
            }}
          />
          <button
            onClick={handleAddSeries}
            disabled={!seriesInput.trim() || seriesLoading}
            className="btn-quiet px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-40 transition-opacity whitespace-nowrap"
            style={{ color: "var(--color-ink)" }}
          >
            {seriesLoading ? "Adding…" : "Add series"}
          </button>
        </div>
        {seriesLoading && (
          // Resolving a series can research and predict several missing books
          // before it returns, so the wait is long and its length unknown.
          <ProgressBar
            label="Resolving the series…"
            hint="Books missing from your TBR are researched and predicted first."
          />
        )}
        {seriesStatus && (
          <p className="text-sm" style={{ color: seriesStatus.ok ? "var(--color-sage)" : "var(--color-danger)" }}>
            {seriesStatus.ok ? "✓ " : "✗ "}{seriesStatus.msg}
          </p>
        )}
      </div>
    </div>
  );
}

/* ── Main client ──────────────────────────────────────────────────────── */

export default function ReadQueueClient({
  data,
  initialQueue,
  view = "list",
}: {
  data: ReadQueueResponse;
  initialQueue: string[];
  /** Which page this is: "list" = To-Read (mood scores), "queue" = Up Next. */
  view?: "list" | "queue";
}) {
  const ro = useReadOnly();
  const { recommendations, genres } = data;

  const [deletedTitles, setDeletedTitles] = useState<Set<string>>(new Set());

  /* Mood weights */
  const [moodWeights, setMoodWeights] = useState<Record<string, number>>(
    () => Object.fromEntries(MOOD_NAMES.map((m) => [m, 0]))
  );

  const setMood = useCallback((name: string, v: number) => {
    setMoodWeights((prev) => ({ ...prev, [name]: v }));
  }, []);

  /* Filters */
  const [fTitle, setFTitle] = useState("");
  const [fGenre, setFGenre] = useState("All genres");
  const [fLength, setFLength] = useState("Any");
  const [fType, setFType] = useState("Any");
  /* Books or whole series — the same filters apply to either. */
  const [mode, setMode] = useState<"books" | "series">("books");
  const [fCount, setFCount] = useState<string>("Any");
  const [fSeriesLen, setFSeriesLen] = useState<string>("Any");
  const [seriesSort, setSeriesSort] = useState<{ key: SeriesSortField; dir: "asc" | "desc" }>({ key: "mood", dir: "desc" });
  const [fAuthor, setFAuthor] = useState("");
  const [fKeyword, setFKeyword] = useState("");

  /* Derived: component-level weight aggregation */
  const active = useMemo(() => {
    const impl: Record<string, number> = {};
    for (const [mood, comps] of Object.entries(MOOD_COMPONENTS)) {
      const w = moodWeights[mood] ?? 0;
      if (w <= 0) continue;
      for (const c of comps) {
        impl[c] = (impl[c] ?? 0) + w;
      }
    }
    return impl;
  }, [moodWeights]);

  const hasMoods = Object.keys(active).length > 0;

  /* Filtered + scored + sorted list */
  const results = useMemo(() => {
    let list = recommendations.filter((r) => !deletedTitles.has(r.title));

    // Title lookup — "is this book already on my to-read list?". Matches the
    // series name too, so a series lookup surfaces every entry in it.
    if (fTitle.trim()) {
      const q = fTitle.trim().toLowerCase();
      list = list.filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          r.series.toLowerCase().includes(q)
      );
    }
    if (fGenre !== "All genres") {
      list = list.filter((r) => r.genre === fGenre);
    }
    if (fLength !== "Any") {
      if (fLength === "Short (<150K)") {
        list = list.filter((r) => r.words !== null && r.words < 150_000);
      } else if (fLength === "Medium (150–300K)") {
        list = list.filter((r) => r.words !== null && r.words >= 150_000 && r.words <= 300_000);
      } else {
        list = list.filter((r) => r.words !== null && r.words > 300_000);
      }
    }
    if (fType !== "Any") {
      list = list.filter((r) =>
        fType === "Series" ? r.series.length > 0 : r.series.length === 0
      );
    }
    if (fAuthor.trim()) {
      const q = fAuthor.trim().toLowerCase();
      list = list.filter((r) => r.author.toLowerCase().includes(q));
    }
    if (fKeyword.trim()) {
      const q = fKeyword.trim().toLowerCase();
      list = list.filter((r) => r.keywords.toLowerCase().includes(q));
    }

    // Score (sort happens separately so it can be client-controlled)
    return list.map((r) => ({
      rec: r,
      moodScore: hasMoods ? moodScoreFor(r, active) : null,
    }));
  }, [recommendations, deletedTitles, fTitle, fGenre, fLength, fType, fAuthor, fKeyword, hasMoods, active]);

  const seriesGroups = useMemo(() => {
    const all = recommendations
      .filter((r) => !deletedTitles.has(r.title))
      .map((r) => ({ rec: r, moodScore: hasMoods ? moodScoreFor(r, active) : null }));
    const len = SERIES_LENGTH_BANDS.fiction.find((b) => b.id === fSeriesLen) ?? SERIES_LENGTH_BANDS.fiction[0];
    const groups = filterSeries(groupSeries(all), {
      text: fTitle, genre: fGenre, author: fAuthor, keyword: fKeyword, count: fCount, length: len,
    });
    // Mood sort needs a mood; without one it falls back to the average.
    const key = seriesSort.key === "mood" && !hasMoods ? "avg" : seriesSort.key;
    return sortSeries(groups, key, seriesSort.dir);
  }, [recommendations, deletedTitles, hasMoods, active, fTitle, fGenre, fAuthor, fKeyword, fCount, fSeriesLen, seriesSort]);
  const seriesSortKey: SeriesSortField = seriesSort.key === "mood" && !hasMoods ? "avg" : seriesSort.key;

  // Whether anything other than the title lookup is narrowing the list — a
  // lookup miss only means "not on your to-read list" when nothing else filters.
  const otherFiltersActive =
    fGenre !== "All genres" || fLength !== "Any" || fType !== "Any" || !!fAuthor.trim() || !!fKeyword.trim();

  const resetMoods = useCallback(() => {
    setMoodWeights(Object.fromEntries(MOOD_NAMES.map((m) => [m, 0])));
  }, []);

  const tab: "mood" | "queue" = view === "queue" ? "queue" : "mood";
  const [sortField, setSortField] = useState<RecSortField>("mood");
  const [sortDir, setSortDir] = useState<RecSortDir>("desc");
  const [expandedTitle, setExpandedTitle] = useState<string | null>(null);

  function handleSortClick(field: RecSortField) {
    if (field === sortField) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortField(field);
      setSortDir("desc");
    }
  }

  const sortedResults = useMemo(() => {
    const mult = sortDir === "desc" ? -1 : 1;
    return [...results].sort((a, b) => {
      if (sortField === "mood" && !hasMoods) {
        return a.rec.predicted_rank - b.rec.predicted_rank;
      }
      return mult * (getRecSortValue(a.rec, a.moodScore, sortField) - getRecSortValue(b.rec, b.moodScore, sortField));
    });
  }, [results, sortField, sortDir, hasMoods]);

  return (
    <div>
      {/* Page header */}
      <div className="mb-6">
        <KindTitle className="font-display text-3xl font-bold leading-tight" style={{ color: "var(--color-ink)" }}>
          {tab === "queue" ? "Up Next" : "To-Read"}
        </KindTitle>
        <p className="mt-1 text-sm" style={{ color: "var(--color-muted)" }}>
          {tab === "queue"
            ? "The order you'll read in — drag to reorder."
            : "Everything you've predicted, scored for your mood."}
        </p>
      </div>

      {!ro && tab === "queue" && <QueueTab initialQueue={initialQueue} recommendations={recommendations} />}

      {tab === "mood" && recommendations.length === 0 ? (
        <EmptyState
          title="Nothing on your to-read list yet"
          body="Predict a book and it's saved here, ranked by how much you'll likely enjoy it."
          action={ro ? undefined : { label: "Predict a book", href: "/predict" }}
        />
      ) : tab === "mood" ? (
        <>
          {/* ── Mood section ─────────────────────────────────────────────── */}
          <section
            className="mb-6 rounded-xl p-5"
            style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
          >
            <div className="flex items-center justify-between mb-1">
              <h2 className="section-title" style={{ color: "var(--color-ink)" }}>
                Mood
              </h2>
              {hasMoods && (
                <button
                  onClick={resetMoods}
                  className="btn-quiet text-xs px-2 py-1 rounded-lg"
                  style={{ color: "var(--color-muted)" }}
                >
                  Reset all
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {MOOD_NAMES.map((name) => (
                <MoodInput
                  key={name}
                  name={name}
                  value={moodWeights[name] ?? 0}
                  onChange={(v) => setMood(name, v)}
                />
              ))}
            </div>
          </section>

          {/* ── Filters ──────────────────────────────────────────────────── */}
          <section
            className="mb-6 rounded-xl p-5"
            style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
          >
            <h2 className="section-title mb-4" style={{ color: "var(--color-ink)" }}>
              Filters
            </h2>
            <ViewModeButtons
              ariaLabel="Show"
              className="mb-4"
              modes={[{ id: "books", label: "Books", icon: "bookmark" }, { id: "series", label: "Series", icon: "list" }] as const}
              value={mode}
              onChange={setMode}
            />
            <div className="flex flex-wrap gap-3">
              <FilterText
                placeholder={mode === "series" ? "Series or book…" : "Title or series…"}
                value={fTitle}
                onChange={setFTitle}
              />

              <FilterSelect value={fGenre} onChange={setFGenre}>
                <option value="All genres">All genres</option>
                {genres.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </FilterSelect>

              {mode === "series" ? (
                <>
                  <FilterSelect value={fSeriesLen} onChange={setFSeriesLen}>
                    {SERIES_LENGTH_BANDS.fiction.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                  </FilterSelect>
                  <FilterSelect value={fCount} onChange={setFCount}>
                    {SERIES_COUNT_BANDS.map((b) => <option key={b} value={b}>{b === "Any" ? "Any number of books" : b}</option>)}
                  </FilterSelect>
                </>
              ) : (
                <>
                  <FilterSelect value={fLength} onChange={setFLength}>
                    <option value="Any">Any length</option>
                    <option value="Short (<150K)">Short (&lt;150K)</option>
                    <option value="Medium (150–300K)">Medium (150–300K)</option>
                    <option value="Long (>300K)">Long (&gt;300K)</option>
                  </FilterSelect>

                  <FilterSelect value={fType} onChange={setFType}>
                    <option value="Any">Any type</option>
                    <option value="Series">Series</option>
                    <option value="Standalone">Standalone</option>
                  </FilterSelect>
                </>
              )}

              <FilterText
                placeholder="Author contains…"
                value={fAuthor}
                onChange={setFAuthor}
              />

              <FilterText
                placeholder="Keyword tag…"
                value={fKeyword}
                onChange={setFKeyword}
              />
            </div>
          </section>

          {/* ── Results ──────────────────────────────────────────────────── */}
          <section>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <h2
                  className="section-title"
                  style={{ color: "var(--color-ink)" }}
                >
                  Results
                </h2>
                <div
                  className="px-3 py-1 rounded-full text-sm font-medium"
                  style={{ background: "var(--color-sage-light)", color: "var(--color-sage)" }}
                >
                  {mode === "series" ? seriesGroups.length : results.length}
                </div>
              </div>
              <span className="text-xs" style={{ color: "var(--color-muted)" }}>
                click a column header to sort · click a row to expand · <span title="A good outcome — the ~76th percentile, one you'd beat about 1 in 4 reads (not the interval ceiling, which is ~1 in 10). The point estimate under-rates the top, so sorting by Upside surfaces under-rated / frontier picks without assuming best-case for all of them.">Upside ≈ 76th-percentile outcome</span>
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
                  kind="fiction"
                  groups={seriesGroups}
                  hasMoods={hasMoods}
                  sortField={seriesSortKey}
                  sortDir={seriesSort.dir}
                  onSetSort={setSeriesSort}
                  interval={({ rec }) => formatInterval(rec)}
                  renderPanel={({ rec, moodScore }, close) => (
                    <RecExpandedPanel
                      rec={rec}
                      moodScore={moodScore}
                      hasMoods={hasMoods}
                      genres={genres}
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
                title={fTitle.trim() && !otherFiltersActive ? `No “${fTitle.trim()}” on your list` : "No books match"}
                body={fTitle.trim() && !otherFiltersActive
                  ? "Predict it and it's saved here, scored for your mood."
                  : "Loosen a filter to see more of your to-read list."}
                action={fTitle.trim() && !otherFiltersActive
                  ? { label: "Predict it", href: `/predict?title=${encodeURIComponent(fTitle.trim())}` }
                  : undefined}
              />
            ) : (
              <>
              <QueueMobileList
                items={sortedResults}
                sortOptions={[
                  ...(hasMoods ? [{ id: "mood" as RecSortField, label: "Mood" }] : []),
                  { id: "wa" as RecSortField, label: "Pred WA" },
                  { id: "upside" as RecSortField, label: "Upside" },
                ]}
                sortCategories={FICTION_SORT_CATEGORIES}
                onSetSort={({ key, dir }) => { setSortField(key); setSortDir(dir); }}
                sortField={sortField}
                sortDir={sortDir}
                onSort={handleSortClick}
                sortValue={({ rec, moodScore }, f) =>
                  f === "mood" ? moodScore : f === "wa" ? rec.wa : f === "upside" ? rec.upside ?? null
                    : f.startsWith("comp:") ? rec.components?.[f.slice(5)] ?? null
                    : (rec.category_avgs ?? {})[f] ?? null
                }
                expandedTitle={expandedTitle}
                onToggle={(t) => setExpandedTitle(expandedTitle === t ? null : t)}
                interval={({ rec }) => formatInterval(rec)}
                renderPanel={({ rec, moodScore }) => (
                  <RecExpandedPanel
                    rec={rec}
                    moodScore={moodScore}
                    hasMoods={hasMoods}
                    genres={genres}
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
