"use client";
import type { ComparisonBook } from "@/lib/prediction-comparison";
import ForecastHistory from "./ForecastHistory";

import { onApiWrite } from "@/lib/api/http";
import ReadingDatesEditor from "@/components/ReadingDatesEditor";
import ShareLinkButton from "@/components/ShareLinkButton";
import { sharePath } from "@/lib/api";
import { readingTimeLabel } from "@/lib/reading-pace";
import { genreChipLabel, genreRankIndex } from "@/lib/rank-breakdowns";
import { showScoreCategory, useWorldbuildingGenres } from "@/lib/worldbuilding";
import { useCoverTint } from "@/lib/cover-tint";
import { useEffect, useMemo, useRef, useState } from "react";
import BottomSheet from "@/components/BottomSheet";
import BookCover, { CoverScore, TierTag } from "@/components/BookCover";
import ScoreTile, { SCORE_GRID_STYLE } from "@/components/ScoreTile";
import CompareView from "@/components/CompareView";
import ReadHistory from "@/components/ReadHistory";
import NotesEditor from "@/components/NotesEditor";
import { SkeletonScoreGrid } from "@/components/Skeleton";
import { fetchBooks, fetchCheckpoints } from "@/lib/api";
import { sortCheckpoints } from "@/lib/checkpoints";
import { componentLabel, pagesLabel, seriesLabel } from "@/lib/format";
import { useReadOnly } from "@/lib/readonly-context";
import type { Book, BookKind, CategoryComponents, ReadingCheckpoint } from "@/lib/types";

/**
 * BOOK DETAIL SHEET — one place for everything about a book, opened by tapping
 * it in a list. A large cover leads, with the title, author, tier and the
 * book's facts; under it sits the page's own detail panel (`children`: the
 * Rankings editor or the To-Read prediction panel, unchanged), then any
 * mid-book check-ins the reader logged.
 *
 * Presentation only. Every number arrives from the caller exactly as the list
 * row showed it (server WA, rank and tier); the check-ins are read-only here
 * and are never compared with anything.
 */
export default function BookDetailSheet({
  kind,
  title,
  author,
  series,
  volume,
  score,
  scoreLabel,
  predicted = false,
  badgeStyle,
  kicker,
  tier,
  tierFill,
  facts,
  actions,
  range,
  onClose,
  children,
  related,
  onOpenRelated,
  compare,
}: {
  kind: BookKind;
  title: string;
  author: string;
  series?: string | null;
  volume?: number | string | null;
  /** The score as the row printed it ("8.42"). */
  score: string;
  /** What the score is: "WA", "Predicted WA", "Total avg". */
  scoreLabel: string;
  predicted?: boolean;
  badgeStyle?: React.CSSProperties;
  /** Small line above the title, e.g. "#3 of 128" or "#12 to read". */
  kicker?: string;
  tier?: string;
  tierFill?: string;
  actions?: React.ReactNode;
  range?: { text: string; basis?: string; stale?: boolean; directional?: boolean };
  /** Series comes from the jacket metadata, shared by every entry point. */
  facts: (string | null | undefined)[];
  onClose: () => void;
  children?: React.ReactNode;
  /** The reader's library (same track) — for the series and author shelves. */
  related?: RelatedBook[];
  /** Open another book from a shelf in this same sheet. */
  onOpenRelated?: (b: RelatedBook) => void;
  /** This book's full record and its shelf: shows a Compare button that swaps
   *  the sheet's body for a head-to-head with another book on that shelf. */
  compare?: { book: ComparisonBook; library: ComparisonBook[] };
}) {
  const chips = [...new Set([seriesLabel(series, volume), ...facts].filter(Boolean))];
  const canCompare = compare && compare.library.length > 1;
  const tint = useCoverTint(title, author);
  const readOnly = useReadOnly();
  // Which book the head-to-head is open for — a shelf swap to another book
  // drops back to that book's own page.
  const finished = compare && !compare.book.prediction;
  const [comparingFor, setComparingFor] = useState<string | null>(null);
  const comparing = compare != null && comparingFor === title;
  // Switching to a book from a shelf keeps the sheet open; bring its top back.
  const heroRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    heroRef.current?.closest(".overflow-y-auto")?.scrollTo({ top: 0 });
  }, [title]);
  return (
    <BottomSheet label={title} onClose={onClose}>
      {comparing ? (
        <CompareView book={compare.book} kind={kind} library={compare.library} onBack={() => setComparingFor(null)} />
      ) : (
      <>
      <div
        ref={heroRef}
        data-predicted={predicted || undefined}
        className="detail-hero detail-hero-tinted"
        style={{
          background: tint
            ? `linear-gradient(180deg, color-mix(in srgb, ${tint} var(--tint-row), var(--color-ground)), var(--color-ground))`
            : undefined,
        }}
      >
        <BookCover title={title} author={author} series={series} volume={volume} className="detail-hero-cover" />
        <div className="min-w-0 flex-1 detail-hero-text">
          {kicker && <p className="detail-kicker">{kicker}</p>}
          <h2 className="font-display font-bold text-xl sm:text-2xl leading-tight" style={{ color: "var(--color-ink)" }}>
            {title}
          </h2>
          <p className="text-sm mt-1" style={{ color: "var(--color-muted)" }}>{author}</p>
          <div className="flex items-center gap-2 mt-3">
            <span className="wa-badge detail-score" style={badgeStyle}>{score}</span>
            <span className="text-xs leading-tight" style={{ color: "var(--color-muted)" }}>
              {scoreLabel}
              {tier && tierFill && (
                <>
                  <br />
                  <TierTag tier={tier} fill={tierFill} /> tier
                </>
              )}
            </span>
          </div>
        </div>
        {range && (
          <p className="detail-range">
            <strong>{range.directional ? "Directional range" : "80% range"} {range.text}</strong>
            {range.basis && <span> · {range.basis}</span>}
            {range.stale && <span> · Stale calibration</span>}
          </p>
        )}
        {chips.length > 0 && (
          <div className="detail-facts">
            {chips.map((f) => <span key={f} className="genre-chip">{f}</span>)}
          </div>
        )}
      </div>
      {(actions || canCompare || (finished && !readOnly)) && (
        <div className="detail-actions" role="group" aria-label="Book actions">
          {actions}
          {canCompare && (
            <button type="button" onClick={() => setComparingFor(title)}
              className="btn-quiet text-xs font-semibold px-2 rounded-lg">
              Compare with another book
            </button>
          )}
          {finished && <ShareLinkButton path={(h) => sharePath.book(h, kind, title)} title={title} label="Share this book" />}
        </div>
      )}

      {finished && !readOnly && (
        <section className="detail-section">
          <h3>History</h3>
          <ReadingDatesEditor key={`dates:${kind}:${title}`} kind={kind} book={compare.book} />
          {kind === "fiction" && <ForecastHistory key={title} book={compare.book} />}
          <ReadHistory key={`history:${kind}:${title}`} kind={kind} book={compare.book} />
        </section>
      )}

      {children && (
        <section className="detail-section">
          <h3>{predicted ? "Overview" : "Scores"}</h3>
          <div className="detail-body">{children}</div>
        </section>
      )}

      {finished && !readOnly && <NotesEditor key={`notes:${kind}:${title}`} kind={kind} title={title} />}

      {related && <RelatedShelves title={title} author={author} related={related} onOpen={onOpenRelated} />}

      {/* Keyed by book so a switch never shows the previous book's check-ins. */}
      <CheckIns key={`${kind}:${title}`} kind={kind} title={title} />
      </>
      )}
    </BottomSheet>
  );
}

/* ── Series & author shelves ───────────────────────────────────────────── */

export type RelatedBook = {
  title: string;
  author: string;
  wa: number | null;
  series?: string | null;
  series_number?: number | null;
};

const SHELF_MAX = 12;
const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/** The rest of this book's series (in series order, this one marked) and the
 *  author's other books (best WA first). Grouping and ordering only — each
 *  score shown is the library's own WA. */
function RelatedShelves({
  title,
  author,
  related,
  onOpen,
}: {
  title: string;
  author: string;
  related: RelatedBook[];
  onOpen?: (b: RelatedBook) => void;
}) {
  const self = related.find((b) => norm(b.title) === norm(title));
  const series = self?.series?.trim() || "";
  const inSeries = series
    ? related
        .filter((b) => norm(b.series) === norm(series))
        .sort((a, b) => (a.series_number ?? 1e9) - (b.series_number ?? 1e9))
    : [];
  const seriesTitles = new Set(inSeries.map((b) => norm(b.title)));
  const byAuthor = related
    .filter((b) => norm(b.author) === norm(author) && norm(b.title) !== norm(title) && !seriesTitles.has(norm(b.title)))
    .sort((a, b) => (b.wa ?? 0) - (a.wa ?? 0));
  return (
    <>
      {inSeries.length > 1 && (
        <Shelf label={series} books={inSeries} current={title} onOpen={onOpen} numbered />
      )}
      {byAuthor.length > 0 && (
        <Shelf label={`More by ${author}`} books={byAuthor} current={title} onOpen={onOpen} />
      )}
    </>
  );
}

function Shelf({
  label,
  books,
  current,
  onOpen,
  numbered = false,
}: {
  label: string;
  books: RelatedBook[];
  current: string;
  onOpen?: (b: RelatedBook) => void;
  numbered?: boolean;
}) {
  const shown = books.slice(0, SHELF_MAX);
  return (
    <section className="mt-5">
      <h3 className="text-xs font-semibold mb-2" style={{ color: "var(--color-muted)" }}>
        {label}
        {books.length > SHELF_MAX && <span style={{ color: "var(--color-faint)" }}> · {books.length}</span>}
      </h3>
      <div className="detail-shelf">
        {shown.map((b) => {
          const here = norm(b.title) === norm(current);
          const inner = (
            <>
              {b.wa != null ? (
                <CoverScore title={b.title} author={b.author} series={b.series} volume={b.series_number} score={b.wa.toFixed(2)} className="w-full" />
              ) : (
                <BookCover title={b.title} author={b.author} series={b.series} volume={b.series_number} className="w-full" />
              )}
              <span className="detail-shelf-title">
                {numbered && b.series_number != null ? `${b.series_number}. ` : ""}
                {b.title}
              </span>
            </>
          );
          return here || !onOpen ? (
            <div key={b.title} className={`detail-shelf-item${here ? " is-current" : ""}`} aria-current={here || undefined}>
              {inner}
            </div>
          ) : (
            <button
              key={b.title}
              type="button"
              className="detail-shelf-item book-tap text-left"
              aria-label={`${b.title}, details`}
              onClick={() => onOpen(b)}
            >
              {inner}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** The mid-book check-ins for this book, furthest in first. Hidden when there
 *  are none, and on read-only views: a public profile shows someone else's
 *  library, and the check-ins endpoint would return the VIEWER's own. */
function CheckIns({ kind, title }: { kind: BookKind; title: string }) {
  const ro = useReadOnly();
  const [cps, setCps] = useState<ReadingCheckpoint[]>([]);
  useEffect(() => {
    if (ro) return;
    let live = true;
    fetchCheckpoints(kind, title)
      .then((r) => live && setCps(sortCheckpoints(r)))
      .catch(() => { /* optional section — absent on failure */ });
    return () => { live = false; };
  }, [kind, title, ro]);
  if (ro || cps.length === 0) return null;
  return (
    <section className="mt-5">
      <h3 className="text-xs font-semibold mb-2" style={{ color: "var(--color-muted)" }}>Mid-book check-ins</h3>
      <ol className="rounded-xl overflow-hidden" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}>
        {cps.map((c, i) => (
          <li
            key={c.id}
            className="flex items-start gap-3 px-4 py-2.5"
            style={i ? { borderTop: "1px solid var(--color-rule)" } : undefined}
          >
            <span className="shrink-0 w-11 text-xs font-semibold tabular-nums pt-0.5" style={{ color: "var(--color-muted)" }}>
              {c.progress_pct}%
            </span>
            <span className="min-w-0 flex-1 text-sm" style={{ color: c.note ? "var(--color-ink)" : "var(--color-faint)" }}>
              {c.note || "No note"}
            </span>
            <span className="shrink-0 text-sm font-semibold tabular-nums" style={{ color: "var(--color-ink)" }}>
              {c.gut_score.toFixed(1)}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/* ── Library book sheet ─────────────────────────────────────────────────── */

/** What a view already knows about the tapped book. Anything missing (scores,
 *  rank, facts) is looked up in the reader's library — so pass `components`
 *  whenever the view has them (the Tier List does, and it is also rendered on
 *  public profiles, where the lookup would find the VIEWER's library). */
export type SheetBook = {
  kind: BookKind;
  title: string;
  author: string;
  wa?: number | null;
  rank?: number | null;
  genre?: string;
  series?: string | null;
  series_number?: number | null;
  words?: number | null;
  pages?: number | null;
  year_read?: number | null;
  reading_days?: number | null;
  components?: CategoryComponents;
  tier?: string;
  tierFill?: string;
};

// One library fetch per kind, shared by every sheet opened — dropped after any
// write (onApiWrite), so a sheet opened after an edit shows it.
const libraryCache = new Map<BookKind, Promise<Book[]>>();
if (typeof window !== "undefined") onApiWrite(() => libraryCache.clear());
export function libraryBooks(kind: BookKind): Promise<Book[]> {
  let p = libraryCache.get(kind);
  if (!p) {
    p = fetchBooks(kind).then((r) => r.books);
    p.catch(() => libraryCache.delete(kind));
    libraryCache.set(kind, p);
  }
  return p;
}

/**
 * A read book's detail sheet for views that show covers but not the full
 * record (Tier List, Timeline, Series): the hero plus the 14 (or 12) component
 * scores by category, view only. Scores and rank are the server's, copied —
 * from the caller when it has them, else from the library list.
 */
export function LibraryBookSheet({ book: initial, onClose }: { book: SheetBook; onClose: () => void }) {
  // The book shown — a shelf tap swaps it in place, without closing the sheet.
  const [book, setBook] = useState<SheetBook>(initial);
  const [found, setFound] = useState<Book | null | undefined>(initial.components ? null : undefined);
  // Genres with worldbuilding — a book in any other genre shows none.
  const wb = useWorldbuildingGenres();
  // The library for the shelves. Not on read-only views: a public profile shows
  // someone else's books, and this endpoint returns the VIEWER's.
  const ro = useReadOnly();
  const [library, setLibrary] = useState<Book[] | null>(null);
  useEffect(() => {
    if (ro) return;
    let live = true;
    libraryBooks(initial.kind).then((bs) => live && setLibrary(bs)).catch(() => {});
    return () => { live = false; };
  }, [ro, initial.kind]);
  const openRelated = (r: RelatedBook) => {
    setFound(undefined);
    setBook({ kind: book.kind, title: r.title, author: r.author, wa: r.wa, series: r.series, series_number: r.series_number });
  };
  useEffect(() => {
    if (book.components) return;
    let live = true;
    const key = book.title.trim().toLowerCase();
    libraryBooks(book.kind)
      .then((bs) => live && setFound(bs.find((b) => b.title.trim().toLowerCase() === key) ?? null))
      .catch(() => live && setFound(null));
    return () => { live = false; };
  }, [book.kind, book.title, book.components]);

  const b = { ...(found ?? {}), ...stripUndefined(book) } as SheetBook;
  const genreRank = useMemo(() => genreRankIndex(library ?? []), [library]);
  const components = book.components ?? found?.components;
  const wa = b.wa ?? null;
  return (
    <BookDetailSheet
      kind={b.kind}
      title={b.title}
      author={b.author || found?.author || ""}
      series={b.series}
      volume={b.series_number}
      score={wa != null ? wa.toFixed(2) : "—"}
      scoreLabel="Rated WA"
      badgeStyle={b.tierFill ? { background: b.tierFill, color: "var(--color-on-accent)", textShadow: "0 1px 2px rgba(0, 0, 0, 0.3)" } : undefined}
      kicker={b.rank != null ? `Ranked #${b.rank}` : undefined}
      tier={b.tier}
      tierFill={b.tierFill}
      facts={[
        b.genre ? genreChipLabel(b.genre, genreRank.get(b.title)) : null,
        b.words ? `${Math.round(b.words / 1000)}k words` : null,
        pagesLabel(b.pages ?? found?.pages),
        b.year_read ? `Read ${b.year_read}` : null,
        readingTimeLabel(b.reading_days),
      ]}
      onClose={onClose}
      related={library ?? undefined}
      onOpenRelated={openRelated}
      compare={(() => {
        const self = library?.find((x) => x.title === b.title);
        return library && self ? { book: self, library } : undefined;
      })()}
    >
      <div className="px-4 py-4" style={{ background: "var(--color-surface)" }}>
        {components ? (
          <div className="flex flex-col gap-4">
            {Object.entries(components)
              .filter(([cat, comps]) => showScoreCategory(cat, b.genre || found?.genre, wb, comps, b.kind))
              .map(([cat, comps]) => (
              <section key={cat}>
                <h3 className="text-xs font-semibold mb-1.5" style={{ color: "var(--color-muted)" }}>{cat}</h3>
                <div className="grid gap-2" style={SCORE_GRID_STYLE}>
                  {Object.entries(comps).map(([c, v]) => (
                    <ScoreTile key={c} label={componentLabel(c, b.kind)} value={v} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        ) : found === undefined ? (
          <SkeletonScoreGrid categories={b.kind === "nonfiction" ? [3, 2, 2, 2, 3] : [4, 3, 2, 2, 3]} />
        ) : (
          <p className="text-sm" style={{ color: "var(--color-muted)" }}>Scores aren&rsquo;t available for this book.</p>
        )}
      </div>
    </BookDetailSheet>
  );
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
