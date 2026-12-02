"use client";

import { CoverTintWash } from "@/lib/cover-tint";
import EmptyState from "@/components/EmptyState";
import BookDetailSheet, { LibraryBookSheet, type SheetBook } from "@/components/BookDetailSheet";
import { useState, useMemo } from "react";
import type { SeriesResponse, SeriesEntry, SeriesTiersResponse, SeriesTierEntry, BookKind } from "@/lib/types";
import { TierLadder, type TierItem } from "@/components/TierLadder";
import { type TypeScope } from "@/lib/scope";
import { KindTitle, KindSwitchProvider, ViewModeButtons } from "@/components/Switches";
import { useSortable } from "@/components/SortableTable";
import SortPicker, { type SortCategory } from "@/components/SortPicker";
import { COMPONENT_CATEGORIES_BY_KIND, meanScored } from "@/lib/component-schema";
import { componentLabel, seriesLabel } from "@/lib/format";
import type { ColDef } from "@/components/SortableTable";
import { setSeriesComplete } from "@/lib/api";
import { useReadOnly } from "@/lib/readonly-context";
import { useRowLimit, ShowMoreBar } from "@/components/ShowMore";
import BookCover, { CoverStack, TierTag } from "@/components/BookCover";
import { Podium } from "@/components/Podium";
import { tierSpineClass } from "@/lib/tier-tint";
import { SeriesWatchAll, SeriesWatchList, type WatchSeries } from "@/components/SeriesWatch";

/** series name → its read volumes in series order (title + author, for covers). */
type Volume = {
  title: string;
  author: string;
  wa?: number;
  series_number?: number | null;
  category_avgs?: Record<string, number>;
  components?: Record<string, Record<string, number | null>>;
};


type Volumes = Record<string, Volume[]>;

/** series name → its volumes still on the To-Read list (predicted WA as served). */
export type ToReadVolumes = Record<string, { title: string; author: string; series_number: number | null; wa: number | null }[]>;

/** One slot on a series shelf: a volume read, or one still to read. */
type ShelfBook = { title: string; author: string; read: boolean; num: number | null; wa: number | null; vol?: Volume };

/** A series' whole shelf in reading order — the volumes read and the ones on
 *  the To-Read list, by series number (unnumbered ones after, read first).
 *  Ordering only: every score shown is the server's. */
function shelfOf(read: Volume[] | undefined, toRead: ToReadVolumes[string] | undefined): ShelfBook[] {
  const books: ShelfBook[] = [
    ...(read ?? []).map((v) => ({ title: v.title, author: v.author, read: true, num: v.series_number ?? null, wa: v.wa ?? null, vol: v })),
    ...(toRead ?? []).map((v) => ({ title: v.title, author: v.author, read: false, num: v.series_number, wa: v.wa })),
  ];
  return books
    .map((b, i) => ({ b, i }))
    .sort((x, y) => (x.b.num ?? 1e9) - (y.b.num ?? 1e9) || Number(y.b.read) - Number(x.b.read) || x.i - y.i)
    .map(({ b }) => b);
}

/** A series' volumes with its best book (highest WA) first, then the rest
 *  best-first — what the cover stack, podium and tier wall lead with. Sorting
 *  only; the breakdown's shelf keeps series order. */
function bestFirst(vols: Volume[] | undefined): Volume[] {
  return [...(vols ?? [])].sort((a, b) => (b.wa ?? -Infinity) - (a.wa ?? -Infinity));
}

/* ── Sub-tab bar ──────────────────────────────────────────────────────────── */

type Tab = "rankings" | "tiers";

function SubTabs({ active, onChange }: { active: Tab; onChange: (t: Tab) => void }) {
  const modes = [
    { id: "rankings", label: "Ranked", icon: "list" },
    { id: "tiers", label: "Tiers", icon: "tiers" },
  ] as const;
  return <ViewModeButtons modes={modes} value={active} onChange={onChange} ariaLabel="Series view" />;
}

/* ── Genre filter ─────────────────────────────────────────────────────────── */

function GenreFilter({
  genres,
  active,
  onChange,
}: {
  genres: string[];
  active: string;
  onChange: (g: string) => void;
}) {
  return (
    <select
      value={active}
      onChange={(e) => onChange(e.target.value)}
      className="rounded-lg px-3 py-2 text-sm mb-4"
      style={{
        background: "var(--color-surface-2)",
        border: "1px solid transparent",
        color: "var(--color-ink)",
      }}
    >
      <option value="">All genres</option>
      {genres.map((g) => (
        <option key={g} value={g}>{g}</option>
      ))}
    </select>
  );
}

/* ── Column definitions ───────────────────────────────────────────────────── */

/** Total series-quality adjustment: how far the series score sits from the plain
 *  average of its books. This is the whole point of the model, so it gets a
 *  sortable column of its own — sort by it to see which series are carried (or
 *  sunk) by how they're BUILT rather than by how good the individual books are. */
const adjustment = (s: SeriesEntry | SeriesTierEntry) =>
  (s.adjusted_wa ?? 0) - (s.avg_wa ?? 0);

const SERIES_COLS: ColDef<SeriesEntry>[] = [
  { key: "series",      label: "Series",  type: "string",  getValue: (s) => s.series,      align: "left"  },
  { key: "author",      label: "Author",  type: "string",  getValue: (s) => s.author,      align: "left"  },
  { key: "genre",       label: "Genre",   type: "string",  getValue: (s) => s.genre,       align: "left"  },
  { key: "books",       label: "Books",   type: "numeric", getValue: (s) => s.books,       align: "right" },
  { key: "adjusted_wa", label: "Score",   type: "numeric", getValue: (s) => s.adjusted_wa, align: "right", formatter: (v) => (v != null ? Number(v).toFixed(2) : "—") },
  { key: "avg_wa",      label: "Avg WA",  type: "numeric", getValue: (s) => s.avg_wa,      align: "right", formatter: (v) => (v != null ? Number(v).toFixed(2) : "—") },
  { key: "adjustment",  label: "±",       type: "numeric", getValue: adjustment,           align: "right" },
];

/* ── Score breakdown ──────────────────────────────────────────────────────── */

const signed = (v: number | null | undefined, digits = 3) =>
  v == null ? "—" : `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(digits)}`;

/** One term of the score: its contribution, and the raw deviation it came from
 *  (so the number is explained, not just displayed). */
function Term({
  label,
  value,
  detail,
  scale = 0.25,
}: {
  label: string;
  value: number | null | undefined;
  detail: string;
  /** The |value| that fills half the bar (the series' largest term). */
  scale?: number;
}) {
  const on = value != null && Math.abs(value) >= 0.0005;
  const half = on ? Math.min(1, Math.abs(value!) / scale) * 50 : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--color-muted)" }}>
          {label}
        </span>
        <span
          className="text-sm font-semibold"
          style={{
            /* Same up/down convention the Track Record table uses; the down
               colour is the existing --color-spine-c token, not a new value. */
            color: !on ? "var(--color-faint)" : value! > 0 ? "var(--color-sage)" : "var(--color-spine-c)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {signed(value)}
        </span>
      </div>
      {/* The term as a bar off the centre line: right = adds, left = takes away. */}
      <div className="term-bar" aria-hidden="true">
        <span
          style={{
            left: value != null && value < 0 ? `${50 - half}%` : "50%",
            width: `${half}%`,
            background: value != null && value < 0 ? "var(--color-spine-c)" : "var(--color-sage)",
          }}
        />
      </div>
      <p className="text-xs mt-1" style={{ color: "var(--color-faint)" }}>{detail}</p>
    </div>
  );
}

/** The expanded panel under a series row: every term, plus the finished/ongoing
 *  switch that licenses the Finale term. */
function ScoreBreakdown({
  s,
  volumes,
  toRead,
  kind,
  onToggleComplete,
  pending,
  error,
}: {
  s: SeriesEntry;
  volumes: Volume[];
  toRead?: ToReadVolumes[string];
  kind: BookKind;
  onToggleComplete: () => void;
  pending: boolean;
  error: string | null;
}) {
  const readOnly = useReadOnly();
  const complete = s.complete === true;
  const [sheet, setSheet] = useState<SheetBook | null>(null);
  const [unreadSheet, setUnreadSheet] = useState<ShelfBook | null>(null);
  const shelf = shelfOf(volumes, toRead);
  const solo = s.books < 2;

  // Bars share one scale within a series: its largest term (at least 0.25, so a
  // series of tiny terms doesn't draw them as huge).
  const scale = Math.max(
    0.25,
    ...[s.consistency, s.peak, s.finale, s.trajectory, s.unfinished, s.evidence].map((v) => Math.abs(v ?? 0)),
  );

  return (
    <div className="px-3 py-4" style={{ background: "var(--color-surface-2)" }}>
      {shelf.length > 0 && (
        <div className="series-shelf mb-4" aria-label="The series in order — read, then still to read">
          {shelf.map((v, i) => (
            <button
              type="button"
              key={v.title}
              className={`series-shelf-item book-tap${v.read ? "" : " is-unread"}`}
              title={v.read ? v.title : `${v.title} — to read`}
              aria-label={`${v.title}, ${v.read ? "read" : "to read"}, details`}
              onClick={() =>
                v.read
                  ? setSheet({
                      kind, title: v.title, author: v.author, wa: v.wa,
                      series: s.series,
                      // The series payload carries the scores — no lookup needed.
                      components: v.vol?.components,
                    })
                  : setUnreadSheet(v)
              }
            >
              <BookCover title={v.title} author={v.author} className="w-full" />
              <span className="series-shelf-num">{v.num ?? i + 1}</span>
            </button>
          ))}
        </div>
      )}
      {!complete && kind === "fiction" && (
        <SeriesWatchList watch={{ series: s.series, author: s.author, known: shelf.map((b) => b.title) }} />
      )}
      {sheet && <LibraryBookSheet book={sheet} onClose={() => setSheet(null)} />}
      {unreadSheet && (
        <BookDetailSheet
          kind={kind}
          title={unreadSheet.title}
          author={unreadSheet.author}
          score={unreadSheet.wa != null ? unreadSheet.wa.toFixed(2) : "—"}
          scoreLabel="Predicted WA"
          kicker="To read"
          facts={[seriesLabel(s.series, unreadSheet.num), s.genre]}
          onClose={() => setUnreadSheet(null)}
        />
      )}
      <div className="grid gap-4 mb-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
        <Term
          scale={scale}
          label="Consistency"
          value={s.consistency}
          detail={
            solo
              ? "needs 2+ books"
              : s.weakest_pct == null
              ? "no library reference"
              : `its weakest book still beats ${Math.round(s.weakest_pct * 100)}% of everything you've read`
          }
        />
        <Term
          scale={scale}
          label="Peak"
          value={s.peak}
          detail={
            solo
              ? "needs 2+ books"
              : `best volume rises ${s.peak_lift?.toFixed(2) ?? "—"} WA above its own average`
          }
        />
        <Term
          scale={scale}
          label="Finale"
          value={s.finale}
          detail={
            solo
              ? "needs 2+ books"
              : !complete
              ? "not counted — series not marked finished"
              : `last book's Ending is ${signed(s.finale_lift, 2)} against the series' own average ending`
          }
        />
        <Term
          scale={scale}
          label="Trajectory"
          value={s.trajectory}
          detail={
            s.books < 3
              ? "needs 3+ books"
              : `it ${(s.trajectory_rise ?? 0) >= 0 ? "rose" : "fell"} ${Math.abs(s.trajectory_rise ?? 0).toFixed(2)} WA from first book to last, on the trend line`
          }
        />
        <Term
          scale={scale}
          label="Unfinished"
          value={s.unfinished}
          detail={
            complete
              ? "finished — no charge"
              : "hasn't ended yet, so you can't commit to it knowing how it turns out"
          }
        />
        <Term
          scale={scale}
          label="Evidence"
          value={s.evidence}
          detail={
            solo
              ? "one book is nothing to be consistent about — held back until you read another"
              : `${s.books} books is enough to judge`
          }
        />
      </div>

      <div className="flex items-center flex-wrap gap-3 pt-3" style={{ borderTop: "1px solid var(--color-rule)" }}>
        <span className="text-xs" style={{ color: "var(--color-muted)" }}>
          {complete ? "Marked finished" : "Marked ongoing"} — only a finished series is scored on its ending.
        </span>
        {!readOnly && (
          <button
            onClick={onToggleComplete}
            disabled={pending}
            className="px-3 py-1.5 rounded-lg text-xs font-medium transition-colors"
            style={{
              background: "var(--color-surface)",
              boxShadow: "var(--shadow-card)",
              color: "var(--color-sage)",
              opacity: pending ? 0.6 : 1,
              cursor: pending ? "default" : "pointer",
            }}
          >
            {pending ? "Saving…" : complete ? "Mark as ongoing" : "Mark as finished"}
          </button>
        )}
        {error && (
          <span className="text-xs" style={{ color: "var(--color-danger)" }}>{error}</span>
        )}
      </div>
    </div>
  );
}

/** The row's at-a-glance shelf: every volume in reading order as a small
 *  cover — read ones solid, the ones still to read dimmed. */
const MINI_MAX = 12;
function MiniShelf({ books }: { books: ShelfBook[] }) {
  if (books.length < 2) return null;
  const extra = books.length - MINI_MAX;
  return (
    <span className="series-mini-shelf" aria-hidden="true">
      {books.slice(0, MINI_MAX).map((b) => (
        <span key={b.title} className={`series-mini-cover${b.read ? "" : " is-unread"}`}>
          <BookCover title={b.title} author={b.author} className="w-full" placeholder={<span />} />
        </span>
      ))}
      {extra > 0 && <span className="series-mini-more">+{extra}</span>}
    </span>
  );
}

function SeriesEmpty({ msg }: { msg: string }) {
  return (
    <EmptyState
      title={msg}
      body="Rate two books from the same series and it shows up here, scored as a whole."
      action={{ label: "Add a book", href: "/add-book" }}
    />
  );
}

/* ── Rankings tab ─────────────────────────────────────────────────────────── */

function RankingsTab({
  data,
  emptyMsg,
  kind,
  volumes,
  toRead,
  tierOf,
}: {
  data: SeriesResponse;
  emptyMsg: string;
  kind: BookKind;
  volumes: Volumes;
  toRead: ToReadVolumes;
  /** series → its tier on the Series Tier List (server-banded). */
  tierOf: Record<string, string>;
}) {
  const [genre, setGenre] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<{ series: string; message: string } | null>(null);
  // Completeness flips optimistically here; a reload re-reads it from the server.
  const [completeOverride, setCompleteOverride] = useState<Record<string, boolean>>({});

  // Nonfiction series have no quality model, so there is nothing to break down.
  const scored = kind === "fiction";

  const genres = useMemo(
    () => [...new Set(data.series.map((s) => s.genre))].sort(),
    [data.series]
  );

  const filtered = useMemo(
    () => (genre ? data.series.filter((s) => s.genre === genre) : data.series),
    [data.series, genre]
  );

  // Category / component sort columns: the average of the reader's own ratings
  // across the series' books (see meanScored). Keys mirror the book rankings:
  // the category name, and "comp:<Category>:<Component>".
  const schema = COMPONENT_CATEGORIES_BY_KIND[kind];
  const scoreCols = useMemo((): ColDef<SeriesEntry>[] => {
    const avg = (s: SeriesEntry, pick: (v: Volume) => number | null | undefined) =>
      meanScored((volumes[s.series] ?? []).map(pick)) ?? 0;
    return Object.entries(schema).flatMap(([cat, comps]): ColDef<SeriesEntry>[] => [
      { key: cat, label: cat, type: "numeric", getValue: (s) => avg(s, (v) => v.category_avgs?.[cat]) },
      ...comps.map((comp): ColDef<SeriesEntry> => ({
        key: `comp:${cat}:${comp}`, label: componentLabel(comp, kind), type: "numeric",
        getValue: (s) => avg(s, (v) => v.components?.[cat]?.[comp]),
      })),
    ]);
  }, [schema, volumes, kind]);
  const pickerCategories: SortCategory[] = useMemo(
    () => Object.entries(schema).map(([cat, comps]) => ({
      key: cat,
      label: cat,
      components: comps.map((comp) => ({ key: `comp:${cat}:${comp}`, label: componentLabel(comp, kind) })),
    })),
    [schema, kind],
  );

  const cols = useMemo(
    () => [...(scored ? SERIES_COLS : SERIES_COLS.filter((c) => c.key !== "adjustment")), ...scoreCols],
    [scored, scoreCols]
  );

  const { sorted, sortState, setSort } = useSortable(
    filtered,
    cols,
    { key: "adjusted_wa", dir: "desc" }
  );
  // The podium follows the sort (any score, best first); the list then picks up at #4.
  const sortCol = cols.find((c) => c.key === sortState.key);
  const podiumOn = !!sortCol && sortCol.type === "numeric" && sortState.dir === "desc" && sorted.length >= 3;
  // A category / component sort shows that average on each row and the podium.
  const scoreSort = scoreCols.find((c) => c.key === sortState.key);
  const scoreSortLabel = scoreSort
    ? pickerCategories.flatMap((c) => [c, ...c.components]).find((o) => o.key === scoreSort.key)?.label ?? scoreSort.label
    : null;
  const skip = podiumOn ? 3 : 0;
  const listed = useMemo(() => sorted.slice(skip), [sorted, skip]);
  const { visible, ...limit } = useRowLimit(listed);
  // The podium size is for the real top three: best-first by the series score.
  const podium = podiumOn;

  async function toggleComplete(s: SeriesEntry) {
    const next = !(completeOverride[s.series] ?? s.complete === true);
    setPending(s.series);
    setError(null);
    try {
      await setSeriesComplete(s.series, next);
      setCompleteOverride((m) => ({ ...m, [s.series]: next }));
    } catch (e) {
      setError({
        series: s.series,
        message: e instanceof Error ? e.message : "Could not save.",
      });
    } finally {
      setPending(null);
    }
  }

  if (data.series.length === 0) {
    return <SeriesEmpty msg={emptyMsg} />;
  }

  // Unfinished series, for the watch: anything not marked finished, with every
  // title already on the shelf (read or To-Read) so those aren't reported.
  const watch: WatchSeries[] = scored
    ? data.series
        .filter((s) => (completeOverride[s.series] ?? s.complete) !== true)
        .map((s) => ({
          series: s.series,
          author: s.author,
          known: [...(volumes[s.series] ?? []).map((v) => v.title), ...(toRead[s.series] ?? []).map((v) => v.title)],
        }))
    : [];

  return (
    <div>
      <SeriesWatchAll watch={watch} />
      <GenreFilter genres={genres} active={genre} onChange={setGenre} />
      <p className="text-xs mb-3" style={{ color: "var(--color-faint)" }}>{sorted.length} series</p>

      {/* One tappable row per series at every screen size; tap opens its score
          breakdown. */}
      <div>
        {podium && sorted.length >= 3 && (
          <Podium
            caption={sortState.key === "adjusted_wa" ? undefined : `Top 3 by ${scoreSortLabel ?? sortCol?.label}`}
            entries={sorted.slice(0, 3).map((s) => {
              const t = tierOf[s.series];
              const c = t ? tierSpineClass(t) : undefined;
              return {
                key: s.series,
                title: s.series,
                author: s.author,
                // The podium shows the number it is ranking by.
                score: sortState.key === "adjusted_wa" || !sortCol
                  ? (s.adjusted_wa != null ? s.adjusted_wa.toFixed(2) : "—")
                  : Number(sortCol.getValue(s) ?? 0).toFixed(sortState.key.startsWith("comp:") ? 1 : 2),
                fill: c ? `var(--circle-hi-${c})` : "var(--color-sage)",
                cover: bestFirst(volumes[s.series])[0],
                onSelect: scored ? () => setOpen(open === s.series ? null : s.series) : undefined,
              };
            })}
          />
        )}
        {/* A podium series' breakdown opens here, since it has no row of its own. */}
        {(() => {
          const p = skip && scored ? sorted.slice(0, 3).find((x) => x.series === open) : undefined;
          if (!p) return null;
          return (
            <div
              className="rounded-xl overflow-hidden mb-4 page-enter"
              style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
            >
              <ScoreBreakdown
                s={{ ...p, complete: completeOverride[p.series] ?? p.complete }}
                volumes={volumes[p.series] ?? []}
                toRead={toRead[p.series]}
                kind={kind}
                onToggleComplete={() => toggleComplete(p)}
                pending={pending === p.series}
                error={error?.series === p.series ? error.message : null}
              />
            </div>
          );
        })()}
        <SortPicker
          overall={cols
            .filter((c) => !scoreCols.includes(c) && c.sortable !== false)
            .map((c) => ({ key: c.key, label: c.key === "adjustment" ? "± vs avg" : c.label }))}
          categories={pickerCategories}
          categoryNote="For a series: the average of your ratings across its books."
          value={sortState}
          onChange={setSort}
        />
        {/* Each series is its own card, 6px apart — like the book rankings. */}
        <ul className="flex flex-col gap-1.5">
          {visible.map((s, i) => {
            const expanded = scored && open === s.series;
            const row = { ...s, complete: completeOverride[s.series] ?? s.complete };
            const adj = adjustment(s);
            const tier = tierOf[s.series];
            const cls = tier ? tierSpineClass(tier) : undefined;
            const fill = cls ? `var(--circle-hi-${cls})` : undefined;
            return (
              <li
                key={s.series}
                className="rounded-xl overflow-hidden relative"
                style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
              >
                {/* Tinted by the cover that leads its stack — the series' best book. */}
                {(() => {
                  const lead = bestFirst(volumes[s.series])[0];
                  return lead ? <CoverTintWash title={lead.title} author={lead.author} /> : null;
                })()}
                <button
                  type="button"
                  onClick={scored ? () => setOpen(expanded ? null : s.series) : undefined}
                  aria-expanded={scored ? expanded : undefined}
                  className="app-row w-full flex items-center gap-2 sm:gap-3 px-3 py-2.5 text-left"
                >
                  <span className={`rank-num${podium && i + skip < 3 ? " is-podium" : ""}`}>{i + skip + 1}</span>
                  <CoverStack
                    volumes={bestFirst(volumes[s.series])}
                    score={s.adjusted_wa != null ? s.adjusted_wa.toFixed(2) : undefined}
                    badgeStyle={
                      fill
                        ? { background: fill, color: "var(--color-on-accent)", textShadow: "0 1px 2px rgba(0, 0, 0, 0.3)" }
                        : undefined
                    }
                  />
                  <span className="min-w-0 flex-1">
                    <span className="font-display font-semibold text-sm leading-snug line-clamp-2 break-words" style={{ color: "var(--color-ink)" }}>
                      {s.series}
                    </span>
                    <span className="block text-xs mt-0.5 truncate" style={{ color: "var(--color-muted)" }}>
                      {tier && fill && (
                        <>
                          <TierTag tier={tier} fill={fill} />{" "}
                        </>
                      )}
                      {s.author} · {s.books} read
                      {toRead[s.series]?.length ? ` · ${toRead[s.series].length} to read` : ""}
                      {scored && row.complete === true ? " · finished" : ""}
                    </span>
                    <MiniShelf books={shelfOf(volumes[s.series], toRead[s.series])} />
                  </span>
                  {/* The wrapper does the hiding: .genre-chip is unlayered CSS and its own
                    display would beat a `hidden` utility on the same element. */}
                <span className="hidden sm:inline-flex shrink-0"><span className="genre-chip">{s.genre}</span></span>
                  {scoreSort ? (
                    // Sorting by a category / component: show that series average.
                    <span className="shrink-0 text-right">
                      <span className="block text-sm font-semibold tabular-nums" style={{ color: "var(--color-sage)" }}>
                        {(() => {
                          const v = Number(scoreSort.getValue(s) ?? 0);
                          return v ? v.toFixed(sortState.key.startsWith("comp:") ? 1 : 2) : "—";
                        })()}
                      </span>
                      <span className="block text-[11px]" style={{ color: "var(--color-faint)" }}>avg {scoreSortLabel}</span>
                    </span>
                  ) : scored && (
                    <span className="shrink-0 text-right">
                      <span
                        className="block text-sm font-semibold tabular-nums"
                        style={{ color: Math.abs(adj) < 0.0005 ? "var(--color-faint)" : adj > 0 ? "var(--color-sage)" : "var(--color-spine-c)" }}
                      >
                        {signed(adj, 2)}
                      </span>
                      <span className="block text-[11px]" style={{ color: "var(--color-faint)" }}>vs avg</span>
                    </span>
                  )}
                </button>
                {expanded && (
                  // relative: sits above the tint wash, which covers the whole card.
                  <div className="relative" style={{ borderTop: "1px solid var(--color-rule)" }}>
                    <ScoreBreakdown
                      s={row}
                      volumes={volumes[s.series] ?? []}
                      toRead={toRead[s.series]}
                      kind={kind}
                      onToggleComplete={() => toggleComplete(s)}
                      pending={pending === s.series}
                      error={error?.series === s.series ? error.message : null}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <ShowMoreBar {...limit} noun="series" />
      </div>

    </div>
  );
}

/* ── Tiers tab ────────────────────────────────────────────────────────────── */

function TiersTab({ data, emptyMsg, volumes }: { data: SeriesTiersResponse; emptyMsg: string; volumes: Volumes }) {
  const [genre, setGenre] = useState("");

  const genres = useMemo(
    () => [...new Set(data.series.map((s) => s.genre))].sort(),
    [data.series]
  );

  const itemsByTier = useMemo(() => {
    const filtered = genre ? data.series.filter((s) => s.genre === genre) : data.series;
    const map: Record<string, TierItem[]> = {};
    for (const t of data.tier_order) map[t] = [];
    for (const t of data.tier_order) {
      const entries = filtered
        .filter((s: SeriesTierEntry) => s.tier === t)
        .sort((a: SeriesTierEntry, b: SeriesTierEntry) => (b.adjusted_wa ?? 0) - (a.adjusted_wa ?? 0));
      map[t] = entries.map((s: SeriesTierEntry) => ({
        label: s.series,
        author: s.author,
        genre: s.genre,
        score: s.adjusted_wa ?? undefined,
        scoreLabel: "Score",
        tier: s.tier,
        cover: bestFirst(volumes[s.series])[0],
      }));
    }
    return map;
  }, [data, genre, volumes]);

  if (data.series.length === 0) {
    return <SeriesEmpty msg={emptyMsg} />;
  }

  return (
    <div>
      <div className="flex items-center gap-3 mb-4">
        <GenreFilter genres={genres} active={genre} onChange={setGenre} />
      </div>
      <TierLadder tierOrder={data.tier_order} itemsByTier={itemsByTier} covers />
    </div>
  );
}

/* ── Single-track series view ─────────────────────────────────────────────── */

function SeriesSingle({
  seriesData,
  tiersData,
  volumes,
  toRead,
  kind = "fiction",
}: {
  seriesData: SeriesResponse;
  tiersData: SeriesTiersResponse;
  volumes: Volumes;
  toRead: ToReadVolumes;
  kind?: BookKind;
}) {
  const tierOf = useMemo(
    () => Object.fromEntries(tiersData.series.map((s) => [s.series, s.tier])),
    [tiersData],
  );
  const [tab, setTab] = useState<Tab>("rankings");
  const emptyMsg =
    kind === "nonfiction"
      ? "No nonfiction series yet"
      : "No series yet";

  return (
    <div>
      <div className="mb-6">
        <KindTitle
          className="font-display text-3xl font-bold leading-tight"
          style={{ color: "var(--color-ink)" }}
        >
          Series
        </KindTitle>
      </div>

      <SubTabs active={tab} onChange={setTab} />

      {tab === "rankings" ? (
        <RankingsTab data={seriesData} emptyMsg={emptyMsg} kind={kind} volumes={volumes} toRead={toRead} tierOf={tierOf} />
      ) : (
        <TiersTab data={tiersData} emptyMsg={emptyMsg} volumes={volumes} />
      )}
    </div>
  );
}

/* ── Series view (wrapper) ────────────────────────────────────────────────
   Fiction / Nonfiction toggle only — no "All". The headline number is the series
   score (WA-scaled) and the tier tab is banded within a single track, so the two
   tracks can't share one ordering. Default is Fiction (seeded from ?type=).

   Only the FICTION track has the series-quality model (Commitment/Peak/Floor/
   Finale); the nonfiction routes return a plain length-adjusted average, so its
   rows carry no term fields and the breakdown UI is switched off for it rather
   than shown with fabricated zeroes. */

export default function SeriesView({
  fiction,
  nonfiction,
  initialType = "fiction",
}: {
  fiction: { seriesData: SeriesResponse; tiersData: SeriesTiersResponse; volumes?: Volumes; toRead?: ToReadVolumes };
  nonfiction: { seriesData: SeriesResponse; tiersData: SeriesTiersResponse; volumes?: Volumes; toRead?: ToReadVolumes };
  initialType?: TypeScope;
}) {
  const [type, setType] = useState<TypeScope>(initialType === "nonfiction" ? "nonfiction" : "fiction");
  const isNon = type === "nonfiction";
  const active = isNon ? nonfiction : fiction;
  return (
    <div>
      <KindSwitchProvider
        value={isNon ? "nonfiction" : "fiction"}
        onChange={setType}
        counts={{ fiction: fiction.seriesData.series.length, nonfiction: nonfiction.seriesData.series.length }}
      >
        <SeriesSingle
          seriesData={active.seriesData}
          tiersData={active.tiersData}
          volumes={active.volumes ?? {}}
          toRead={active.toRead ?? {}}
          kind={isNon ? "nonfiction" : "fiction"}
        />
      </KindSwitchProvider>
    </div>
  );
}
