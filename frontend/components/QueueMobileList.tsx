"use client";

import { CoverScore, TierTag } from "@/components/BookCover";
import { seriesLabel } from "@/lib/format";
import { useRowLimit, ShowMoreBar } from "@/components/ShowMore";
import Glyph from "./Glyph";
import { tierBadgeFill, tierCircleStyle, tierSpineClass } from "@/lib/tier-tint";

/**
 * QUEUE LIST — the Read Queue results at every screen size (fiction and
 * nonfiction share it; the owner preferred the list to the wide table). One tappable row per book: rank, predicted-WA badge,
 * title + author, and the active sort value when it isn't WA. Tapping a row
 * opens the same expanded panel the desktop table uses (`renderPanel`).
 *
 * Presentation only: sorting state and the sort itself stay in the caller.
 */

type QueueRec = {
  title: string;
  author: string;
  series?: string | null;
  series_number?: number | string | null;
  genre: string;
  wa: number | null;
  /** Server-banded tier the predicted score would take today (colours the circle). */
  tier?: string;
  tier_index?: number;
  tier_count?: number;
};

export function QueueMobileList<F extends string, R extends QueueRec, I extends { rec: R }>({
  items,
  sortOptions,
  sortField,
  sortDir,
  onSort,
  sortValue,
  expandedTitle,
  onToggle,
  renderPanel,
  interval,
}: {
  items: I[];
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
}) {
  const sortLabel = sortOptions.find((o) => o.id === sortField)?.label ?? "";
  // Open short; the reader expands into the whole to-read list on request.
  const { visible, ...limit } = useRowLimit(items);
  const showSortVal = sortField !== ("wa" as F);
  // The podium size is for the real top three: best-first by predicted WA.
  const podium = !showSortVal && sortDir === "desc";
  return (
    <div>
      <div className="flex items-center gap-2 text-sm mb-3">
        <span style={{ color: "var(--color-muted)" }}>Sort by</span>
        <select
          value={sortField}
          onChange={(e) => onSort(e.target.value as F)}
          className="px-3 py-1.5 rounded-lg text-sm font-medium"
          style={{ background: "var(--color-surface-2)", border: "1px solid transparent", color: "var(--color-ink)" }}
        >
          {sortOptions.map((o) => (
            <option key={o.id} value={o.id}>{o.label}</option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => onSort(sortField)}
          aria-label={sortDir === "desc" ? "Sorted high to low — tap to flip" : "Sorted low to high — tap to flip"}
          className="inline-flex items-center justify-center w-9 self-stretch rounded-lg"
          style={{ background: "var(--color-surface-2)", color: "var(--color-sage)" }}
        >
          <Glyph name={sortDir === "desc" ? "arrow-down" : "arrow-up"} size={16} strokeWidth={2.25} />
        </button>
      </div>

      {/* Each book is its own card, 6px apart — separated, not boxed in. */}
      <ul className="flex flex-col gap-1.5">
        {visible.map((item, i) => {
          const { rec } = item;
          const open = expandedTitle === rec.title;
          const v = showSortVal ? sortValue(item, sortField) : null;
          const tierCls = rec.tier ? tierSpineClass(rec.tier) : undefined;
          return (
            <li
              key={rec.title}
              className="rounded-xl overflow-hidden"
              style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
            >
              <button
                type="button"
                onClick={() => onToggle(rec.title)}
                aria-expanded={open}
                className="app-row w-full flex items-center gap-2 sm:gap-3 px-3 py-2.5 text-left"
              >
                <span className={`rank-num${podium && i < 3 ? " is-podium" : ""}`}>{i + 1}</span>
                <CoverScore
                  title={rec.title}
                  author={rec.author}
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
                    {rec.author}
                    {rec.series ? (
                      ` · ${seriesLabel(rec.series, rec.series_number as never)}`
                    ) : (
                      // Wider screens show the genre chip at the row's end; don't say it twice.
                      <span className="sm:hidden">{` · ${rec.genre}`}</span>
                    )}
                  </span>
                  {interval?.(item) && (
                    <span className="block text-[11px] mt-0.5 tabular-nums" style={{ color: "var(--color-faint)" }}>
                      80% range {interval(item)}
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
                  style={{ color: "var(--color-faint)", transform: open ? "rotate(90deg)" : "none", transition: "transform 150ms" }}
                >
                  <path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              {open && <div style={{ borderTop: "1px solid var(--color-rule)" }}>{renderPanel(item)}</div>}
            </li>
          );
        })}
      </ul>
      <ShowMoreBar {...limit} />
    </div>
  );
}
