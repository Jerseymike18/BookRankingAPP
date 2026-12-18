"use client";

import { formatInterval, useLazyBlurb, BlurbBlock, ComponentScores, WhyThisScore, BuyLink } from "./queue-parts";
import UpNextQueue from "./UpNextQueue";
import DnfButton from "@/components/DnfButton";
import ReadingNowButton from "@/components/ReadingNowButton";
import ToReadList, { type LengthOptions } from "./ToReadList";
import React, { useState, useCallback, useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ReadQueueResponse, Recommendation } from "@/lib/types";
import { generateRecommendationMeta, deleteRecommendation, updateRecommendationMetadata } from "@/lib/api";
import { usePredictJobs, queueRepredictKey } from "@/lib/predict-jobs";
import { PredictNotifyPrompt } from "@/components/PredictJobStatus";
import type { RecommendationMetadataPayload } from "@/lib/api";
import { seriesLabel, componentLabel } from "@/lib/format";
import { useReadOnly } from "@/lib/readonly-context";
import { ProgressBar } from "@/components/ProgressBar";
import type { SortCategory } from "@/components/SortPicker";
import { COMPONENT_CATEGORIES_BY_KIND, compSortKey } from "@/lib/component-schema";

/* ── Mood engine constants (mirrors app.py MOODS exactly) ──────────────── */
const MOOD_COMPONENTS: Record<string, string[]> = {
  "Action-Heavy":    ["Action", "Plot", "Entertainment"],
  "Theme-Heavy":     ["Insights", "Thought-Provokingness"],
  "Emotion-Heavy":   ["Emotional Impact", "Depth"],
  "Immersion-Heavy": ["Depth2", "Originality", "Prose"],
  "Story-Heavy":     ["Plot", "Ending", "Entertainment"],
  "Character-Heavy": ["Depth", "Motivations"],
};

/** Book-length filter bands (fiction runs longer than nonfiction). */
const FICTION_LENGTHS: LengthOptions = {
  short: "Short (<150K)", medium: "Medium (150–300K)", long: "Long (>300K)", lo: 150_000, hi: 300_000,
};

/** The sort picker's categories, each with its components (fiction schema). */
const FICTION_SORT_CATEGORIES: SortCategory[] = Object.entries(COMPONENT_CATEGORIES_BY_KIND.fiction).map(
  ([cat, comps]) => ({
    key: cat,
    label: cat,
    components: comps.map((c) => ({ key: compSortKey(c), label: componentLabel(c) })),
  }),
);

/* ── Expandable row panel ─────────────────────────────────────────────── */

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
        {rec.pages != null && (
          <span>Pages: <strong style={{ color: "var(--color-ink)" }}>{rec.pages.toLocaleString()}</strong></span>
        )}
        {rec.series && (
          <span style={{ color: "var(--color-faint)" }}>Series: {seriesLabel(rec.series, rec.series_number)}</span>
        )}
      </div>

      <BuyLink title={rec.title} author={rec.author} />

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

      <WhyThisScore why={rec.why} genre={rec.genre} wa={rec.wa} />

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

          {!editing && !deleteConfirm && <ReadingNowButton kind="fiction" title={rec.title} />}
          {!editing && !deleteConfirm && <DnfButton kind="fiction" title={rec.title} onDone={onDelete} />}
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
  const { recommendations, genres } = data;
  return (
    <ToReadList
      queueTitles={initialQueue}
      kind="fiction"
      recommendations={recommendations}
      view={view}
      upNext={<UpNextQueue kind="fiction" initialQueue={initialQueue} recommendations={recommendations} />}
      moods={MOOD_COMPONENTS}
      sortCategories={FICTION_SORT_CATEGORIES}
      lengths={FICTION_LENGTHS}
      genres={genres}
      listSubtitle="Everything you've predicted, scored for your mood."
      emptyTitle="Nothing on your to-read list yet"
      emptyBody="Predict a book and it's saved here, ranked by how much you'll likely enjoy it."
      interval={(rec) => formatInterval(rec)}
      renderPanel={({ rec, moodScore }, hasMoods, onDelete) => (
        <RecExpandedPanel rec={rec} moodScore={moodScore} hasMoods={hasMoods} genres={genres} onDelete={onDelete} />
      )}
    />
  );
}
