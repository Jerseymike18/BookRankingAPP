"use client";

import { reducedMotion } from "@/lib/appearance";
import { showScoreCategory, useWorldbuildingGenres } from "@/lib/worldbuilding";
import ScoreTile, { SCORE_GRID_STYLE } from "@/components/ScoreTile";
import { watchScore } from "@/lib/prediction-trace";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import CountUp from "@/components/CountUp";
import { LandingLadder } from "@/components/LandingLadder";
import Link from "next/link";
import { usePredictJobs, isRunBusy } from "@/lib/predict-jobs";
import { PREDICT_RUNNERS } from "@/lib/predict-runners";
import type { ResearchResult, ScoredCandidate, BookKind } from "@/lib/types";
import type { BookStanding } from "@/lib/api";
import { Card, StopButton, SageButton, ErrorBox, InfoBox, inputStyle } from "./ui";
import { PredictNotifyToggle, PredictNotifyPrompt } from "@/components/PredictJobStatus";
import { ProgressBar } from "@/components/ProgressBar";
import { KindTitle, ViewModeButtons } from "@/components/Switches";
import GenreRecommenderView from "./GenreRecommender";
import Glyph from "@/components/Glyph";
import { tierBadgeFill, tierSpineClass } from "@/lib/tier-tint";
import { CoverScore, TierTag } from "@/components/BookCover";
import IntervalBar from "@/components/IntervalBar";
import { componentLabel } from "@/lib/format";
import { ALREADY_LISTED, toReadHref } from "@/lib/to-read-link";
import BookDetailSheet from "@/components/BookDetailSheet";
import BookCover from "@/components/BookCover";
import ScanBarcodeButton from "@/components/BarcodeScanner";
import { CoverTintWash } from "@/lib/cover-tint";
import { useFlip } from "@/lib/use-flip";

/* ── Shared input styles ─────────────────────────────────────────────────── */


function GroundingBadge({ nGenre, nAuthor }: { nGenre: number; nAuthor: number }) {
  let level: "strong" | "moderate" | "thin" | "very-thin";
  let label: string;
  let detail: string;

  if (nGenre === 0) {
    level = "very-thin";
    label = "Very thin grounding";
    detail = `No rated books in this genre (${nAuthor} by this author). Treat as a rough guess.`;
  } else if (nGenre <= 3 && nAuthor === 0) {
    level = "thin";
    label = "Thin grounding";
    detail = `Only ${nGenre} rated book(s) in this genre, 0 by this author. Lean on this less.`;
  } else if (nGenre >= 5 || nAuthor >= 1) {
    level = "strong";
    const authorNote = nAuthor >= 1 ? `, ${nAuthor} by this author` : ", 0 by this author";
    label = "Strong grounding";
    detail = `Based on ${nGenre} rated book(s) in this genre${authorNote}.`;
  } else {
    level = "moderate";
    label = "Moderate grounding";
    detail = `Based on ${nGenre} rated book(s) in this genre, ${nAuthor} by this author.`;
  }

  const colors: Record<typeof level, { bg: string; border: string; text: string }> = {
    strong:    { bg: "var(--color-sage-light)", border: "var(--color-sage)", text: "var(--color-sage)" },
    moderate:  { bg: "var(--color-info-bg)", border: "var(--color-info-border)", text: "var(--color-info)" },
    thin:      { bg: "var(--color-warning-bg)", border: "var(--color-warning-border)", text: "var(--color-warning)" },
    "very-thin": { bg: "var(--color-danger-bg)", border: "var(--color-danger-border)", text: "var(--color-danger)" },
  };
  const c = colors[level];

  return (
    <div
      className="rounded-lg px-4 py-3 text-sm"
      style={{ background: c.bg, border: `1px solid ${c.border}` }}
    >
      <p className="font-semibold mb-0.5" style={{ color: c.text }}>
        {label}
      </p>
      <p style={{ color: c.text }}>{detail}</p>
    </div>
  );
}

/* A component the app has no score for. 0 is the "not scored" sentinel the
   whole app already uses for these — RankingsView renders a stored 0 as "—" for
   the same reason, and the predictor masks worldbuilding to 0 for genres that
   have none. Treated identically to a null so one convention covers both. */
function isUnscored(v: number | null | undefined): v is null | undefined {
  return v === null || v === undefined || v === 0;
}

/* ── Component grid (read-only, mirrors Rankings) ────────────────────────── */

function ComponentGrid({
  components,
  categoryOrder,
  kind,
  genre,
}: {
  components: ResearchResult["components"];
  categoryOrder: string[];
  kind: BookKind;
  genre: string;
}) {
  const wb = useWorldbuildingGenres();
  return (
    <div className="space-y-4">
      {categoryOrder.map((cat) => {
        const comps = components[cat];
        if (!comps) return null;
        // A genre without worldbuilding never shows it (the predictor masks it too).
        if (!showScoreCategory(cat, genre, wb, null, kind)) return null;
        // A whole category can be inapplicable: Worldbuilding is scored 0 for
        // realist genres, and the predictor now masks it to that same sentinel
        // rather than inventing a number (research_predict.mask_worldbuilding).
        // Drop the category rather than showing three 0.00 tiles, which read as
        // "terrible worldbuilding" instead of "there is none".
        if (Object.values(comps).every(isUnscored)) return null;
        return (
          <div key={cat}>
            <p
              className="text-xs font-semibold uppercase tracking-widest mb-2"
              style={{ color: "var(--color-muted)" }}
            >
              {cat}
            </p>
            <div
              className="grid gap-1.5"
              style={SCORE_GRID_STYLE}
            >
              {Object.entries(comps).map(([comp, val]) => (
                <ScoreTile key={comp} label={componentLabel(comp, kind)} value={isUnscored(val) ? null : val} digits={2} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ── Section card wrapper ────────────────────────────────────────────────── */


/* ═══════════════════════════════════════════════════════════════════════════
   DISCOVER MODE
   ═══════════════════════════════════════════════════════════════════════════ */

function PredictFlow({
  config,
  requestBoxRef,
}: {
  config: PredictFlowConfig;
  /** Owned by PredictClient. The Genres view fills this box and focuses it after
   *  switching back to Books, so the ref has to outlive this component's remounts
   *  (the fiction/nonfiction toggle and the Books / Genres switch remount it). */
  requestBoxRef?: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const { kind, categoryOrder } = config;
  const jobs = usePredictJobs();
  const run = jobs.runs[kind];

  // Every piece of run state and every async driver lives in the provider (see
  // lib/predict-jobs.tsx), which is mounted above the router in the root layout.
  // That is the whole point: this component can unmount the instant the reader
  // clicks another tab and the run carries on regardless. What is left here is
  // presentation — plus the derived sets below, which are cheap to recompute and
  // belong with the view that renders them.
  const {
    request, requestLabel, candidates, genNote, genSources, genLoading, genError,
    scored, scoringCount, scoringDone, saveResults, saving, saveProgress,
    repredictErrors, interrupted, cancelled, savedNote, saved, recent,
  } = run;
  const savedSet = useMemo(() => new Set(saved), [saved]);
  // Clear a stale generation error on arrival.
  //
  // Errors and results now have the same lifetime — the provider — but they want
  // opposite ones. Results surviving navigation IS the feature. An error banner
  // surviving it is a bug: it reports a moment, the page cannot know that moment
  // has passed, and a reader who fixed the cause (topped up credits, reconnected)
  // comes back to the app still insisting it is broken. Mount-only, so an error
  // raised while the reader is watching stays put.
  const { dismissGenError } = jobs;
  useEffect(() => {
    dismissGenError(kind);
  }, [kind, dismissGenError]);

  // One run per kind: the provider refuses to start a second while this one is
  // live (an abandoned loop would write into the new run), so the buttons that
  // start work say why instead of silently no-op-ing.
  // Guidance only. Keep discovery and title resolution on the original request.
  const [guide, setGuide] = useState<"A book" | "A series" | "Recommendations">("A book");
  const examples = config.examples[guide];
  const busy = isRunBusy(run);
  const scoring = scoringCount !== null;
  const refiningTitles = useMemo(() => new Set(run.refining), [run.refining]);
  const repredictingTitles = useMemo(() => new Set(run.repredicting), [run.repredicting]);
  const removed = useMemo(() => new Set(run.removed), [run.removed]);
  const scoredTitles = useMemo(() => new Set(scored.map((r) => r.title)), [scored]);

  const nCached = candidates?.filter((c) => c.cached).length ?? 0;
  const nNew = (candidates?.length ?? 0) - nCached;
  // While books are still arriving they keep their arrival order, so nothing
  // jumps under the reader; once scoring is done the list sorts by score once,
  // and the cards slide into place (useFlip below).
  const okScored = scored.filter((r) => !r.error);
  if (scoringDone) okScored.sort((a, b) => config.primaryScore(b) - config.primaryScore(a));
  const failedScored = scored.filter((r) => !!r.error);
  // Opt-out save model: every scored book is queued to save UNLESS the reader
  // removed it with the ✕. `kept` is what's shown + saved; `savable` also excludes
  // ones already saved so re-clicking Save doesn't re-POST (and hit a dup refusal).
  const kept = okScored.filter((r) => !removed.has(r.title));
  const savable = kept.filter((r) => !savedSet.has(r.title) && !(saveResults[r.title] && !saveResults[r.title].startsWith("Error")));
  // Candidates still waiting for their score — shown as cards straight away.
  const pending = (candidates ?? []).filter(
    (c) => !scoredTitles.has(c.title) && !removed.has(c.title),
  );
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useFlip(listRef);
  const nRemoved = removed.size;
  const refiningCount = refiningTitles.size;
  const groundable = 0;
  const grounded = 0;

  // The candidate list only earns its space while there is something to do with
  // it: trimming books before their call goes out. Once scoring has finished the
  // ranked cards below say everything it did, so it folds to one line. A single
  // named book never shows it at all — the card is the answer.
  const multi = (candidates?.length ?? 0) > 1;
  // A run a reload or Stop cut off before every candidate was scored.
  const canRescore =
    !busy && !!candidates && candidates.length > 0 &&
    (scored.length === 0 || !!interrupted);


  return (
    <div className="space-y-6">
      {/* A run that was still in flight when the page reloaded. The scores
          already in hand were restored from the tab's snapshot; anything mid-call
          died with the document. */}
      {interrupted && (
        <div
          className="rounded-lg px-4 py-3 text-sm flex items-start gap-3"
          style={{ background: "var(--color-warning-bg)", border: "1px solid var(--color-warning-border)", color: "var(--color-warning)" }}
        >
          <span className="flex-1">{interrupted}</span>
          <button
            onClick={() => jobs.dismissInterrupted(kind)}
            aria-label="Dismiss"
            className="flex-shrink-0 inline-flex items-center justify-center w-5 h-5 -mr-1 rounded"
          >
            <Glyph name="close" size={12} />
          </button>
        </div>
      )}

      {/* The reader pressed Stop. Sage, not amber: a partial run is the outcome
          they asked for, not something that went wrong. */}
      {cancelled && (
        <div
          role="status"
          className="rounded-lg px-4 py-3 text-sm flex items-start gap-3"
          style={{
            background: "var(--color-surface)",
            border: "1px solid currentColor",
            color: "var(--color-sage)",
          }}
        >
          <span className="flex-1">{cancelled}</span>
          <button
            onClick={() => jobs.dismissCancelled(kind)}
            aria-label="Dismiss"
            className="flex-shrink-0 inline-flex items-center justify-center w-5 h-5 -mr-1 rounded"
          >
            <Glyph name="close" size={12} />
          </button>
        </div>
      )}

      {/* A save finished and its cards were cleared — they live on the read
          queue now. Sage, like Stop: an outcome, not a problem. */}
      {savedNote && (
        <div
          role="status"
          className="rounded-lg px-4 py-3 text-sm flex items-start gap-3"
          style={{
            background: "var(--color-surface)",
            border: "1px solid currentColor",
            color: savedNote.startsWith("Removal unconfirmed") ? "var(--color-warning)"
              : run.undoing ? "var(--color-muted)" : "var(--color-sage)",
          }}
        >
          <span className="flex-1">
            {savedNote.startsWith("Added ") && "✓ "}{savedNote}{" "}
            <Link href={toReadHref(kind, saved.length === 1 ? saved[0] : undefined)} className="underline">
              {saved.length === 1 ? "View it in To-Read" : "Open To-Read"}
            </Link>
            {saved.length > 0 && !busy && (
              <>
                {" · "}
                <button type="button" onClick={() => jobs.undoSaved(kind)} className="underline font-semibold">
                  {savedNote.startsWith("Removal unconfirmed") && saved.length > 1 ? `Undo all ${saved.length} saves` : "Undo"}
                </button>
              </>
            )}
          </span>
          <button
            onClick={() => jobs.dismissSavedNote(kind)}
            aria-label="Dismiss"
            className="flex-shrink-0 inline-flex items-center justify-center w-5 h-5 -mr-1 rounded"
          >
            <Glyph name="close" size={12} />
          </button>
        </div>
      )}

      {/* Request input */}
      <Card className="predict-request mx-auto max-w-3xl">
        <h2 className="section-title text-center">What should you read next?</h2>
        <p className="text-sm text-center mt-2 mb-4 text-(--color-muted)">
          Get a prediction based on your ratings, preferences and reading history.
        </p>
        <div role="group" aria-label="Request examples" className="predict-guides">
          {(["A book", "A series", "Recommendations"] as const).map((label) => (
            <button type="button" key={label} aria-pressed={guide === label}
              onClick={() => setGuide(label)}>{label}</button>
          ))}
        </div>
        <label htmlFor="prediction-request" className="block mt-4 mb-1 text-sm font-semibold">
          {guide === "A book" ? "Title and optional author" : guide === "A series" ? "Series name and how many books" : "What are you in the mood for?"}
        </label>
        <textarea
          id="prediction-request"
          ref={requestBoxRef}
          className="w-full px-4 py-3 rounded-xl text-base border focus:outline-none focus:ring-2 resize-none"
          style={{ ...inputStyle, minHeight: "5.5rem" }}
          value={request}
          onChange={(e) => jobs.setRequest(kind, e.target.value)}
          onKeyDown={(e) => {
            // ⌘/Ctrl+Enter predicts; plain Enter still makes a newline.
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              jobs.generate(kind, guide === "A series");
            }
          }}
          placeholder={examples[0]}
        />
        <ScanBarcodeButton
          className="mt-2"
          onFound={(book) => {
            jobs.setRequest(kind, book.author ? `${book.title} by ${book.author}` : book.title);
            requestBoxRef?.current?.focus();
          }}
        />
        <div className="predict-actions flex flex-wrap items-center gap-3 mt-3">
          <SageButton
            onClick={() => jobs.generate(kind, guide === "A series")}
            disabled={busy || !request.trim()}
          >
            {genLoading ? "Finding books…" : scoring ? "Scoring…" : "Predict"}
          </SageButton>
          {busy ? (
            !genLoading && !scoring && (
              <span className="text-xs" style={{ color: "var(--color-faint)" }}>
                Finish or stop the current run first.
              </span>
            )
          ) : (
            <span className="text-xs hidden sm:inline" style={{ color: "var(--color-faint)" }}>
              ⌘↵
            </span>
          )}
          {/* Opt in to the OS-level notification. It fires only while this tab is
              in the BACKGROUND — on screen, the in-app banner already says it. */}
          <span className="ml-auto">
            <PredictNotifyToggle />
          </span>
        </div>
        {/* Your last few requests, one tap to run again or tweak. */}
        {recent.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 mt-3" aria-label="Recent requests">
            <span className="text-xs font-medium" style={{ color: "var(--color-faint)" }}>Recent</span>
            {recent.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => {
                  jobs.setRequest(kind, q);
                  requestBoxRef?.current?.focus();
                }}
                disabled={busy}
                className="btn-quiet px-3 py-1.5 rounded-full text-xs font-medium disabled:opacity-40 max-w-full truncate"
                style={{ color: "var(--color-ink)" }}
              >
                {q}
              </button>
            ))}
          </div>
        )}
        {/* Tap to fill — one of each kind of request the flow understands. */}
        <div className="flex flex-wrap gap-2 mt-3" aria-label="Example requests">
          {examples.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                jobs.setRequest(kind, ex);
                requestBoxRef?.current?.focus();
              }}
              disabled={busy}
              // Same example-chip look as the /try page's suggestions.
              className="px-3 py-1.5 rounded-full text-xs font-medium disabled:opacity-40 transition-colors"
              style={{ background: "var(--color-surface-2)", color: "var(--color-ink)", border: "1px solid var(--color-rule)" }}
            >
              {ex}
            </button>
          ))}
        </div>
        <p className="text-xs mt-3 mb-3" style={{ color: "var(--color-faint)" }}>
          {config.countHint}
        </p>
        <div role="status" className="sr-only">
          {genLoading ? "Finding books…" : kept.length ? `${kept.length} prediction${kept.length === 1 ? "" : "s"} ready` : scoring ? "Scoring books…" : ""}
        </div>
        {kept.length > 0 && (
          <button type="button" className="btn-quiet mt-2 min-h-11 text-sm sm:hidden"
            onClick={() => {
              resultsHeading.current?.focus({ preventScroll: true });
              resultsHeading.current?.scrollIntoView({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" });
            }}>
            View predictions ({kept.length})
          </button>
        )}
        {genError && (
          <div className="mt-3">
            <ErrorBox
              message={genError}
              onDismiss={() => jobs.dismissGenError(kind)}
            />
          </div>
        )}
      </Card>

      {/* ONE progress strip for the whole run — finding, scoring, grounding,
          saving — with one Stop. The phases run back to back, so a bar per phase
          scattered down the page made the reader hunt for which one was moving. */}
      <RunStrip
        genLoading={genLoading}
        scoringCount={scoringCount}
        nCandidates={candidates?.length ?? 0}
        nNew={nNew}
        refiningCount={refiningCount}
        grounded={grounded}
        groundable={groundable}
        repredictingCount={repredictingTitles.size}
        saving={saving}
        saveProgress={saveProgress}
        onStop={() => jobs.cancelRun(kind)}
      />

      {candidates && candidates.length === 0 && (
        <InfoBox message={genNote || "The model didn't return any fresh candidates — try rephrasing or widening the request."} />
      )}

      {candidates && candidates.length > 0 && genNote && (
        <InfoBox message={genNote} />
      )}

      {/* What this run is for, once books have been found. */}
      {candidates && candidates.length > 0 && (
        <div className="text-xs -mt-2" style={{ color: "var(--color-muted)" }}>
          {multi ? <>{candidates.length} candidates for <em>{requestLabel}</em></> : <em>{requestLabel}</em>}
          {" · "}{nCached} cache matches{nNew > 0 ? ` · ${nNew} without a match (${config.newCostHint})` : ""}
          <SeriesSources sources={genSources} />
        </div>
      )}

      {canRescore && (
        <SageButton onClick={() => jobs.score(kind)}>
          {scored.length > 0 ? "Score again" : `Score ${candidates!.length} candidate${candidates!.length !== 1 ? "s" : ""}`}
        </SageButton>
      )}

      {/* Results: every book as a card from the moment it's found. Scored ones
          lead (arrival order while scoring, then sorted once); the rest wait
          below as "scoring…" cards that can be ✕'d before their call goes out. */}
      {(okScored.length > 0 || pending.length > 0) && (
        <div className="space-y-4">
          <div>
            <h2 ref={resultsHeading} tabIndex={-1} className="section-title scroll-mt-24">
              {scoringDone ? `Ranked by your predicted ${config.primaryLabel}` : "Predicting…"}
            </h2>
            <p className="text-xs mt-1" style={{ color: "var(--color-muted)" }}>
              {config.showGroundingBadge
                ? "Check each book’s save status below. When available, reader reviews can update the saved score in the background."
                : "Check each book’s save status below. Low-confidence estimates — the rated nonfiction library is still small."}
            </p>
          </div>

          <div ref={listRef} className="relative space-y-3">
            {kept.map((r, i) => (
              <div key={r.title} data-flip={r.title}>
                <ScoredCard
                  result={r}
                  rank={i + 1}
                  lead={scoringDone && multi && i === 0 && kept.length > 1}
                  defaultOpen={!multi}
                  asSheet={multi}
                  saved={savedSet.has(r.title)}
                  primaryScore={config.primaryScore(r)}
                  showGroundingBadge={config.showGroundingBadge}
                  categoryOrder={r.category_order?.length ? r.category_order : categoryOrder}
                  kind={kind}
                  onRemove={() => jobs.removeBook(kind, r.title)}
                  saveMsg={saveResults[r.title]}
                  refining={refiningTitles.has(r.title)}
                  repredicting={repredictingTitles.has(r.title)}
                  onRepredict={config.hasRepredict ? () => jobs.repredictOne(kind, r.title) : undefined}
                  repredictError={repredictErrors[r.title]}
                />
              </div>
            ))}
            {scoring && pending.map((c) => (
              <div key={c.title} data-flip={c.title}>
                <PendingCard
                  title={c.title}
                  author={c.author}
                  onRemove={() => jobs.removeBook(kind, c.title)}
                />
              </div>
            ))}
          </div>

          {failedScored.length > 0 && (
            <div
              className="rounded-lg px-4 py-3 text-sm"
              style={{ background: "var(--color-warning-bg)", border: "1px solid var(--color-warning-border)", color: "var(--color-warning)" }}
            >
              Could not score:{" "}
              {failedScored.map((r) => `${r.title} (${r.error})`).join(", ")}
            </div>
          )}

          {/* Books not on the list: removed with ✕, after an Undo, or a save
              that failed. Saving them is one press. */}
          {!scoring && !saving && !run.undoing && (savable.length > 0 || nRemoved > 0) && (
            <div className="flex items-center gap-3 pt-1 flex-wrap">
              <p className="text-sm" style={{ color: "var(--color-muted)" }}>
                {savable.length > 0
                  ? `${savable.length} book${savable.length > 1 ? "s" : ""} without a confirmed save`
                  : ""}
                {savable.length > 0 && nRemoved > 0 ? " · " : ""}
                {nRemoved > 0 ? `${nRemoved} removed` : ""}
              </p>
              {nRemoved > 0 && (
                <button
                  onClick={() => jobs.restoreAll(kind)}
                  className="text-xs underline"
                  style={{ color: "var(--color-sage)" }}
                >
                  Restore {nRemoved}
                </button>
              )}
              {savable.length > 0 && (
                <SageButton onClick={() => jobs.save(kind, savable)} disabled={saving}>
                  {`Save ${savable.length} to ${config.saveButtonNoun}`}
                </SageButton>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ── A found book still waiting for its score ─────────────────────────────── */

function PendingCard({ title, author, onRemove }: { title: string; author: string; onRemove: () => void }) {
  return (
    <div className="queue-card prediction-arrival flex items-center gap-3 sm:gap-4 px-4 sm:px-5 py-3" aria-busy="true">
      <CoverTintWash title={title} author={author} under />
      <span className="rank-num" aria-hidden="true">·</span>
      <BookCover title={title} author={author} className="w-10 sm:w-11 animate-pulse" />
      <div className="flex-1 min-w-0">
        <p className="font-display font-semibold leading-tight text-base truncate" style={{ color: "var(--color-ink)" }}>{title}</p>
        <p className="text-sm truncate" style={{ color: "var(--color-muted)" }}>
          {author}
          <span className="ml-2 text-xs animate-pulse" style={{ color: "var(--color-faint)" }}>awaiting score</span>
        </p>
      </div>
      <button
        type="button"
        onClick={onRemove}
        className="flex-shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-md"
        style={{ color: "var(--color-faint)" }}
        title="Skip — don't score this book"
        aria-label={`Skip ${title}`}
      >
        <Glyph name="close" size={14} />
      </button>
    </div>
  );
}

/* ── Series sources line ─────────────────────────────────────────────────── */

function SeriesSources({ sources }: { sources: string[] }) {
  if (sources.length === 0) return null;
  return (
    <p className="text-xs mt-2" style={{ color: "var(--color-faint)" }}>
      Series data from Goodreads:{" "}
      {sources.slice(0, 3).map((u, i) => (
        <span key={u}>
          {i > 0 ? " · " : ""}
          <a href={u} target="_blank" rel="noreferrer" style={{ textDecoration: "underline" }}>
            {u.replace(/^https?:\/\/(www\.)?/, "").slice(0, 48)}
          </a>
        </span>
      ))}
    </p>
  );
}

/* ── Run progress strip ──────────────────────────────────────────────────── */

/** The one place a run reports progress. Shows whichever phase is live — they
 *  run back to back (find → score → ground → save), with a re-predict possible
 *  alongside — and one Stop that halts all of it (cancelRun covers the whole run). */
function RunStrip({
  genLoading, scoringCount, nCandidates, nNew,
  refiningCount, grounded, groundable, repredictingCount,
  saving, saveProgress, onStop,
}: {
  genLoading: boolean;
  scoringCount: number | null;
  nCandidates: number;
  nNew: number;
  refiningCount: number;
  grounded: number;
  groundable: number;
  repredictingCount: number;
  saving: boolean;
  saveProgress: { done: number; total: number };
  onStop: () => void;
}) {
  let bar: React.ReactNode = null;
  if (genLoading) {
    bar = (
      <ProgressBar
        label="Finding books…"
        hint="Usually a few seconds; longer when the request needs a web lookup for series order."
      />
    );
  } else if (scoringCount !== null) {
    bar = (
      <ProgressBar
        value={scoringCount}
        max={nCandidates}
        label={`Processed ${scoringCount} of ${nCandidates}`}
        hint={nNew > 0 ? `Research may take longer for the ${nNew} without a cache match.` : undefined}
      />
    );
  } else if (saving && saveProgress.total > 0) {
    bar = (
      <ProgressBar
        value={saveProgress.done}
        max={saveProgress.total}
        label={`Saving · ${saveProgress.done} of ${saveProgress.total} processed`}
        hint="Each prediction saves first. Extra details can appear later on To-Read."
      />
    );
  } else if (refiningCount > 0 && groundable > 0) {
    bar = (
      <ProgressBar
        value={groundable > 0 ? grounded : undefined}
        max={groundable}
        label={`Grounding with reviews · ${grounded} of ${groundable} done`}
        hint="Scores already shown are usable — you can save now."
      />
    );
  } else if (repredictingCount > 0) {
    bar = <ProgressBar label={`Refreshing ${repredictingCount} from scratch…`} />;
  }
  if (!bar) return null;
  return (
    <div
      className="rounded-xl px-5 py-4 -mt-2"
      style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
    >
      {bar}
      <div className="flex items-center gap-3 mt-2 flex-wrap">
        <StopButton onClick={onStop} />
        {/* The run is owned by the root layout, not this page, so leaving is
            genuinely safe — say so, since nothing on screen would suggest it. */}
        <span className="text-xs" style={{ color: "var(--color-faint)" }}>
          Keeps running if you switch tabs.{" "}
          <PredictNotifyPrompt />
        </span>
      </div>
    </div>
  );
}

/* ── Scored candidate card ───────────────────────────────────────────────── */
/* ── Where a prediction would land ─────────────────────────────────────────
   The reader's rated fiction, best first, so a result card can show the two
   books its served rank sits between. Presentation only: the rank is the
   server's (result.rank, computed against this same library) and is used as an
   index; nothing is re-ranked here. */
type LibraryBook = { title: string; author: string; wa: number };
const LibraryContext = createContext<LibraryBook[]>([]);

function useLanding(result: ResearchResult, kind: BookKind): BookStanding | null {
  const library = useContext(LibraryContext);
  return useMemo(() => {
    // Fiction ranks by WA, which is what the library is ordered by; nonfiction
    // predictions rank by Total Average, so there's no matching list here.
    if (kind !== "fiction" || !library.length || !(result.rank >= 1)) return null;
    const key = result.title.trim().toLowerCase();
    if (library.some((b) => b.title.trim().toLowerCase() === key)) return null; // already read
    const sorted = [...library].sort((a, b) => b.wa - a.wa);
    const at = result.rank - 1; // books ahead of it
    const above = sorted[at - 1];
    const below = sorted[at];
    if (!above && !below) return null;
    return {
      wa: result.wa,
      rank: result.rank,
      of: result.total,
      above: above ? { ...above, rank: result.rank - 1 } : null,
      below: below ? { ...below, rank: result.rank + 1 } : null,
    };
  }, [library, kind, result.rank, result.title, result.wa, result.total]);
}

function ScoredCard({
  result,
  rank,
  defaultOpen = false,
  primaryScore,
  showGroundingBadge,
  categoryOrder,
  kind,
  onRemove,
  saveMsg,
  refining,
  onRefine,
  repredicting,
  onRepredict,
  repredictError,
  lead = false,
  asSheet = false,
  saved = false,
}: {
  /** Open the detail in the book sheet (a multi-book run) rather than inline. */
  asSheet?: boolean;
  /** Already on the to-read list (auto-saved). */
  saved?: boolean;
  result: ScoredCandidate;
  rank: number;
  /** The top card of a multi-book run — drawn larger, labelled "Best match". */
  lead?: boolean;
  /** Open on first render — used when the run is a single named book, where the
   *  detail IS the answer. */
  defaultOpen?: boolean;
  /** The value shown in the badge + used for ranking: WA (fiction) or Total
   *  Average (nonfiction). */
  primaryScore: number;
  /** Fiction shows the grounding badge; nonfiction shows the honest low-confidence
   *  note instead (no grounding/interval signal is available for it). */
  showGroundingBadge: boolean;
  categoryOrder: string[];
  kind: BookKind;
  onRemove: () => void;
  saveMsg?: string;
  refining?: boolean;
  onRefine?: () => void;
  /** A no-cache re-score of this one book is in flight. */
  repredicting?: boolean;
  /** Fiction only — undefined hides the affordance entirely (nonfiction). */
  onRepredict?: () => void;
  repredictError?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const alreadyListed = saveMsg === ALREADY_LISTED;
  const removalUnconfirmed = saveMsg === "Saved · removal unconfirmed";
  const landing = useLanding(result, kind);
  const scoreNode = useRef<HTMLSpanElement>(null);
  useEffect(() => watchScore(scoreNode.current?.querySelector<HTMLElement>(".cover-score-badge"), result.components),
    [result.components]);
  const hasBand = kind === "fiction" && result.wa_low != null && result.wa_high != null;
  const tierClass = result.tier && tierSpineClass(result.tier);
  void onRefine;   // grounding now happens after save, server-side
  const [upNext, setUpNext] = useState<"idle" | "adding" | "added" | "error">("idle");
  const addToUpNext = () => {
    setUpNext("adding");
    PREDICT_RUNNERS[kind].addToUpNext(result.title)
      .then(() => setUpNext("added"))
      .catch(() => setUpNext("error"));
  };

  // One quiet status word in the header instead of buttons: the score in the
  // badge is what the reader scans for, and the actions live one tap away in
  // the open card. Work in flight still shows here so a changing badge is
  // explained without opening anything.
  const status = repredicting
    ? { text: "refreshing…", color: "var(--color-muted)", pulse: true }
    : refining
      ? { text: "grounding…", color: "var(--color-muted)", pulse: true }
      : result.sourcing === "hybrid"
        ? { text: "✓ reviews", color: "var(--color-sage)", pulse: false }
        : null;

  const body = (
    <div
      className="px-5 py-4 space-y-4"
      style={{
        borderTop: "1px solid var(--color-rule)",
        background: "var(--color-ground)",
      }}
    >

      {/* On the list: where it went, and the next step. */}
      {(saved || alreadyListed) && (
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={addToUpNext}
            disabled={upNext === "adding" || upNext === "added"}
            className="px-3 py-1.5 rounded-lg text-sm font-semibold disabled:opacity-70"
            style={{ background: "var(--color-action)", color: "var(--color-on-accent)" }}
          >
            {upNext === "added" ? "✓ In Up Next" : upNext === "adding" ? "Adding…" : "Add to Up Next"}
          </button>
          <Link href={toReadHref(kind, result.title)} className="btn-quiet px-3 py-1.5 rounded-lg text-sm font-semibold" style={{ color: "var(--color-sage)" }}>
            View in To-Read
          </Link>
          {upNext === "error" && <span className="text-xs" style={{ color: "var(--color-danger)" }}>Couldn&rsquo;t add it — try again.</span>}
        </div>
      )}
      {/* The reveal: the score counts up, the served 80% band draws out
          from it, and (fiction) the two books it would sit between. */}
      {!asSheet && (
        <div className="predict-reveal prediction-summary">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            {result.tier && tierClass && (
              <span>Predicted tier <TierTag tier={result.tier} fill={tierBadgeFill(tierClass, 0, 1)} /></span>
            )}
            {result.rank > 0 && <span>Expected rank #{result.rank}{result.total > 0 && ` of ${result.total}`}</span>}
            {saved && <span className="text-(--color-sage)">Saved to To-Read</span>}
          </div>
          <div className="flex items-end gap-3">
            <span className="predict-reveal-score">
              <CountUp text={primaryScore.toFixed(2)} />
            </span>
            <span className="text-xs leading-snug pb-1" style={{ color: "var(--color-muted)" }}>
              {kind === "nonfiction" ? "Predicted total average" : "Predicted WA"}
              {hasBand && kind === "fiction" && (
                <>
                  <br />
                  <span className="tabular-nums">80% range {result.wa_low!.toFixed(2)}–{result.wa_high!.toFixed(2)}</span>
                </>
              )}
            </span>
          </div>
          {/* Empirical 80% interval from LOO residuals at this data density. */}
          {hasBand && (result.stale || result.bucket_label || result.pooled) && (
            <p className="text-xs text-(--color-muted)">
              {[result.stale && "Stale calibration", result.bucket_label, result.pooled && "Pooled range"].filter(Boolean).join(" · ")}
            </p>
          )}
          {hasBand && <IntervalBar point={result.wa} low={result.wa_low!} high={result.wa_high!} reveal />}
        </div>
      )}
      {asSheet && hasBand && <IntervalBar point={result.wa} low={result.wa_low!} high={result.wa_high!} reveal />}
      {landing && <LandingLadder neighboursOnly={asSheet} predicted title={result.title} author={result.author} standing={landing} />}

      <div className="flex items-center gap-3 text-sm flex-wrap">
        {!asSheet && !!result.words && (
          <span style={{ color: "var(--color-muted)" }}>
            ~{result.words.toLocaleString()} words
          </span>
        )}
        {/* Re-predict is the no-cache fresh look; for a saved book it also
            updates the stored prediction. Reader-review grounding is no
            longer a step here: it runs server-side after the save. */}
        <span className="ml-auto flex gap-2">

          {onRepredict && (
            <button
              onClick={onRepredict}
              disabled={repredicting}
              className="btn-quiet text-xs px-2 py-1 rounded-md disabled:opacity-60"
              style={{
                color: repredicting ? "var(--color-sage)" : "var(--color-muted)",
                background: repredicting ? "var(--color-sage-light)" : undefined,
              }}
              title="Ignore the cached research and predict this book again from scratch"
            >
              {repredicting ? "Refreshing…" : "Refresh prediction"}
            </button>
          )}
        </span>
      </div>

      {/* PRIMARY reliability: the grounding badge (fiction) or the honest
          low-confidence note (nonfiction — no grounding/interval available). */}
      {showGroundingBadge ? (
        <GroundingBadge nGenre={result.n_genre} nAuthor={result.n_author} />
      ) : (
        <InfoBox
          message={
            `Low confidence — only ${result.total} nonfiction book` +
            `${result.total === 1 ? "" : "s"} rated, so this leans on priors. ` +
            `Treat as a rough estimate until the library grows.`
          }
        />
      )}

      <details className="prediction-why">
        <summary className="cursor-pointer font-semibold py-3">Why this score?</summary>
        <p className="text-sm mb-3 text-(--color-muted)">
          {kind === "fiction"
            ? "Your genre weights combine the component scores into the predicted weighted average."
            : "The predicted total average combines the nonfiction category scores."}
        </p>
        <p className="text-xs" style={{ color: "var(--color-faint)" }}>
          Model self-confidence: {result.conf}
          {showGroundingBadge && " — less reliable than the grounding signal above."}
        </p>

        <ComponentGrid components={result.components} categoryOrder={categoryOrder} kind={kind} genre={result.genre} />
      </details>

      {result.blurb && (
        <div>
          <p className="text-xs font-semibold mb-1" style={{ color: "var(--color-muted)" }}>
            {result.blurbFull ? "About this book" : "Draft blurb"}
          </p>
          {result.blurb && (
            <p
              className="text-sm leading-relaxed whitespace-pre-line"
              style={{ color: result.blurbFull ? "var(--color-ink)" : "var(--color-muted)" }}
            >
              {result.blurb}
            </p>
          )}
        </div>
      )}
      {result.keywords && (
        <p className="text-xs" style={{ color: "var(--color-faint)" }}>
          {result.keywords}
        </p>
      )}

    </div>
  );

  return (
    <div
      className={`queue-card prediction-arrival${lead ? " is-next" : ""}`}
      style={{ "--i": Math.min(rank - 1, 10) } as React.CSSProperties}
    >
      <CoverTintWash title={result.title} author={result.author} under />
      {/* Header row */}
      <div
        className="app-row flex items-center gap-3 sm:gap-4 px-4 sm:px-5 py-3 cursor-pointer"
        onClick={() => setOpen((o) => !o)}
      >
        {asSheet && <span className={`rank-num${lead ? " is-podium" : ""}`}>{rank}</span>}
        <span ref={scoreNode} className={refining || repredicting ? "animate-pulse" : undefined}>
          <CoverScore
            title={result.title}
            author={result.author}
            score={primaryScore.toFixed(2)}
            series={result.series}
            volume={result.series_number}
            className={!asSheet ? "w-16 sm:w-24" : lead ? "w-14 sm:w-16" : "w-10 sm:w-11"}
          />
        </span>
        <div className="flex-1 min-w-0">
          {lead && <p className="queue-next-label">Best match</p>}
          <p
            className={`font-display font-semibold leading-tight ${!asSheet ? "text-lg break-words" : lead ? "text-lg line-clamp-2" : "text-base truncate"}`}
            style={{ color: "var(--color-ink)" }}
          >
            {result.title}
          </p>
          <p className={asSheet ? "text-sm truncate" : "text-sm break-words"} style={{ color: "var(--color-muted)" }}>
            {result.author}
            {status && (
              <span
                className={`sm:hidden ml-2 text-xs${status.pulse ? " animate-pulse" : ""}`}
                style={{ color: status.color }}
              >
                {status.text}
              </span>
            )}
          </p>
        </div>
        <div className="hidden sm:flex flex-col items-end gap-1 flex-shrink-0">
          <span className="genre-chip">{result.genre}</span>
          {/* Open, the card shows where it would land in full — don't say it twice. */}
          {!open && result.rank > 0 && (
            <span className="text-xs" style={{ color: "var(--color-faint)" }}>
              rank ~{result.rank} of {result.total}
            </span>
          )}
        </div>
        {status && (
          <span
            className={`text-xs flex-shrink-0 hidden sm:inline${status.pulse ? " animate-pulse" : ""}`}
            style={{ color: status.color }}
          >
            {status.text}
          </span>
        )}
        <button type="button" aria-expanded={open}
          aria-label={`${open ? "Hide" : "Show"} prediction for ${result.title}`}
          className="btn-quiet shrink-0 p-1">
          <svg
            className="w-4 h-4 flex-shrink-0 transition-transform"
            style={{
              color: "var(--color-faint)",
              transform: open ? "rotate(180deg)" : "none",
            }}
            fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 8.5l7 7 7-7" />
          </svg>
        </button>
        {/* ✕: before its save, drops the book; after, takes it off the to-read list. */}
        <button
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="flex-shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-md"
          style={{ color: "var(--color-faint)" }}
          title={saved ? "Remove from your to-read list" : "Remove — don't save this book"}
          aria-label={saved ? `Remove ${result.title} from your to-read list` : `Remove ${result.title}`}
        >
          <Glyph name="close" size={14} />
        </button>
      </div>

      {/* Expanded detail: inline for a single named book (the detail IS the
          answer), the book sheet for a run of several. */}
      {open && !asSheet && body}
      {open && asSheet && (
        <BookDetailSheet
          kind={kind}
          title={result.title}
          author={result.author}
          score={primaryScore.toFixed(2)}
          series={result.series}
          volume={result.series_number}
          predicted
          scoreLabel={kind === "nonfiction" ? "Predicted total average" : "Predicted WA"}
          kicker={[saved ? "Saved to To-Read" : "Prediction", result.rank > 0 &&
            `Expected rank #${result.rank}${result.total > 0 ? ` of ${result.total}` : ""}`].filter(Boolean).join(" · ")}
          tier={result.tier ?? undefined}
          tierFill={tierClass ? tierBadgeFill(tierClass, 0, 1) : undefined}
          range={hasBand ? {
            text: `${result.wa_low!.toFixed(2)}–${result.wa_high!.toFixed(2)}`,
            basis: [result.bucket_label, result.pooled && "Pooled range"].filter(Boolean).join(" · "),
            stale: result.stale,
          } : undefined}
          facts={[
            result.genre,
            result.words ? `${Math.round(result.words / 1000)}k words` : null,
          ]}
          onClose={() => setOpen(false)}
        >
          {body}
        </BookDetailSheet>
      )}

      {/* Re-predict failure — in the always-visible strip, not the collapsed
          panel, so a failed press can't report itself somewhere unseen. */}
      {repredictError && (
        <div
          className="px-5 py-2"
          style={{
            borderTop: "1px solid var(--color-rule)",
            background: "var(--color-surface)",
          }}
        >
          <p className="text-xs" style={{ color: "var(--color-warning)" }}>{repredictError}</p>
        </div>
      )}

      {/* Save result row — only appears once this book has been saved. */}
      {saveMsg && (
        <div
          className="px-5 py-2 flex items-center justify-between gap-3"
          style={{
            borderTop: "1px solid var(--color-rule)",
            background: "var(--color-surface)",
          }}
        >
          <p
            className="text-xs"
            role="status"
            style={{ color: saveMsg.startsWith("Error") ? "var(--color-danger)"
              : !removalUnconfirmed && (alreadyListed || saveMsg.startsWith("Saved")) ? "var(--color-sage)" : "var(--color-warning)" }}
          >
            {removalUnconfirmed ? "Removal unconfirmed. Check To-Read before retrying."
              : saveMsg === "Saved" ? "✓ Saved to To-Read"
              : saveMsg.startsWith("Saved ·") ? "✓ " + saveMsg : saveMsg}
          </p>
          {/* An open single-book card already has this button in its body. */}
          {(saved || alreadyListed) && !removalUnconfirmed && (asSheet || !open) && (
            <Link href={toReadHref(kind, result.title)} aria-label={`View ${result.title} in To-Read`}
              className="btn-quiet shrink-0 px-3 py-1.5 rounded-lg text-sm font-semibold" style={{ color: "var(--color-sage)" }}>
              View in To-Read
            </Link>
          )}
        </div>
      )}
    </div>
  );
}


/* ═══════════════════════════════════════════════════════════════════════════
   PER-KIND CONFIG — fiction and nonfiction share ONE flow component (PredictFlow);
   only these config objects differ. Fiction reproduces the original behaviour
   exactly (WA primary, grounded eager-refine, conformal interval when present).
   Nonfiction ranks by Total Average, has no grounded-refine and no residual
   interval, and shows the honest low-confidence note instead of a grounding badge.

   This is now PRESENTATION ONLY. The calls a run actually makes live in
   lib/predict-runners.ts, keyed by the same `kind`, because the background job
   provider has to drive a run with no page mounted and therefore no config in
   hand. Anything here that describes BEHAVIOUR (primaryScore, whether a refine
   or re-predict path exists) is read off that runner rather than restated, so
   the two can't drift.
   ═══════════════════════════════════════════════════════════════════════════ */

interface PredictFlowConfig {
  /** Selects both the runner and this kind's slice of the job provider's state. */
  kind: BookKind;
  categoryOrder: string[];
  /** Badge label + heading noun: "WA" (fiction) or "Total Average" (nonfiction). */
  primaryLabel: string;
  /** The score a card leads with and the ranked list sorts by. Read off the
   *  runner — the eager-refine pass ranks by the same function. */
  primaryScore: (r: ScoredCandidate) => number;
  /** Fiction shows the grounding badge; nonfiction shows the low-confidence note. */
  showGroundingBadge: boolean;
  countHint: string;
  /** Tap-to-fill example requests under the box (a series, a mood, one book). */
  examples: Record<"A book" | "A series" | "Recommendations", string[]>;
  /** Per-new-candidate cost phrase in the candidate-table footer. */
  newCostHint: string;
  saveButtonNoun: string;  // "Save N to {saveButtonNoun}"
  /** Whether this kind has a grounded-refine path at all (fiction only). When
   *  false the refine banner and every per-card Refine affordance disappear. */
  hasRefine: boolean;
  /** Whether this kind offers the per-card no-cache Re-predict (fiction only —
   *  nonfiction's lives on its read-queue, where it can persist the result). */
  hasRepredict: boolean;
}

function makeFictionConfig(categoryOrder: string[]): PredictFlowConfig {
  return {
    kind: "fiction",
    categoryOrder,
    primaryLabel: "WA",
    primaryScore: PREDICT_RUNNERS.fiction.primaryScore,
    showGroundingBadge: true,
    countHint:
      "State how many you want in your request (e.g. “the 5 main books of …”, “a few " +
      "cozy mysteries”) — or name a single book to predict it directly.",
    examples: {
      "A book": ["Hyperion by Dan Simmons", "Jade City by Fonda Lee"],
      "A series": ["The main books of the Stormlight Archive", "The first 3 books of Malazan"],
      Recommendations: ["5 epic fantasies with exceptional endings", "A book like Toll the Hounds", "Underrated sci-fi from the 2010s"],
    },
    newCostHint: "~1¢ and a few seconds each",
    saveButtonNoun: "To-Read",
    hasRefine: !!PREDICT_RUNNERS.fiction.refine,
    hasRepredict: !!PREDICT_RUNNERS.fiction.repredict,
  };
}

function makeNonfictionConfig(categoryOrder: string[]): PredictFlowConfig {
  return {
    kind: "nonfiction",
    categoryOrder,
    primaryLabel: "Total Average",
    primaryScore: PREDICT_RUNNERS.nonfiction.primaryScore,
    showGroundingBadge: false,
    countHint:
      "State how many you want in your request (e.g. “5 books on stoicism”, “a few " +
      "history books”) — or name a single book to predict it directly.",
    examples: {
      "A book": ["Thinking, Fast and Slow by Daniel Kahneman", "Sapiens by Yuval Noah Harari"],
      "A series": ["The first 3 books of The Story of Civilization", "The Liberation Trilogy by Rick Atkinson"],
      Recommendations: ["5 books on behavioral economics", "Something like Sapiens but about economics", "The best military history of WWII"],
    },
    newCostHint: "one Opus call each",
    saveButtonNoun: "To-Read",
    hasRefine: !!PREDICT_RUNNERS.nonfiction.refine,
    hasRepredict: !!PREDICT_RUNNERS.nonfiction.repredict,
  };
}

/* ═══════════════════════════════════════════════════════════════════════════
   ROOT PAGE COMPONENT
   ═══════════════════════════════════════════════════════════════════════════ */

/** Predict's two views: a book (or series, or recommendations) scored against
 *  your ratings, and which genres your ratings favour. One page, one switch —
 *  Genres was its own page under Explore until the owner folded it back in
 *  (2026-12-19); /predict/genres redirects to /predict?view=genres. */
export type PredictView = "books" | "genres";
const PREDICT_VIEWS = [
  { id: "books", label: "Books" },
  { id: "genres", label: "Genres" },
] as const satisfies readonly { id: PredictView; label: string }[];

export default function PredictClient({
  categoryOrder,
  nonfictionCategoryOrder,
  library = [],
  initialKind = "fiction",
  initialView = "books",
  shelfCounts,
}: {
  categoryOrder: string[];
  nonfictionCategoryOrder: string[];
  /** Which view opens: Books unless the URL asked for ?view=genres. Local, not
   *  in the job provider — every fresh open of Predict should land on Books. */
  initialView?: PredictView;
  /** The shelf read most — the page opens on it unless a kind was already chosen. */
  initialKind?: BookKind;
  /** Books read per shelf, for the title menu. */
  shelfCounts?: Partial<Record<BookKind, number>>;
  /** The reader's rated fiction (title / author / WA) for "where it would land". */
  library?: LibraryBook[];
}) {
  // The toggle's position lives in the job provider, not in local state: the
  // finish banner opens this page on whichever kind actually finished, and the
  // choice survives navigating away mid-run like everything else does.
  const jobs = usePredictJobs();
  const { activeKind: kind, setActiveKind: setKind, suggestKind } = jobs;
  useEffect(() => { suggestKind(initialKind); }, [suggestKind, initialKind]);
  const fictionConfig = useMemo(() => makeFictionConfig(categoryOrder), [categoryOrder]);
  const nonfictionConfig = useMemo(
    () => makeNonfictionConfig(nonfictionCategoryOrder),
    [nonfictionCategoryOrder],
  );

  const [view, setView] = useState<PredictView>(initialView);

  // Arriving with a request already filled in — from the Genres view's "Find
  // books like this", or from another page's hand-off (lib/predict-handoff). The
  // ref is held here rather than in PredictFlow because the kind toggle and the
  // view switch both remount that component, and the flag is consumed once (and
  // only once the Books view is showing) so a later visit is left alone.
  const requestBoxRef = useRef<HTMLTextAreaElement>(null);
  const { consumeArrivalFocus, setRequest, requestFocusOnArrival } = jobs;
  useEffect(() => {
    if (view !== "books" || !consumeArrivalFocus()) return;
    requestBoxRef.current?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "center" });
    requestBoxRef.current?.focus({ preventScroll: true });
  }, [consumeArrivalFocus, view]);

  /** "Find books like this" on a genre pick. Genre evidence reads the FICTION
   *  library, so this forces the kind too: landing on the nonfiction flow
   *  holding a fiction request is a dead end. */
  const handOffGenreRequest = useCallback(
    (request: string) => {
      setRequest("fiction", request);
      setKind("fiction");
      requestFocusOnArrival();
      setView("books");
    },
    [setRequest, setKind, requestFocusOnArrival],
  );

  return (
    <div>
      {/* Page header. Genres reads fiction alone, so there the title names the
          shelf but offers no choice (a one-option KindTitle). */}
      <div className="mb-4 mx-auto max-w-3xl">
        <KindTitle
          className="font-display text-3xl font-bold leading-tight"
          style={{ color: "var(--color-ink)" }}
          value={view === "genres" ? "fiction" : kind}
          onChange={(k) => setKind(k as BookKind)}
          options={view === "genres" ? ["fiction"] : ["fiction", "nonfiction"]}
          counts={shelfCounts}
        >
          Predict
        </KindTitle>
      </div>
      <ViewModeButtons
        modes={PREDICT_VIEWS}
        value={view}
        onChange={setView}
        ariaLabel="Predict"
        className="mb-6 mx-auto max-w-3xl"
      />

      {view === "genres" ? (
        // Its state lives in the job provider, so a recommendation (or one
        // still being written) survives flipping to Books and back.
        <GenreRecommenderView onUseRequest={handOffGenreRequest} />
      ) : (
        // key={kind} remounts the flow when the toggle flips. The two kinds' RUNS
        // can no longer leak into each other regardless (the provider keys them
        // separately), but this still resets the view-local card open/closed
        // state, which should not carry across the toggle.
        <LibraryContext.Provider value={library}>
          <PredictFlow
            key={kind}
            config={kind === "fiction" ? fictionConfig : nonfictionConfig}
            requestBoxRef={requestBoxRef}
          />
        </LibraryContext.Provider>
      )}
    </div>
  );
}
