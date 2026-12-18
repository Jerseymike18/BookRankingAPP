"use client";

import { pagesLabel } from "@/lib/format";
import { useState } from "react";
import { CoverTintWash } from "@/lib/cover-tint";
import { CoverScore } from "@/components/BookCover";
import { QueueBookSheet, type QueueRec } from "@/components/QueueMobileList";
import SortPicker from "@/components/SortPicker";
import { useRowLimit, ShowMoreBar } from "@/components/ShowMore";
import type { BookKind } from "@/lib/types";
import { seriesSortValue, type SeriesGroup, type SeriesSortField } from "@/lib/series-queue";

/**
 * SERIES LIST — the To-Read list grouped by series. One card per series:
 * the first unread book's cover under the series' average predicted WA, the
 * author, genre, how many books and words are left. Tapping a card opens it
 * to its books in reading order; tapping a book opens its detail sheet.
 *
 * Presentation only: grouping, filtering and sorting stay in the caller.
 */

const SORT_LABEL: Record<SeriesSortField, string> = {
  mood: "Mood",
  avg: "Avg pred WA",
  best: "Best pred WA",
  books: "Books",
  words: "Words",
};

function fmtWords(w: number | null): string | null {
  if (w == null) return null;
  return w >= 1_000_000 ? `${(w / 1_000_000).toFixed(1)}M words` : `${Math.round(w / 1000)}k words`;
}

export function SeriesQueueList<R extends QueueRec, I extends { rec: R }>({
  groups,
  hasMoods,
  sortField,
  sortDir,
  onSetSort,
  kind = "fiction",
  interval,
  renderPanel,
}: {
  groups: SeriesGroup<I>[];
  hasMoods: boolean;
  sortField: SeriesSortField;
  sortDir: "asc" | "desc";
  onSetSort: (next: { key: SeriesSortField; dir: "asc" | "desc" }) => void;
  kind?: BookKind;
  interval?: (item: I) => string | null;
  renderPanel: (item: I, close: () => void) => React.ReactNode;
}) {
  const [openSeries, setOpenSeries] = useState<string | null>(null);
  const [openBook, setOpenBook] = useState<I | null>(null);
  const { visible, ...limit } = useRowLimit(groups);
  const fields: SeriesSortField[] = [...(hasMoods ? (["mood"] as const) : []), "avg", "best", "books", "words"];
  const showSortVal = sortField !== "avg";

  return (
    <div>
      <SortPicker
        overall={fields.map((f) => ({ key: f, label: SORT_LABEL[f] }))}
        categories={[]}
        value={{ key: sortField, dir: sortDir }}
        onChange={(next) => onSetSort(next as { key: SeriesSortField; dir: "asc" | "desc" })}
      />

      {openBook && (
        <QueueBookSheet kind={kind} item={openBook} interval={interval} onClose={() => setOpenBook(null)}>
          {renderPanel(openBook, () => setOpenBook(null))}
        </QueueBookSheet>
      )}

      <ul key={`${sortField}:${sortDir}`} className="flex flex-col gap-1.5">
        {visible.map((g, i) => {
          const first = g.items[0].rec;
          const open = openSeries === g.name;
          const v = showSortVal ? seriesSortValue(g, sortField) : null;
          const facts = [g.genre, `${g.count} book${g.count === 1 ? "" : "s"}`, fmtWords(g.words), pagesLabel(g.pages)].filter(Boolean).join(" · ");
          return (
            <li
              key={g.name}
              className="rounded-xl overflow-hidden row-enter relative"
              style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)", "--i": Math.min(i, 12) } as React.CSSProperties}
            >
              <CoverTintWash title={first.title} author={first.author} />
              <button
                type="button"
                onClick={() => setOpenSeries(open ? null : g.name)}
                aria-expanded={open}
                className="app-row w-full flex items-center gap-2 sm:gap-3 px-3 py-2.5 text-left"
              >
                <span className="rank-num">{i + 1}</span>
                <CoverScore
                  title={first.title}
                  author={first.author}
                  series={g.name}
                  score={g.avgWa != null ? g.avgWa.toFixed(2) : "—"}
                />
                <span className="min-w-0 flex-1">
                  <span className="font-display font-semibold text-sm leading-snug line-clamp-2 break-words" style={{ color: "var(--color-ink)" }}>
                    {g.name}
                  </span>
                  <span className="block text-xs mt-0.5 truncate" style={{ color: "var(--color-muted)" }}>
                    {g.author}
                  </span>
                  <span className="block text-[11px] mt-0.5 truncate" style={{ color: "var(--color-faint)" }}>
                    {facts}
                  </span>
                </span>
                {showSortVal && (
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-semibold tabular-nums" style={{ color: v == null ? "var(--color-faint)" : "var(--color-sage)" }}>
                      {v == null ? "—" : sortField === "words" ? fmtWords(v)?.replace(" words", "") : sortField === "books" ? v : v.toFixed(2)}
                    </span>
                    <span className="block text-[11px]" style={{ color: "var(--color-faint)" }}>{SORT_LABEL[sortField]}</span>
                  </span>
                )}
                <svg
                  width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0"
                  style={{ color: "var(--color-faint)", transform: open ? "rotate(90deg)" : undefined, transition: "transform 150ms" }}
                >
                  <path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              {open && (
                <ul className="relative px-3 pb-2.5 flex flex-col gap-1">
                  {g.items.map((it) => (
                    <li key={it.rec.title}>
                      <button
                        type="button"
                        onClick={() => setOpenBook(it)}
                        aria-haspopup="dialog"
                        className="app-row w-full flex items-center gap-3 rounded-lg px-2 py-1.5 text-left"
                        style={{ background: "var(--color-surface-2)" }}
                      >
                        <span className="w-8 shrink-0 text-xs tabular-nums" style={{ color: "var(--color-faint)" }}>
                          {it.rec.series_number != null ? `#${it.rec.series_number}` : "—"}
                        </span>
                        <span className="min-w-0 flex-1 text-sm truncate" style={{ color: "var(--color-ink)" }}>{it.rec.title}</span>
                        <span className="shrink-0 text-sm font-semibold tabular-nums" style={{ color: "var(--color-sage)" }}>
                          {it.rec.wa != null ? it.rec.wa.toFixed(2) : "—"}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      <ShowMoreBar {...limit} />
    </div>
  );
}
