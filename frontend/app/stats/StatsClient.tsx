"use client";

import { CardGroup, OrderedCards, OptionalCard } from "@/components/PageCards";
import { useFmtScore } from "@/lib/use-appearance";
import StatTile from "@/components/StatTile";
import CountUp from "@/components/CountUp";
import { useState, useMemo } from "react";
import type { CombinedStatsResponse, CombinedRankRow, BookKind } from "@/lib/types";
import { SortableTable } from "@/components/SortableTable";
import type { ColDef } from "@/components/SortableTable";
import { KindTitle } from "@/components/Switches";
import BookCover from "@/components/BookCover";

// Tier spine colours (the existing design tokens, shared with TierLadder).
const TIER_COLORS: Record<string, string> = {
  "S+": "var(--color-spine-sp)", S: "var(--color-sage)", A: "var(--color-spine-a)", B: "var(--color-spine-b)",
  C: "var(--color-spine-c)", D: "var(--color-spine-d)", F: "var(--color-spine-f)",
};

export function fmtWords(w: number | null) {
  if (!w) return "—";
  if (w >= 1_000_000) return `${(w / 1_000_000).toFixed(1)}M`;
  if (w >= 1_000) return `${Math.round(w / 1_000)}K`;
  return `${w}`;
}

const FICTION_COLOR = "var(--color-sage)";
// Nonfiction is blue on Stats (the genre bands leave blue out for it). Since
// direction A (2026-12-18) the palette's blue is the B tier's spine.
const NONFICTION_COLOR = "var(--color-spine-b)";

const tileStyle = { background: "var(--color-surface)", boxShadow: "var(--shadow-card)" } as const;


/* ── Highlights: Wrapped-style hero cards ───────────────────────────────────
   One huge number (or the #1 book) per card on a flat fill. Each fill keeps a
   single meaning: sage = the app's accent, the S+ fill = an actual tier count,
   inverted ink = neutral. Every figure is read or counted off /api/stats —
   nothing is re-derived from scores. */

const ON_FILL = "var(--color-on-accent)";
const FILL_SHADOW = "0 1px 2px rgba(0, 0, 0, 0.3)";

function HeroCard({ background, color = ON_FILL, className = "", children }: {
  background: string;
  color?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`hero-card ${className}`}
      style={{ background, color, textShadow: color === ON_FILL ? FILL_SHADOW : undefined }}
    >
      {children}
    </div>
  );
}

function Highlights({ data }: { data: CombinedStatsResponse }) {
  const fmt = useFmtScore();
  const { combined_ranking, tier_distribution, totals } = data;
  const top = useMemo(
    () => [...combined_ranking].filter((r) => r.wa != null).sort((a, b) => (b.wa ?? 0) - (a.wa ?? 0))[0],
    [combined_ranking],
  );
  const topGenre = useMemo(() => {
    const n = new Map<string, number>();
    for (const r of combined_ranking) if (r.genre) n.set(r.genre, (n.get(r.genre) ?? 0) + 1);
    // Most books first; a tie goes to the alphabetically first genre (stable).
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  }, [combined_ranking]);
  const sCount = (["S+", "S"] as const).reduce(
    (sum, t) => sum + (tier_distribution.fiction[t] ?? 0) + (tier_distribution.nonfiction[t] ?? 0),
    0,
  );
  const total = totals.total_books || combined_ranking.length;
  const pct = (k: number) => (total ? Math.round((k / total) * 100) : 0);
  if (!top && !topGenre && sCount === 0) return null;

  return (
    <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 mb-3 empty:hidden">
      <OrderedCards>
        <OptionalCard id="top">
          {top && (
            <HeroCard background="var(--color-sage)" className="col-span-2 lg:col-span-1 flex-row! items-center gap-4!">
              <BookCover title={top.title} author={top.author} className="w-16 sm:w-20" />
              <div className="min-w-0">
                <p className="hero-label">Your #1</p>
                <p className="font-display text-xl sm:text-2xl font-bold leading-tight line-clamp-2">{top.title}</p>
                <p className="text-xs mt-1 truncate opacity-85">{top.author}</p>
                <p className="font-display text-3xl font-bold leading-none tabular-nums mt-2">
                  <CountUp text={fmt(top.wa!)} /> <span className="text-xs font-semibold opacity-85">WA</span>
                </p>
              </div>
            </HeroCard>
          )}
        </OptionalCard>
        <OptionalCard id="high">
          {sCount > 0 && (
            <HeroCard background="var(--circle-hi-spine-sp)">
              <p className="hero-label">S tier &amp; above</p>
              <p className="hero-number">{sCount}</p>
              <p className="text-xs opacity-85">{pct(sCount)}% of your {total} books</p>
            </HeroCard>
          )}
        </OptionalCard>
        <OptionalCard id="genre">
          {topGenre && (
            <HeroCard background="var(--color-ink)" color="var(--color-surface)">
              <p className="hero-label">Most-read genre</p>
              <p className="hero-number">{topGenre[1]}</p>
              <p className="text-sm font-semibold truncate">{topGenre[0]}</p>
              <p className="text-xs opacity-75">{pct(topGenre[1])}% of your books</p>
            </HeroCard>
          )}
        </OptionalCard>
      </OrderedCards>
    </div>
  );
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="section-title mt-8 mb-3" style={{ color: "var(--color-ink)" }}>
      {children}
    </h3>
  );
}

function Legend() {
  return (
    <div className="flex gap-4 text-xs" style={{ color: "var(--color-muted)" }}>
      <span className="flex items-center gap-1.5">
        <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: FICTION_COLOR }} /> Fiction
      </span>
      <span className="flex items-center gap-1.5">
        <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: NONFICTION_COLOR }} /> Nonfiction
      </span>
    </div>
  );
}

/** Fiction : nonfiction as one split bar. */
function SplitBar({ fiction, nonfiction }: { fiction: number; nonfiction: number }) {
  const total = fiction + nonfiction || 1;
  return (
    <div className="flex h-2 rounded-full overflow-hidden mt-2" style={{ background: "var(--color-surface-2)" }}>
      <div style={{ width: `${(fiction / total) * 100}%`, background: FICTION_COLOR }} />
      <div style={{ width: `${(nonfiction / total) * 100}%`, background: NONFICTION_COLOR }} />
    </div>
  );
}

/** One track's tier counts as a stacked bar in the tier spine colours, with
 *  the counts listed underneath. */
function TierBar({ label, counts, order, avgWA }: { label: string; counts: Record<string, number>; order: string[]; avgWA: number | null }) {
  const tiers = order.filter((t) => (counts[t] ?? 0) > 0);
  const total = tiers.reduce((n, t) => n + counts[t], 0);
  if (total === 0) return null;
  return (
    <div className="mb-4 last:mb-0">
      <div className="flex items-baseline justify-between mb-1.5">
        <span className="text-sm font-medium" style={{ color: "var(--color-ink)" }}>{label}</span>
        <span className="text-xs tabular-nums" style={{ color: "var(--color-faint)" }}>
          {total} books{avgWA != null && <> · avg WA <span style={{ color: "var(--color-ink)" }}>{avgWA.toFixed(2)}</span></>}
        </span>
      </div>
      <div className="flex h-3 rounded-full overflow-hidden gap-px" style={{ background: "var(--color-surface-2)" }}>
        {tiers.map((t) => (
          <div key={t} title={`${t}: ${counts[t]}`} style={{ width: `${(counts[t] / total) * 100}%`, background: TIER_COLORS[t] }} />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2">
        {tiers.map((t) => (
          <span key={t} className="flex items-center gap-1 text-xs" style={{ color: "var(--color-muted)" }}>
            <span className="inline-block w-2 h-2 rounded-full" style={{ background: TIER_COLORS[t] }} />
            {t} <span className="tabular-nums" style={{ color: "var(--color-ink)" }}>{counts[t]}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** What the year chart has selected: a track ("all" = both), a year (null =
 *  every year) and a fiction genre (null = every genre; set only with
 *  kind "fiction"). Drives the Rankings list under it on /stats. */
export type ChartSelection = { kind: "all" | BookKind; year: number | null; genre?: string | null };
export const NO_SELECTION: ChartSelection = { kind: "all", year: null, genre: null };

/** Fiction books per genre per year, for splitting the fiction stacks. */
export type GenreCount = { year: number; genre: string; books: number };

/** A genre's colour in the fiction stacks: the --genre-N palette hues in
 *  order of how much the genre is read (owner, 2026-12-13), so neighbouring
 *  bands always differ. Past the sixth genre the hues come round again,
 *  softened toward the surface so a repeat never reads as the same genre. */
const GENRE_HUES = 6;
function genreShade(i: number): string {
  const hue = `var(--genre-${(i % GENRE_HUES) + 1})`;
  const round = Math.floor(i / GENRE_HUES);
  return round === 0 ? hue : `color-mix(in srgb, ${hue} ${round === 1 ? 55 : 32}%, var(--color-surface))`;
}

/** The strip under the year chart. `fiction`/`nonfiction` show only when both
 *  tracks are in view; `years` only when no single year is picked. */
export type ChartSummary = {
  label: string;
  books: number;
  fiction: number | null;
  nonfiction: number | null;
  words: number;
  /** Summed over books with a page count; 0 when none has one. */
  pages?: number;
  years: number | null;
  avgWa: number | null;
};

/** Books per year as stacked columns (fiction under nonfiction), headed by the
 *  latest year's count as one big number. With `onSelect`, every part is a
 *  filter: a bar SEGMENT picks that track in that year ("Fiction 2025"), a YEAR
 *  label picks the whole year, a LEGEND swatch picks the track across all years;
 *  tapping the current selection clears it. Unselected parts fade back. */
export function YearChart({
  rows,
  selection = NO_SELECTION,
  onSelect,
  summary,
  headline,
  genres,
}: {
  rows: { year: number; fiction: number; nonfiction: number; books: number }[];
  /** Split each fiction stack into one band per genre (each band names its
   *  genre on hover and filters to it on tap). */
  genres?: GenreCount[];
  selection?: ChartSelection;
  onSelect?: (next: ChartSelection) => void;
  /** Small strips under the chart: all time, or whatever is selected (a
   *  picked year gets one strip per track). */
  summary?: ChartSummary[];
  /** Replaces the "Read in <year>" number on /stats, where the year's figures
   *  sit in the strip above the chart and the chart leads with a sentence. */
  headline?: React.ReactNode;
}) {
  const data = [...rows].sort((a, b) => a.year - b.year);
  const max = Math.max(1, ...data.map((r) => r.books));
  const latest = data[data.length - 1];
  const prev = data[data.length - 2];
  const delta = latest && prev ? latest.books - prev.books : null;
  const selGenre = selection.genre ?? null;
  const active = selection.kind !== "all" || selection.year != null || selGenre != null;
  const pick = (next: ChartSelection) => {
    if (!onSelect) return;
    const same = next.kind === selection.kind && next.year === selection.year && (next.genre ?? null) === selGenre;
    onSelect(same ? NO_SELECTION : { ...next, genre: next.genre ?? null });
  };
  // Is this part of the chart inside the current selection?
  const lit = (kind: BookKind, year: number, genre?: string) =>
    !active ||
    ((selection.kind === "all" || selection.kind === kind) &&
      (selection.year == null || selection.year === year) &&
      (selGenre == null || genre === selGenre));
  // Genres in one fixed order (most-read fiction genre first) so each keeps its
  // shade in every year; per year, the counts by genre.
  const genreOrder = useMemo(() => {
    const n = new Map<string, number>();
    for (const g of genres ?? []) n.set(g.genre, (n.get(g.genre) ?? 0) + g.books);
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([g]) => g);
  }, [genres]);
  const byYear = useMemo(() => {
    const m = new Map<number, Map<string, number>>();
    for (const g of genres ?? []) {
      if (!m.has(g.year)) m.set(g.year, new Map());
      m.get(g.year)!.set(g.genre, g.books);
    }
    return m;
  }, [genres]);
  const shadeOf = (g: string) => genreShade(genreOrder.indexOf(g));
  // A year's fiction stack, one band per genre (most-read at the bottom).
  const fictionStack = (r: (typeof data)[number]) => {
    const counts = byYear.get(r.year);
    if (!counts || counts.size === 0 || r.fiction === 0) return segment(r, "fiction");
    const order = genreOrder.filter((g) => (counts.get(g) ?? 0) > 0).reverse();
    return (
      <div key="fiction" className="flex flex-col" style={{ flex: r.fiction, gap: 1, background: "var(--color-surface)" }}>
        {order.map((g) => {
          const n = counts.get(g)!;
          const label = `${g} ${r.year}: ${n} book${n === 1 ? "" : "s"}`;
          const style = { flex: n, minHeight: 2, background: shadeOf(g), opacity: lit("fiction", r.year, g) ? 1 : 0.28 };
          return onSelect ? (
            <button key={g} type="button" className="year-seg" style={style} title={label} aria-label={label}
              aria-pressed={selGenre === g && selection.year === r.year}
              onClick={() => pick({ kind: "fiction", year: r.year, genre: g })} />
          ) : (
            <div key={g} style={style} title={label} />
          );
        })}
      </div>
    );
  };
  const segment = (r: (typeof data)[number], kind: BookKind) => {
    const n = kind === "fiction" ? r.fiction : r.nonfiction;
    if (n === 0) return null;
    const label = `${kind === "fiction" ? "Fiction" : "Nonfiction"} ${r.year}: ${n} book${n === 1 ? "" : "s"}`;
    const style = {
      flex: n,
      background: kind === "fiction" ? FICTION_COLOR : NONFICTION_COLOR,
      opacity: lit(kind, r.year, kind === "fiction" ? selGenre ?? undefined : undefined) ? 1 : 0.28,
    };
    return onSelect ? (
      <button key={kind} type="button" className="year-seg" style={style} title={label} aria-label={label}
        aria-pressed={selGenre == null && selection.kind === kind && selection.year === r.year}
        onClick={() => pick({ kind, year: r.year })} />
    ) : (
      <div key={kind} style={style} title={label} />
    );
  };
  return (
    <div className="year-chart rounded-2xl p-4 sm:p-5" style={tileStyle}>
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        {headline ? (
          <div className="min-w-0">{headline}</div>
        ) : latest && (
          <div className="min-w-0">
            <p className="text-xs font-medium" style={{ color: "var(--color-muted)" }}>Read in {latest.year}</p>
            <p className="font-display text-5xl font-extrabold leading-none tabular-nums mt-1" style={{ color: "var(--color-ink)" }}>
              <CountUp text={String(latest.books)} />
            </p>
            {delta != null && (
              <p className="text-xs mt-1.5 tabular-nums" style={{ color: "var(--color-faint)" }}>
                {delta === 0 ? "Same as" : `${delta > 0 ? "+" : "−"}${Math.abs(delta)} vs`} {prev!.year}
              </p>
            )}
          </div>
        )}
        {onSelect ? (
          <div className="flex gap-1.5 text-xs">
            {(["fiction", "nonfiction"] as const).map((k) => {
              const on = selection.kind === k && selection.year == null && selGenre == null;
              return (
                <button key={k} type="button" onClick={() => pick({ kind: k, year: null })} aria-pressed={on}
                  className="flex items-center gap-1.5 px-2 py-1 rounded-full"
                  style={{
                    color: on ? "var(--color-ink)" : "var(--color-muted)",
                    background: on ? "var(--color-surface-2)" : "transparent",
                    fontWeight: on ? 600 : 400,
                  }}>
                  <span className="inline-block w-2.5 h-2.5 rounded-sm"
                    style={{ background: k === "fiction" ? FICTION_COLOR : NONFICTION_COLOR }} />
                  {k === "fiction" ? "Fiction" : "Nonfiction"}
                </button>
              );
            })}
          </div>
        ) : (
          <Legend />
        )}
      </div>
      <div
        className="chart-anim flex items-end gap-2 h-48 overflow-x-auto pt-1"
        style={{ scrollbarWidth: "none" }}
      >
        {data.map((r) => {
          const isLatest = r === latest;
          const yearOn = selection.year === r.year && selection.kind === "all";
          const emphasis = active ? yearOn || (selection.year === r.year) : isLatest;
          return (
            <div key={r.year} className="year-col flex flex-col items-center gap-1 flex-1 min-w-9 h-full justify-end">
              <span
                className="text-xs font-semibold tabular-nums"
                style={{ color: emphasis ? "var(--color-ink)" : "var(--color-muted)" }}
              >
                {r.books}
              </span>
              {/* The bar's % height resolves against this flex-1 well, not the
                  whole column (which also holds the two labels). */}
              <div className="flex-1 w-full flex items-end justify-center min-h-0">
                <div
                  className="year-bar w-full max-w-12 rounded-t-lg overflow-hidden flex flex-col"
                  style={{ height: `${(r.books / max) * 100}%`, minHeight: 4, opacity: onSelect || isLatest ? 1 : 0.72 }}
                >
                  {segment(r, "nonfiction")}
                  {fictionStack(r)}
                </div>
              </div>
              {onSelect ? (
                <button
                  type="button"
                  onClick={() => pick({ kind: "all", year: r.year })}
                  aria-pressed={yearOn}
                  aria-label={`${r.year}: all ${r.books} books`}
                  className="w-full text-center text-[11px] tabular-nums pt-1.5"
                  style={{
                    color: emphasis ? "var(--color-ink)" : "var(--color-faint)",
                    fontWeight: emphasis ? 700 : 400,
                    borderTop: `1px solid ${yearOn ? "var(--color-sage)" : "var(--color-rule)"}`,
                  }}
                >
                  {r.year}
                </button>
              ) : (
                <span
                  className="w-full text-center text-[11px] tabular-nums pt-1.5"
                  style={{
                    color: isLatest ? "var(--color-ink)" : "var(--color-faint)",
                    fontWeight: isLatest ? 700 : 400,
                    borderTop: "1px solid var(--color-rule)",
                  }}
                >
                  {r.year}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {onSelect && genres && genres.length > 0 && (
        <select className="chart-picker mt-3" aria-label="Choose a genre band"
          value={genres.findIndex(g => g.year === selection.year && g.genre === selGenre)}
          onChange={e => {
            const g = genres[Number(e.target.value)];
            onSelect(g ? { kind: "fiction", year: g.year, genre: g.genre } : NO_SELECTION);
          }}>
          <option value={-1}>{selGenre ? "Clear genre selection" : "Explore fiction by year and genre"}</option>
          {data.map(r => (
            <optgroup key={r.year} label={String(r.year)}>
              {genres.map((g, i) => g.year === r.year && (
                <option value={i} key={g.genre}>{g.genre} · {r.year} · {g.books} {g.books === 1 ? "book" : "books"}</option>
              ))}
            </optgroup>
          ))}
        </select>
      )}
      {/* The tapped genre band, named: its colour, name, year and count. */}
      {selGenre != null && genreOrder.includes(selGenre) && (() => {
        const n = selection.year != null
          ? byYear.get(selection.year)?.get(selGenre) ?? 0
          : [...byYear.values()].reduce((t, m) => t + (m.get(selGenre) ?? 0), 0);
        return (
          <p className="flex items-center gap-2 text-sm mt-3" aria-live="polite" style={{ color: "var(--color-muted)" }}>
            <span className="inline-block w-3 h-3 rounded-sm shrink-0" style={{ background: shadeOf(selGenre) }} />
            <span className="font-semibold truncate" style={{ color: "var(--color-ink)" }}>{selGenre}</span>
            <span className="tabular-nums shrink-0">
              {selection.year ?? "All years"} · {n} book{n === 1 ? "" : "s"}
            </span>
          </p>
        );
      })()}
      {onSelect && !active && (
        <p className="text-xs mt-3" style={{ color: "var(--color-faint)" }}>
          Tap a bar, a genre band, a year or a legend swatch to show just those books below.
        </p>
      )}
      {/* All time — or the selection — in one small strip. */}
      {summary?.map((summary) => (
        <div key={summary.label} className="chart-totals" aria-label={`${summary.label} totals`}>
          <span className="chart-totals-label">{summary.label}</span>
          <span className="chart-totals-item">
            <strong>{summary.books.toLocaleString()}</strong> book{summary.books === 1 ? "" : "s"}
            {summary.fiction != null && summary.nonfiction != null && (
              <span className="chart-totals-sub">
                {summary.fiction} fiction · {summary.nonfiction} nonfiction
              </span>
            )}
          </span>
          <span className="chart-totals-item">
            <strong>{fmtWords(summary.words)}</strong> words
          </span>
          {!!summary.pages && (
            <span className="chart-totals-item">
              <strong>{summary.pages.toLocaleString()}</strong> pages
            </span>
          )}
          {summary.years != null && (
            <span className="chart-totals-item">
              <strong>{summary.years}</strong> year{summary.years === 1 ? "" : "s"}
            </span>
          )}
          {summary.avgWa != null && (
            <span className="chart-totals-item">
              <strong>{summary.avgWa.toFixed(2)}</strong> avg WA
            </span>
          )}
        </div>
      ))}
    </div>
  );
}


const RANK_COLS: ColDef<CombinedRankRow>[] = [
  { key: "rank", label: "#", type: "numeric", getValue: (r) => r.rank, align: "left", autoRank: true, sortable: false },
  { key: "title", label: "Book", type: "string", getValue: (r) => r.title, align: "left" },
  { key: "author", label: "Author", type: "string", getValue: (r) => r.author, align: "left" },
  { key: "type", label: "Type", type: "string", getValue: (r) => r.type, align: "left",
    formatter: (v) => (v === "nonfiction" ? "Nonfiction" : "Fiction") },
  { key: "wa", label: "WA", type: "numeric", getValue: (r) => r.wa ?? 0,
    formatter: (v) => (v != null ? Number(v).toFixed(2) : "—") },
  { key: "total_average", label: "Total Avg", type: "numeric", getValue: (r) => r.total_average ?? 0,
    formatter: (v) => (v != null ? Number(v).toFixed(2) : "—") },
];

export default function StatsClient({
  data,
  showRanking = true,
  section = "all",
}: {
  data: CombinedStatsResponse;
  /** Which part to render. "summary" (headline tiles + tiers, no title) is
   *  the reader's own summary on /profile; "years" is the per-year chart
   *  alone (/stats draws YearChart itself). "all" — the public-profile Stats tab —
   *  renders everything in one piece, title included. */
  section?: "all" | "summary" | "years";
  // The cross-type "all books" table. On by default (the public-profile Stats
  // tab keeps its own copy); pass false where a Rankings list already shows it.
  showRanking?: boolean;
}) {
  const { totals, by_type, tier_distribution, per_year, combined_ranking } = data;
  const [typeFilter, setTypeFilter] = useState<"all" | BookKind>("all");

  // The newest two years with reads, for the "this year" tile.
  const [thisYear, lastYear] = useMemo(
    () => [...per_year].sort((a, b) => b.year - a.year),
    [per_year],
  );

  const ranking = useMemo(
    () => (typeFilter === "all" ? combined_ranking : combined_ranking.filter((r) => r.type === typeFilter)),
    [combined_ranking, typeFilter]
  );

  const all = section === "all";
  const summary = all || section === "summary";
  const years = all || section === "years";

  return (
    <div>
      {all && (
      <div className="mb-6">
        <h1 className="font-display text-3xl font-bold leading-tight" style={{ color: "var(--color-ink)" }}>
          Stats
        </h1>
      </div>
      )}

      {summary && (
      <>
      <Highlights data={data} />

      {/* Headline tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <OrderedCards>
          <OptionalCard id="books">
            <StatTile
              label="Books read"
              value={`${totals.total_books}`}
              note={`${totals.fiction_books} fiction · ${totals.nonfiction_books} nonfiction`}
            >
              <SplitBar fiction={totals.fiction_books} nonfiction={totals.nonfiction_books} />
            </StatTile>
          </OptionalCard>
          <OptionalCard id="words">
            <StatTile
              label="Words read"
              value={fmtWords(totals.total_words)}
              note={`${fmtWords(by_type.fiction.total_words)} fiction · ${fmtWords(by_type.nonfiction.total_words)} nonfiction`}
            />
          </OptionalCard>
          <OptionalCard id="year">
            <StatTile
              label={thisYear ? `Read in ${thisYear.year}` : "This year"}
              value={thisYear ? `${thisYear.books}` : "—"}
              note={lastYear ? `${lastYear.books} in ${lastYear.year}` : undefined}
            />
          </OptionalCard>
          <OptionalCard id="avg">
            <StatTile
              label="Avg Total Avg"
              value={totals.avg_total_average != null ? totals.avg_total_average.toFixed(2) : "—"}
            />
          </OptionalCard>
        </OrderedCards>
      </div>

      {/* Each track once: its tier mix, book count and average WA. */}
      <CardGroup ids={["fiction", "nonfiction"]}>
        <SectionHeading>Tiers</SectionHeading>
        <div className="rounded-2xl p-4" style={tileStyle}>
          <OrderedCards>
            <OptionalCard id="fiction">
              <TierBar label="Fiction" counts={tier_distribution.fiction} order={tier_distribution.tier_order} avgWA={by_type.fiction.avg_wa} />
            </OptionalCard>
            <OptionalCard id="nonfiction">
              <TierBar label="Nonfiction" counts={tier_distribution.nonfiction} order={tier_distribution.tier_order} avgWA={by_type.nonfiction.avg_wa} />
            </OptionalCard>
          </OrderedCards>
        </div>
      </CardGroup>
      </>
      )}

      {years && per_year.length > 0 && (
        <>
          <SectionHeading>Books per year</SectionHeading>
          <YearChart rows={per_year} />
        </>
      )}

      {/* Combined cross-type ranking (by WA). Suppressed with
          showRanking={false} where a Rankings list renders the same
          leaderboard; shown standalone e.g. on the public-profile Stats tab. */}
      {showRanking && all && (
        <>
          <div className="mt-8 mb-3">
            <KindTitle
              as="h3"
              className="section-title"
              value={typeFilter}
              onChange={(v) => setTypeFilter(v)}
              options={["all", "fiction", "nonfiction"]}
            >
              Ranked by WA
            </KindTitle>
          </div>
          <SortableTable
            columns={RANK_COLS}
            data={ranking}
            defaultSort={{ key: "wa", dir: "desc" }}
            getRowKey={(r) => `${r.type}:${r.title}`}
          />
        </>
      )}

    </div>
  );
}
