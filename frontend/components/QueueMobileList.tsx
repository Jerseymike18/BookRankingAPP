"use client";

import QueueAction, { QueuePositions } from "./QueueAction";
import Link from "next/link";
import { rankHref } from "@/lib/rank-href";
import { createContext, useContext, useMemo } from "react";
import type { ComparisonBook } from "@/lib/prediction-comparison";
import { CoverTintWash } from "@/lib/cover-tint";
import { CoverScore, TierTag } from "@/components/BookCover";
import BookDetailSheet from "@/components/BookDetailSheet";
import type { BookKind } from "@/lib/types";
import { pagesLabel, seriesLabel } from "@/lib/format";
import { useRowLimit, ShowMoreBar } from "@/components/ShowMore";
import SortPicker, { type SortCategory } from "@/components/SortPicker";
import { tierBadgeFill, tierCircleStyle, tierSpineClass } from "@/lib/tier-tint";

/**
 * QUEUE LIST — the Read Queue results at every screen size (fiction and
 * nonfiction share it; the owner preferred the list to the wide table). One tappable row per book: rank, predicted-WA badge,
 * title + author, and the active sort value when it isn't WA. Tapping a row
 * opens the same expanded panel the desktop table uses (`renderPanel`).
 *
 * Presentation only: sorting state and the sort itself stay in the caller.
 */

export type QueueRec = {
  title: string;
  words?: number | null;
  pages?: number | null;
  author: string;
  series?: string | null;
  series_number?: number | string | null;
  genre: string;
  wa: number | null;
  predicted_rank?: number | null;
  interval_label?: string;
  interval_stale?: boolean;
  wa_low?: number;
  wa_high?: number;
  /** Server-banded tier the predicted score would take today (colours the circle). */
  tier?: string;
  tier_index?: number;
  tier_count?: number;
};

export function QueueMobileList<F extends string, R extends QueueRec, I extends { rec: R }>({
  items,
  positions,
  sortOptions,
  sortField,
  sortDir,
  onSort,
  sortValue,
  expandedTitle,
  onToggle,
  renderPanel,
  interval,
  sortCategories = [],
  onSetSort,
  kind = "fiction",
}: {
  /** Which library (the detail sheet's mid-book check-ins). */
  kind?: BookKind;
  items: I[];
  positions?: ReadonlyMap<string, number>;
  sortOptions: { id: F; label: string }[];
  sortField: F;
  sortDir: "asc" | "desc";
  onSort: (f: F) => void;
  /** The number the active sort orders by, shown at the row's end (null → "—"). */
  sortValue: (item: I, f: F) => number | null;
  expandedTitle: string | null;
  onToggle: (title: string) => void;
  renderPanel: (item: I) => React.ReactNode;
  /** The served conformal 80% range for a row, e.g. "7.9–9.6" (null → omitted). */
  interval?: (item: I) => string | null;
  /** Categories (each with its components) offered in the sort picker, after
   *  the overall `sortOptions`. */
  sortCategories?: SortCategory[];
  /** Set field + direction at once (the picker); without it the arrow toggles via onSort. */
  onSetSort?: (next: { key: F; dir: "asc" | "desc" }) => void;
}) {
  const sortLabel =
    sortOptions.find((o) => o.id === sortField)?.label ??
    sortCategories.flatMap((c) => [c, ...c.components]).find((o) => o.key === sortField)?.label ??
    "";
  // Open short; the reader expands into the whole to-read list on request.
  const { visible, ...limit } = useRowLimit(items);
  const showSortVal = sortField !== ("wa" as F);
  // The podium size is for the real top three: best-first by predicted WA.
  const podium = !showSortVal && sortDir === "desc";
  const openItem = expandedTitle == null ? undefined : items.find((it) => it.rec.title === expandedTitle);
  return (
    <div>
      <SortPicker
        overall={sortOptions.map((o) => ({ key: o.id, label: o.label }))}
        categories={sortCategories}
        value={{ key: sortField, dir: sortDir }}
        onChange={(next) => {
          if (onSetSort) onSetSort(next as { key: F; dir: "asc" | "desc" });
          else onSort(next.key as F);
        }}
      />

      {openItem && (
        <QueueBookSheet kind={kind} item={openItem} interval={interval} onClose={() => onToggle(openItem.rec.title)}>
          {renderPanel(openItem)}
        </QueueBookSheet>
      )}

      {/* Each book is its own card, 6px apart — separated, not boxed in.
          Keyed on the sort so a re-sort replays the staggered entrance. */}
      <ul key={`${sortField}:${sortDir}`} className="flex flex-col gap-1.5">
        {visible.map((item, i) => {
          const { rec } = item;
          const v = showSortVal ? sortValue(item, sortField) : null;
          const tierCls = rec.tier ? tierSpineClass(rec.tier) : undefined;
          return (
            <li
              key={rec.title}
              className="rounded-xl overflow-hidden row-enter relative"
              style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)", "--i": Math.min(i, 12) } as React.CSSProperties}
            >
              <CoverTintWash title={rec.title} author={rec.author} />
              <button
                type="button"
                onClick={() => onToggle(rec.title)}
                aria-haspopup="dialog"
                data-predicted="true"
                className="app-row w-full flex items-center gap-2 sm:gap-3 px-3 py-2.5 text-left"
              >
                <span className={`rank-num${podium && i < 3 ? " is-podium" : ""}`}>{i + 1}</span>
                <CoverScore
                  title={rec.title}
                  author={rec.author}
                  series={rec.series}
                  volume={rec.series_number}
                  score={rec.wa != null ? rec.wa.toFixed(2) : "—"}
                  badgeStyle={tierCircleStyle(rec)}
                />
                <span className="min-w-0 flex-1">
                  <span className="font-display font-semibold text-sm leading-snug line-clamp-2 break-words" style={{ color: "var(--color-ink)" }}>
                    {rec.title}
                  </span>
                  <span className="block text-xs mt-0.5 truncate" style={{ color: "var(--color-muted)" }}>
                    {tierCls && rec.tier && (
                      <>
                        <TierTag tier={rec.tier} fill={tierBadgeFill(tierCls, rec.tier_index ?? 0, rec.tier_count ?? 1)} />{" "}
                      </>
                    )}
                    {positions?.has(rec.title.trim().toLowerCase()) && <strong>Up Next #{positions.get(rec.title.trim().toLowerCase())} · </strong>}
                    {rec.author}
                    {rec.series ? (
                      ` · ${seriesLabel(rec.series, rec.series_number)}`
                    ) : (
                      // Wider screens show the genre chip at the row's end; don't say it twice.
                      <span className="sm:hidden">{` · ${rec.genre}`}</span>
                    )}
                  </span>
                  {rec.wa != null && <span className="sr-only">Predicted WA</span>}
                  {(rec.pages || interval?.(item)) && (
                    <span className="block text-[11px] mt-0.5 tabular-nums" style={{ color: "var(--color-faint)" }}>
                      {[pagesLabel(rec.pages), interval?.(item) ? `80% range ${interval(item)}` : null]
                        .filter(Boolean).join(" · ")}
                    </span>
                  )}
                </span>
                {/* The wrapper does the hiding: .genre-chip is unlayered CSS and its own
                    display would beat a `hidden` utility on the same element. */}
                <span className="hidden sm:inline-flex shrink-0"><span className="genre-chip">{rec.genre}</span></span>
                {showSortVal && (
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-semibold tabular-nums" style={{ color: v == null || v === 0 ? "var(--color-faint)" : "var(--color-sage)" }}>
                      {v == null || v === 0 ? "—" : v.toFixed(2)}
                    </span>
                    <span className="block text-[11px]" style={{ color: "var(--color-faint)" }}>{sortLabel}</span>
                  </span>
                )}
                <svg
                  width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0 hidden sm:block"
                  style={{ color: "var(--color-faint)" }}
                >
                  <path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </li>
          );
        })}
      </ul>
      <ShowMoreBar {...limit} />
    </div>
  );
}

export const ComparisonShelf = createContext<() => ComparisonBook[]>(() => []);

/** A to-read book's detail sheet — shared by the book list and the series list. */
export function QueueBookSheet<R extends QueueRec, I extends { rec: R }>({
  kind,
  item,
  interval,
  onClose,
  children,
}: {
  kind: BookKind;
  item: I;
  interval?: (item: I) => string | null;
  onClose: () => void;
  children?: React.ReactNode;
}) {
  const r = item.rec;
  const positions = useContext(QueuePositions);
  const shelf = useContext(ComparisonShelf);
  const library = useMemo(() => shelf(), [shelf]);
  const book = library.find(b => b.title === r.title);
  const cls = r.tier ? tierSpineClass(r.tier) : undefined;
  const range = interval?.(item) ?? (r.wa_low != null && r.wa_high != null
    ? `${r.wa_low.toFixed(2)}–${r.wa_high.toFixed(2)}` : null);
  return (
    <BookDetailSheet
      compare={book ? { book, library } : undefined}
      kind={kind}
      title={r.title}
      author={r.author}
      series={r.series}
      volume={r.series_number}
      score={r.wa != null ? r.wa.toFixed(2) : "—"}
      predicted
      scoreLabel="Predicted WA"
      range={range ? { text: range, basis: r.interval_label, stale: r.interval_stale, directional: kind === "nonfiction" } : undefined}
      badgeStyle={tierCircleStyle(r)}
      kicker={r.predicted_rank ? `To read · predicted #${r.predicted_rank}` : "To read"}
      tier={cls ? r.tier : undefined}
      tierFill={cls ? tierBadgeFill(cls, r.tier_index ?? 0, r.tier_count ?? 1) : undefined}
      facts={[
        r.genre,
        r.words ? `${Math.round(r.words / 1000)}k words` : null,
        pagesLabel(r.pages),
      ]}
      onClose={onClose}
      actions={positions && (
        <>
          <QueueAction key={r.title} title={r.title} kind={kind} />
          <Link className="btn-quiet rounded-lg text-xs font-semibold px-2 py-3" href={rankHref(r, kind)}>Rank it</Link>
        </>
      )}
    >
      {children}
    </BookDetailSheet>
  );
}
