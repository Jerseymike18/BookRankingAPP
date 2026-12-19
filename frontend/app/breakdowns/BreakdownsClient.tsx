"use client";

import { readIn, readYears } from "@/lib/reads";
import { useMemo, useState } from "react";
import { CoverScore } from "@/components/BookCover";
import { CoverTintWash } from "@/lib/cover-tint";
import { LibraryBookSheet, type SheetBook } from "@/components/BookDetailSheet";
import { KindTitle, ViewModeButtons, YearBars } from "@/components/Switches";
import { tierSpineClass } from "@/lib/tier-tint";
import { genreHasWorldbuilding, useWorldbuildingGenres, WB_CATEGORY } from "@/lib/worldbuilding";
import {
  asOfLabel,
  categoryChampions,
  genreLeaderboards,
  rankThenAndNow,
} from "@/lib/rank-breakdowns";
import type { Book, BookKind, BooksResponse } from "@/lib/types";
import type { RankingsTiers } from "@/components/views/RankingsView";

type Mode = "genre" | "category" | "then";
const MODES = [
  { id: "genre", label: "By genre" },
  { id: "category", label: "Best in category" },
  { id: "then", label: "Then vs now" },
] as const;

const SHORT = 5;

/**
 * BREAKDOWNS (/breakdowns, under Explore) — three other cuts of the ranked
 * library: a leaderboard per genre, the best books in each category, and where
 * each book ranked when you finished it vs. today. In-page Fiction / Nonfiction
 * toggle (no "All": the tracks' genre weights and categories differ) and a year
 * filter. Presentation only: lib/rank-breakdowns groups and orders the server's
 * scores; nothing is re-scored.
 */
export default function BreakdownsClient({
  fiction,
  nonfiction,
  tiers,
  initialKind,
}: {
  fiction: BooksResponse;
  nonfiction: BooksResponse;
  tiers: RankingsTiers;
  initialKind: BookKind;
}) {
  const [mode, setMode] = useState<Mode>("genre");
  const [kind, setKind] = useState<BookKind>(initialKind);
  const [yearTab, setYearTab] = useState<string>("all");
  const [openKeys, setOpenKeys] = useState<Set<string>>(new Set());
  const [sheet, setSheet] = useState<SheetBook | null>(null);
  const wb = useWorldbuildingGenres();

  const data = kind === "nonfiction" ? nonfiction : fiction;
  const years = useMemo(
    () => [...new Set(data.books.flatMap((b) => readYears(b)))].sort((a, b) => a - b),
    [data.books],
  );
  const year = yearTab === "all" || !years.includes(Number(yearTab)) ? null : Number(yearTab);

  const tierOf = useMemo(() => {
    const src = kind === "fiction" ? tiers.fiction.allData : tiers.nonfiction.allData;
    return new Map(src.books.map((b) => [b.title, b.tier]));
  }, [kind, tiers]);
  const fillOf = (b: Book) => {
    const t = tierOf.get(b.title);
    const cls = t ? tierSpineClass(t) : undefined;
    return cls ? `var(--circle-hi-${cls})` : "var(--color-sage)";
  };
  const badge = (b: Book) => ({
    background: fillOf(b), color: "var(--color-on-accent)", textShadow: "0 1px 2px rgba(0, 0, 0, 0.3)",
  });
  const open = (b: Book) =>
    setSheet({
      kind, title: b.title, author: b.author, wa: b.wa, rank: b.rank, genre: b.genre,
      series: b.series, series_number: b.series_number, words: b.words, pages: b.pages, year_read: b.year_read,
      components: b.components, tier: tierOf.get(b.title), tierFill: fillOf(b),
    });

  const scoped = useMemo(
    () => data.books.filter((b) => year == null || readIn(b, year)),
    [data.books, year],
  );
  const genres = useMemo(() => genreLeaderboards(scoped), [scoped]);
  const champions = useMemo(
    () => categoryChampions(scoped, data.category_order, SHORT, (b, cat) =>
      cat !== WB_CATEGORY || genreHasWorldbuilding(b.genre, wb, kind)),
    [scoped, data.category_order, wb, kind],
  );
  // Then-vs-now always ranks against the WHOLE library (that is what "today"
  // means); the year filter only picks which books are listed.
  const thenNow = useMemo(
    () => rankThenAndNow(data.books).filter((r) => year == null || readIn(r.book, year)),
    [data.books, year],
  );

  const toggle = (k: string) =>
    setOpenKeys((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  const row = (b: Book, rank: number, right: React.ReactNode, key: string) => (
    <li key={key}>
      <button
        type="button"
        onClick={() => open(b)}
        className="app-row relative isolate overflow-hidden w-full rounded-xl flex items-center gap-3 pl-2 pr-3 py-2.5 text-left"
        style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
      >
        <CoverTintWash title={b.title} author={b.author} under />
        <span className={`rank-num${rank <= 3 ? " is-podium" : ""}`}>{rank}</span>
        <CoverScore title={b.title} author={b.author} score={b.wa.toFixed(2)} badgeStyle={badge(b)} />
        <span className="min-w-0 flex-1">
          <span className="block font-display font-semibold text-sm leading-snug line-clamp-2" style={{ color: "var(--color-ink)" }}>
            {b.title}
          </span>
          <span className="block text-xs mt-0.5 truncate" style={{ color: "var(--color-muted)" }}>{b.author}</span>
        </span>
        {right}
      </button>
    </li>
  );
  const more = (k: string, total: number) =>
    total > SHORT && (
      <button type="button" onClick={() => toggle(k)} className="mt-2 text-sm font-semibold" style={{ color: "var(--color-sage)" }}>
        {openKeys.has(k) ? "Show fewer" : `Show all ${total}`}
      </button>
    );
  const groupTitle = (title: string, note: string) => (
    <div className="flex items-baseline justify-between gap-3 mb-2">
      <h3 className="font-display font-semibold text-lg" style={{ color: "var(--color-ink)" }}>{title}</h3>
      <span className="text-xs" style={{ color: "var(--color-muted)" }}>{note}</span>
    </div>
  );
  const side = (main: string, sub?: string) => (
    <span className="text-right shrink-0">
      <span className="block text-sm font-semibold tabular-nums" style={{ color: "var(--color-ink)" }}>{main}</span>
      {sub && <span className="block text-xs tabular-nums" style={{ color: "var(--color-muted)" }}>{sub}</span>}
    </span>
  );

  const empty = (text: string) => <p className="text-sm" style={{ color: "var(--color-muted)" }}>{text}</p>;

  return (
    <div>
      <div className="mb-4">
        <KindTitle
          className="font-display text-3xl font-bold leading-tight"
          style={{ color: "var(--color-ink)" }}
          value={kind}
          onChange={(k) => { setKind(k as BookKind); setOpenKeys(new Set()); }}
          options={["fiction", "nonfiction"]}
          counts={{ fiction: fiction.books.length, nonfiction: nonfiction.books.length }}
        >
          Breakdowns
        </KindTitle>
        <p className="text-sm mt-1" style={{ color: "var(--color-muted)" }}>
          {mode === "genre" && "Each genre ranked on its own, since every genre weighs the categories differently."}
          {mode === "category" && "The top books by each category's average score."}
          {mode === "then" && "Where each book ranked among the books you'd read by the month you finished it, and where it ranks today."}
        </p>
      </div>
      <ViewModeButtons modes={MODES} value={mode} onChange={setMode} ariaLabel="Breakdown" className="mb-4" />
      {years.length > 1 && (
        <YearBars
          years={years.map((y) => ({ id: String(y), label: String(y), count: data.books.filter((b) => readIn(b, y)).length }))}
          value={year == null ? "all" : String(year)}
          onChange={setYearTab}
          all={{ id: "all", label: "All", count: data.books.length }}
          className="mb-6"
        />
      )}

      <p className="chart-note">
        {scoped.length} rated {scoped.length === 1 ? "book" : "books"} across {genres.length} {genres.length === 1 ? "genre" : "genres"} · {year ?? "All years"}
      </p>
      {mode === "genre" && (genres.length === 0 ? empty("No rated books here yet.") : (
        <div className="grid gap-6 md:grid-cols-2">
          {genres.map((g) => {
            const k = `g:${g.genre}`;
            const shown = openKeys.has(k) ? g.books : g.books.slice(0, SHORT);
            return (
              <div key={g.genre}>
                {groupTitle(g.genre, `${g.books.length} book${g.books.length === 1 ? "" : "s"}`)}
                <ul className="flex flex-col gap-1.5">
                  {shown.map((x) => row(x.book, x.rank, null, x.book.title))}
                </ul>
                {more(k, g.books.length)}
              </div>
            );
          })}
        </div>
      ))}

      {mode === "category" && (
        <div className="grid gap-6 md:grid-cols-2">
          {champions.filter((c) => c.books.length > 0).map((c) => (
            <div key={c.category}>
              {groupTitle(c.category, `of ${c.scored} scored`)}
              <ul className="flex flex-col gap-1.5">
                {c.books.map((x) => row(x.book, x.rank, side(x.score.toFixed(2), c.category), x.book.title))}
              </ul>
            </div>
          ))}
          {champions.every((c) => c.books.length === 0) && empty("No scored books here yet.")}
        </div>
      )}

      {mode === "then" && (thenNow.length === 0 ? empty("No books with a year read here yet.") : (
        <div>
          <ul className="flex flex-col gap-1.5">
            {(openKeys.has("then") ? thenNow : thenNow.slice(0, SHORT * 2)).map((r) =>
              row(
                r.book,
                r.now,
                side(`#${r.then} of ${r.thenOf} then`, `${asOfLabel(r.asOf)} · #${r.now} of ${r.nowOf} now`),
                r.book.title,
              ))}
          </ul>
          {thenNow.length > SHORT * 2 && (
            <button type="button" onClick={() => toggle("then")} className="mt-2 text-sm font-semibold" style={{ color: "var(--color-sage)" }}>
              {openKeys.has("then") ? "Show fewer" : `Show all ${thenNow.length}`}
            </button>
          )}
        </div>
      ))}

      {sheet && <LibraryBookSheet book={sheet} onClose={() => setSheet(null)} />}
    </div>
  );
}
