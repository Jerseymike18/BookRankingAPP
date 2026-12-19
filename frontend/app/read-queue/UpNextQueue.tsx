"use client";

import { useTouchReorder } from "@/lib/use-touch-reorder";
import { useDragAutoScroll } from "@/lib/use-drag-autoscroll";
import EmptyState from "@/components/EmptyState";
import React, { useState, useMemo } from "react";
import type { BookKind, Recommendation, NonfictionRecommendation } from "@/lib/types";
import { saveQueue, saveNonfictionQueue, addSeriesToQueue } from "@/lib/api";
import { pagesLabel, seriesLabel } from "@/lib/format";
import { ProgressBar } from "@/components/ProgressBar";
import Glyph from "@/components/Glyph";
import { CoverTintWash } from "@/lib/cover-tint";
import ReadingNowButton from "@/components/ReadingNowButton";
import BookCover, { CoverScore } from "@/components/BookCover";
import { tierCircleStyle } from "@/lib/tier-tint";
import { formatWords, formatInterval, useLazyBlurb, BlurbBlock, ComponentScores, NonfictionComponentScores } from "./queue-parts";

/**
 * UP NEXT — the ordered reading queue on /queue, for either library: drag to
 * reorder, type or paste titles, or (fiction) add a whole series. Mounted by the
 * kind's To-Read client when `view="queue"`; writes go through that kind's queue
 * API. Not on the read-only build.
 */

type QueueRecAny = Recommendation | NonfictionRecommendation;

function QueueExpandedPanel({ rec }: { rec: Recommendation }) {
  const { blurb, loading } = useLazyBlurb(rec.title, rec.blurb);
  return (
    <div
      className="px-5 py-4 space-y-4"
      style={{ background: "var(--color-surface-2)", borderTop: "1px solid var(--color-rule)" }}
    >
      <div className="flex flex-wrap gap-4 text-sm" style={{ color: "var(--color-muted)" }}>
        <span>
          Predicted score: <strong style={{ color: "var(--color-ink)" }}>{rec.wa.toFixed(2)}</strong>
          {rec.wa_low != null && rec.wa_high != null && (
            <span style={{ color: "var(--color-faint)" }}>
              {" "}· 80% prediction range {rec.wa_low.toFixed(2)}–{rec.wa_high.toFixed(2)}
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
          Expected ranking: <strong style={{ color: "var(--color-ink)" }}>#{rec.predicted_rank}</strong>
        </span>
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

function NonfictionQueueExpandedPanel({ rec }: { rec: NonfictionRecommendation }) {
  return (
    <div className="px-5 py-4 space-y-4" style={{ background: "var(--color-surface-2)", borderTop: "1px solid var(--color-rule)" }}>
      <div className="flex flex-wrap gap-4 text-sm" style={{ color: "var(--color-muted)" }}>
        {rec.wa != null && (
          <span>Predicted score: <strong style={{ color: "var(--color-ink)" }}>{rec.wa.toFixed(2)}</strong></span>
        )}
        {formatInterval(rec) && (
          <span>Range: <strong style={{ color: "var(--color-ink)" }}>{formatInterval(rec)}</strong></span>
        )}
        {rec.predicted_rank != null && (
          <span>Expected ranking: <strong style={{ color: "var(--color-ink)" }}>#{rec.predicted_rank}</strong></span>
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
      {/* Nonfiction ships blurbs inline with the list, so no fetch is needed. */}
      {rec.blurb ? (
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest mb-1" style={{ color: "var(--color-muted)" }}>Blurb</p>
          <p className="text-sm leading-relaxed" style={{ color: "var(--color-ink)" }}>{rec.blurb}</p>
        </div>
      ) : (
        <p className="text-xs" style={{ color: "var(--color-faint)" }}>No blurb yet.</p>
      )}
      <NonfictionComponentScores components={rec.components} />
    </div>
  );
}

function QueueCard({
  kind,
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
  onStarted,
  onToggleExpand,
  index,
  grip,
}: {
  kind: BookKind;
  title: string;
  rec: QueueRecAny | undefined;
  rank: number;
  isDragging: boolean;
  isOver: boolean;
  isExpanded: boolean;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: () => void;
  onDragEnd: () => void;
  onRemove: () => void;
  /** Start reading succeeded — the server took the book out of the queue. */
  onStarted: () => void;
  onToggleExpand: () => void;
  /** Row position, for the touch drag's hit-testing. */
  index: number;
  /** Touch-drag handlers for the grip (useTouchReorder). */
  grip: { onPointerDown: (e: React.PointerEvent) => void };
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
      data-reorder-idx={index}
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
        <span
          className="-m-2 p-2 flex-shrink-0 inline-flex"
          style={{ color: "var(--color-faint)", cursor: "grab", touchAction: "none" }}
          aria-label="Drag to reorder"
          onClick={(e) => e.stopPropagation()}
          {...grip}
        >
          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
            <path d="M7 4a1 1 0 100-2 1 1 0 000 2zM7 8a1 1 0 100-2 1 1 0 000 2zM7 12a1 1 0 100-2 1 1 0 000 2zM7 16a1 1 0 100-2 1 1 0 000 2zM13 4a1 1 0 100-2 1 1 0 000 2zM13 8a1 1 0 100-2 1 1 0 000 2zM13 12a1 1 0 100-2 1 1 0 000 2zM13 16a1 1 0 100-2 1 1 0 000 2z" />
          </svg>
        </span>

        <span className={`rank-num${next ? " is-podium" : ""}`}>{rank}</span>
        {rec && rec.wa != null ? (
          <CoverScore
            title={title}
            author={rec.author}
            series={rec.series}
            volume={rec.series_number}
            score={rec.wa.toFixed(2)}
            badgeStyle={tierCircleStyle(rec)}
            className={next ? "w-14 sm:w-16" : "w-10 sm:w-11"}
          />
        ) : (
          <BookCover title={title} author={rec?.author ?? ""} series={rec?.series} volume={rec?.series_number} className={next ? "w-14 sm:w-16" : "w-10 sm:w-11"} />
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
          {rec?.pages ? (
            <p className="text-[11px] mt-0.5 tabular-nums" style={{ color: "var(--color-faint)" }}>{pagesLabel(rec.pages)}</p>
          ) : null}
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

      {/* Start reading — always on the next book, on any other once opened.
          Only for a book on the To-Read list (the server needs its rec). */}
      {rec && (next || isExpanded) && (
        <div className="px-4 pb-3 flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
          <ReadingNowButton kind={kind} title={title} onStarted={onStarted} />
        </div>
      )}

      {/* Expanded prediction panel */}
      {isExpanded && (
        rec ? (
          kind === "fiction"
            ? <QueueExpandedPanel rec={rec as Recommendation} />
            : <NonfictionQueueExpandedPanel rec={rec as NonfictionRecommendation} />
        ) : kind === "nonfiction" ? (
          <div className="px-5 py-4" style={{ background: "var(--color-surface-2)", borderTop: "1px solid var(--color-rule)" }}>
            <p className="text-sm" style={{ color: "var(--color-muted)" }}>No prediction yet for this title.</p>
          </div>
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

export default function UpNextQueue({
  kind,
  initialQueue,
  recommendations,
}: {
  initialQueue: string[];
} & (
  | { kind: "fiction"; recommendations: Recommendation[] }
  | { kind: "nonfiction"; recommendations: NonfictionRecommendation[] }
)) {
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
  // Holding a dragged book near the top or bottom keeps the page scrolling.
  useDragAutoScroll(dragIdx !== null);
  // Phones: drag by the grip with touch (native drag-and-drop is desktop-only).
  const gripFor = useTouchReorder({
    onStart: (i) => setDragIdx(i),
    onOver: (i) => setDragOverIdx(i),
    onDrop: (i) => handleDrop(i),
    onCancel: () => handleDragEnd(),
  });
  const [expandedQueueTitle, setExpandedQueueTitle] = useState<string | null>(null);
  const [seriesInput, setSeriesInput] = useState("");
  const [seriesLoading, setSeriesLoading] = useState(false);
  const [seriesStatus, setSeriesStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  const recByTitle = useMemo(() => {
    const m = new Map<string, QueueRecAny>();
    for (const r of recommendations) m.set(r.title, r);
    return m;
  }, [recommendations]);

  const isDirty = JSON.stringify(items) !== JSON.stringify(savedTitles);

  async function handleSave(overrideTitles?: string[]) {
    setSaving(true);
    setStatus(null);
    try {
      const titles = overrideTitles ?? items;
      const res = await (kind === "fiction" ? saveQueue : saveNonfictionQueue)(titles);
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
            style={{ background: "var(--color-action)", color: "var(--color-on-accent)" }}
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
          <EmptyState
            compact
            title="Your queue is empty"
            body={kind === "fiction"
              ? "Add a book or a whole series below to line up what you'll read next."
              : "Add a book below to line up what you'll read next."}
          />
        )}
        {items.map((title, i) => (
          <QueueCard
            kind={kind}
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
            onStarted={() => {
              // The server already took it out of the saved queue.
              setItems((prev) => prev.filter((t) => t !== title));
              setSavedTitles((prev) => prev.filter((t) => t !== title));
              setText((prev) => prev.split("\n").filter((t) => t.trim() !== title).join("\n"));
            }}
            onToggleExpand={() => setExpandedQueueTitle((t) => t === title ? null : title)}
            index={i}
            grip={gripFor(i)}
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
          style={{ background: "var(--color-action)", color: "var(--color-on-accent)" }}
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

      {/* Add series (fiction only: series resolution researches missing books) */}
      {kind === "fiction" && <div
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
      </div>}
    </div>
  );
}
