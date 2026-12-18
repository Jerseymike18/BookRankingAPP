"use client";

import { formatInterval, DANGER, NonfictionComponentScores, BuyLink } from "./queue-parts";
import UpNextQueue from "./UpNextQueue";
import DnfButton from "@/components/DnfButton";
import ReadingNowButton from "@/components/ReadingNowButton";
import ToReadList, { type LengthOptions } from "./ToReadList";
import React, { useState, useMemo, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import type { NonfictionReadQueueResponse, NonfictionRecommendation } from "@/lib/types";
import { deleteNonfictionRecommendation } from "@/lib/api";
import { usePredictJobs, queueRepredictKey } from "@/lib/predict-jobs";
import { PredictNotifyPrompt } from "@/components/PredictJobStatus";
import { seriesLabel, componentLabel } from "@/lib/format";
import { useReadOnly } from "@/lib/readonly-context";
import { ProgressBar } from "@/components/ProgressBar";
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

/** Book-length filter bands (nonfiction runs shorter than fiction). */
const NF_LENGTHS: LengthOptions = {
  short: "Short (<100K)", medium: "Medium (100–200K)", long: "Long (>200K)", lo: 100_000, hi: 200_000,
};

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
        {rec.pages != null && (
          <span>Pages: <strong style={{ color: "var(--color-ink)" }}>{rec.pages.toLocaleString()}</strong></span>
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

          {!repredictConfirm && !deleteConfirm && <ReadingNowButton kind="nonfiction" title={rec.title} />}
          {!repredictConfirm && !deleteConfirm && <DnfButton kind="nonfiction" title={rec.title} onDone={onDelete} />}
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
  const { recommendations } = data;
  // Nonfiction has no server genre list here: offer the genres on the list, and
  // only when there is more than one to choose between.
  const genreOptions = useMemo(
    () => Array.from(new Set(recommendations.map((r) => r.genre).filter(Boolean))).sort(),
    [recommendations],
  );
  return (
    <ToReadList
      queueTitles={initialQueue}
      kind="nonfiction"
      recommendations={recommendations}
      view={view}
      upNext={<UpNextQueue kind="nonfiction" initialQueue={initialQueue} recommendations={recommendations} />}
      moods={NF_MOOD_COMPONENTS}
      sortCategories={NF_SORT_CATEGORIES}
      lengths={NF_LENGTHS}
      genres={genreOptions}
      showGenreFilter={genreOptions.length > 1}
      listSubtitle="Every nonfiction book you've predicted."
      emptyTitle="No nonfiction to read yet"
      emptyBody="Predict a nonfiction book and it's saved here, ranked by how much you'll likely enjoy it."
      resultsNote={
        <span title="Small-sample directional band from the nonfiction leave-one-out residuals — the same width for every book and NOT yet calibrated (n≈6).">range is directional</span>
      }
      renderPanel={({ rec, moodScore }, _hasMoods, onDelete) => (
        <RecExpandedPanel rec={rec} moodScore={moodScore} onDelete={onDelete} />
      )}
    />
  );
}
