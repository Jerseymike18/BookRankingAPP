"use client";

import { inCardOrder } from "@/lib/page-cards";
import { HideCard, useCards } from "@/components/PageCards";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { isValidElement, Children, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import BookCover, { CoverScore } from "@/components/BookCover";
import { LibraryBookSheet, type SheetBook } from "@/components/BookDetailSheet";
import CountUp from "@/components/CountUp";
import { Podium } from "@/components/Podium";
import ShareLinkButton from "@/components/ShareLinkButton";
import { fetchDeltaLog, fetchDnf, sharePath } from "@/lib/api";
import { reducedMotion } from "@/lib/appearance";
import { CoverTintWash } from "@/lib/cover-tint";
import { dnfIn } from "@/lib/dnf";
import { useReadOnly } from "@/lib/readonly-context";
import { useToday } from "@/lib/use-today";
import { readIn } from "@/lib/reads";
import { tierSpineClass } from "@/lib/tier-tint";
import { MONTH_NAMES, type YearBook } from "@/lib/year-review";
import {
  buildWrapped, daysUntilWrapped, DOORSTOPPER_WORDS, fmtWords, shortDay, TOP_MARK,
  WORDS_PER_MINUTE, wrappedOpen, wrappedYears, type Wrapped,
} from "@/lib/wrapped";
import type { DeltaLogEntry, DnfBook, TimelineRow } from "@/lib/types";

/**
 * READING WRAPPED — a year of reading as a full-screen story, Spotify-Wrapped
 * style: one card per screen, one progress tab per card.
 * A finished year is always open; the current year opens on December 31.
 * Presentation only: every figure is counted, summed or picked by
 * lib/wrapped.ts from values the server already computed.
 */

/** Card hues — palette colours only (the tier spines + sage). */
const HUES = ["sage", "spine-sp", "spine-b", "spine-d", "spine-c", "spine-a"] as const;

export default function WrappedClient({
  library,
  tierTitles,
  timelineRows,
  initialYear,
}: {
  library: YearBook[];
  /** Fiction tier per title, per year — the server's own bands. */
  tierTitles: Record<number, Record<string, string>>;
  timelineRows: TimelineRow[];
  initialYear?: number;
}) {
  const ro = useReadOnly();
  const router = useRouter();
  // The lock is the reader's own calendar: decide it after mount so the server's
  // clock (and time zone) never picks for them.
  const today = useToday();

  const years = useMemo(() => (today ? wrappedYears(library, today) : []), [library, today]);
  const { hidden, editing, order } = useCards();
  const [picked, setPicked] = useState<number | null>(null);
  const year = picked != null && years.includes(picked)
    ? picked
    : initialYear != null && years.includes(initialYear) ? initialYear : years[0] ?? null;

  const [deltas, setDeltas] = useState<DeltaLogEntry[]>([]);
  const [dnf, setDnf] = useState<DnfBook[]>([]);
  useEffect(() => {
    let live = true;
    fetchDeltaLog().then((d) => live && setDeltas(d.entries)).catch(() => {});
    if (!ro) fetchDnf().then((d) => live && setDnf(d)).catch(() => {});
    return () => { live = false; };
  }, [ro]);

  const [sheet, setSheet] = useState<SheetBook | null>(null);

  const w = useMemo(
    () => (year == null ? null : buildWrapped(year, library, {
      tierOf: new Map(Object.entries(tierTitles[year] ?? {})),
      timelineRows,
      deltas,
    })),
    [year, library, tierTitles, timelineRows, deltas],
  );

  if (!today) return <div className="wrapped-boot" aria-busy="true" />;

  const thisYear = today.getFullYear();
  const locked = !wrappedOpen(thisYear, today);
  const soFar = library.filter((b) => readIn(b.book, thisYear)).length;

  const tierOf = (b: YearBook) => (b.kind === "fiction" && year != null ? tierTitles[year]?.[b.book.title] : undefined);
  const fillOf = (b: YearBook) => {
    const cls = tierOf(b) ? tierSpineClass(tierOf(b) as string) : undefined;
    return cls ? `var(--circle-hi-${cls})` : "var(--color-sage)";
  };
  const badge = (b: YearBook) => ({
    background: fillOf(b), color: "var(--color-on-accent)", textShadow: "0 1px 2px rgba(0, 0, 0, 0.3)",
  });
  const open = (b: YearBook) =>
    setSheet({
      kind: b.kind, title: b.book.title, author: b.book.author, wa: b.book.wa, rank: b.book.rank,
      genre: b.book.genre, series: b.book.series, series_number: b.book.series_number,
      words: b.book.words, pages: b.book.pages, year_read: b.book.year_read, components: b.book.components,
      tier: tierOf(b), tierFill: fillOf(b),
    });
  const byTitle = new Map((w?.books ?? []).map((b) => [b.book.title, b]));

  const cards: React.ReactNode[] = [];
  if (locked && soFar > 0 && !hidden.includes("countdown")) {
    cards.push(
      <Card key="countdown" kicker={`${thisYear} is still being written`} style={hue("spine-sp")}>
        <p className="wrapped-big"><CountUp text={String(daysUntilWrapped(today))} /></p>
        <p className="wrapped-lede">
          {daysUntilWrapped(today) === 1 ? "day" : "days"} until your {thisYear} Wrapped opens on December 31.
          {" "}{soFar} {soFar === 1 ? "book" : "books"} so far — keep going.
          {w && w.books.length > 0 ? ` Until then, here's ${w.year}.` : ""}
        </p>
      </Card>,
    );
  }
  if (w && w.books.length > 0) {
    cards.push(...slides({ w, open, badge, fillOf, byTitle, dnf: dnfIn(dnf, w.year).length }, hidden));
  } else if (!(locked && soFar > 0)) {
    cards.push(
      <Card key="empty" kicker="Reading Wrapped" style={hue("sage")}>
        <p className="wrapped-head">{locked ? "Your first Wrapped opens December 31." : "Nothing to wrap yet."}</p>
        <p className="wrapped-lede">Rate the books you finish with the year you read them, and each year gets its own Wrapped.</p>
        <Link href="/add-book" className="wrapped-cta mt-6">Add a book</Link>
      </Card>,
    );
  }

  const allHidden = !cards.length;
  if (allHidden) {
    cards.push(<Card key="hidden" kicker="Reading Wrapped" style={hue("sage")}>
      <p className="wrapped-lede">All available cards are hidden. Choose Cards above to bring them back.</p>
    </Card>);
  }

  // Wrapped is the story and nothing else: closing it (× / Esc / past the
  // last card) goes back to wherever the reader came from.
  const close = () => {
    if (window.history.length > 1) router.back();
    else router.push("/");
  };

  return (
    <>
      <div className="wrapped-boot" aria-hidden="true" />
      <Story
        key={JSON.stringify([year, hidden, order])}
        label={year != null ? String(year) : null}
        years={years}
        year={year}
        onPickYear={setPicked}
        hold={editing || sheet != null}
        onClose={close}
      >
        {inCardOrder(cards, order, item => isValidElement(item) ? String(item.key) : "")}
      </Story>
      {sheet && <LibraryBookSheet book={sheet} onClose={() => setSheet(null)} />}
    </>
  );
}

/* ── The cards ─────────────────────────────────────────────────────────────── */

type Open = (b: YearBook) => void;
type BadgeStyle = (b: YearBook) => React.CSSProperties;

type SlideProps = {
  w: Wrapped; open: Open; badge: BadgeStyle; fillOf: (b: YearBook) => string;
  byTitle: Map<string, YearBook>; dnf: number;
};

/** Every card of the year, in order — one full-screen story card each. */
function slides(p: SlideProps, hidden: string[]): React.ReactNode[] {
  // slideTree returns ONE fragment; its children are the cards (falsy ones dropped).
  const tree = slideTree(p) as React.ReactElement<{ children: React.ReactNode }>;
  const visible: React.ReactNode[] = [];
  Children.forEach(tree.props.children, child => {
    if (isValidElement(child) && !hidden.includes(String(child.key))) visible.push(child);
  });
  return visible;
}

function slideTree({ w, open, badge, fillOf, byTitle, dnf }: SlideProps) {
  const n = w.books.length;
  let k = 0;
  const next = () => hue(HUES[k++ % HUES.length]);
  const tierTotal = w.tiers.reduce((s, t) => s + t.count, 0);
  const maxMonth = Math.max(1, ...w.months);
  const maxGenre = Math.max(1, ...w.genres.map((g) => g.count));
  const ring = (b: YearBook, cls = "w-full") => (
    <CoverScore title={b.book.title} author={b.book.author} score={b.book.wa.toFixed(2)} badgeStyle={badge(b)} className={cls} />
  );
  const championGrid = (winners: Wrapped["champions"]) => (
          <div className="wrapped-champs">
            {winners.map((c) => (
              <button key={c.category} type="button" className="wrapped-champ book-tap" onClick={() => open(c.b)}>
                <span className="wrapped-mini">{c.category}</span>
                <BookCover title={c.b.book.title} author={c.b.book.author} className="w-full" />
                <span className="text-xs font-semibold leading-snug line-clamp-2" style={{ color: "var(--color-ink)" }}>{c.b.book.title}</span>
                <span className="text-xs tabular-nums" style={{ color: "var(--color-muted)" }}>{c.score.toFixed(2)}</span>
              </button>
            ))}
          </div>
  );
  const bookBtn = (b: YearBook, label?: string) => (
    <button type="button" className="wrapped-book book-tap" onClick={() => open(b)} aria-label={`${b.book.title}, details`}>
      <CoverTintWash title={b.book.title} author={b.book.author} under />
      {ring(b, "w-12 shrink-0")}
      <span className="min-w-0 text-left">
        {label && <span className="wrapped-mini">{label}</span>}
        <span className="block font-display font-semibold leading-snug line-clamp-2" style={{ color: "var(--color-ink)" }}>{b.book.title}</span>
        <span className="block text-xs truncate" style={{ color: "var(--color-muted)" }}>{b.book.author}</span>
      </span>
    </button>
  );

  return (
    <>
      {/* 1 — The year */}
      <Card key="year" style={next()} kicker={`${w.year} in books`}>
        <p className="wrapped-big"><CountUp text={String(n)} /></p>
        <p className="wrapped-lede">
          {n === 1 ? "book" : "books"} read
          {w.nonfiction > 0 ? ` — ${w.fiction} fiction, ${w.nonfiction} nonfiction` : ""}.
          {w.rereads > 0 && ` ${w.rereads} of them ${w.rereads === 1 ? "a reread" : "rereads"}.`}
          {" "}That&rsquo;s {n > 52 ? `more than one a week` : `one every ${Math.round(365 / n)} days`}.
        </p>
        <div className="wrapped-fan" aria-hidden="true">
          {w.books.slice(0, 9).map((b) => (
            <BookCover key={b.kind + ":" + b.book.title} title={b.book.title} author={b.book.author} className="wrapped-fan-cover" />
          ))}
        </div>
      </Card>

      {/* 2 — Volume */}
      {w.words != null && (
        <Card key="volume" style={next()} kicker="The sheer volume">
          <p className="wrapped-big"><CountUp text={fmtWords(w.words)} /></p>
          <p className="wrapped-lede">words read. That&rsquo;s {w.lotr!.toFixed(w.lotr! >= 10 ? 0 : 1)} trips through <em>The Lord of the Rings</em>.</p>
          <Facts items={[
            w.pages != null && [w.pages.toLocaleString(), w.pagesCounted < n ? `pages (${w.pagesCounted} of ${n} books counted)` : "pages"],
            w.hours != null && [Math.round(w.hours).toLocaleString(), `hours of reading — ${(w.hours / 24).toFixed(1)} days nonstop, at ${WORDS_PER_MINUTE} words a minute`],
            w.wordsPerDay != null && [Math.round(w.wordsPerDay).toLocaleString(), "words a day, every day of the year"],
          ]} />
        </Card>
      )}

      {w.words == null && w.pages != null && (
        <Card key="volume" style={next()} kicker="Pages read">
          <p className="wrapped-big"><CountUp text={w.pages.toLocaleString()} /></p>
          <p className="wrapped-lede">pages across {w.pagesCounted} {w.pagesCounted === 1 ? "book" : "books"}.</p>
          {w.pagesCounted < n && <p className="wrapped-sub">Page counts available for {w.pagesCounted} of {n} books.</p>}
        </Card>
      )}

      {/* 3 — Against last year */}
      {w.prev && (
        <Card key="compare" style={next()} kicker={`${w.year} vs ${w.prev.year}`}>
          <p className="wrapped-head">{compareLine(n, w.prev.books, "book")}</p>
          <Facts items={[
            [`${signed(n - w.prev.books, 0)}`, `books (${w.prev.books} → ${n})`],
            w.words != null && w.prev.words != null && [`${signed((w.words - w.prev.words) / w.prev.words * 100, 0)}%`, `words (${fmtWords(w.prev.words)} → ${fmtWords(w.words)})`],
            w.avgWa != null && w.prev.avgWa != null && [signed(w.avgWa - w.prev.avgWa, 2), `average fiction WA (${w.prev.avgWa.toFixed(2)} → ${w.avgWa.toFixed(2)})`],
          ]} />
          {w.shifts.length > 0 && (
            <>
              <p className="wrapped-sub mt-5">Your taste moved most on <strong>{w.shifts[0].category}</strong>.</p>
              <ul className="wrapped-shifts">
                {w.shifts.map((s) => (
                  <li key={s.category}>
                    <span>{s.category}</span>
                    <span className="tabular-nums">{s.then.toFixed(2)} → {s.now.toFixed(2)}</span>
                    <strong className="tabular-nums" style={{ color: s.delta >= 0 ? "var(--color-sage)" : "var(--color-danger)" }}>{signed(s.delta, 2)}</strong>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      )}

      {/* 4 — Month by month */}
      {w.months.some(Boolean) && (
        <Card key="month" style={next()} kicker="Month by month">
          {w.busiestMonth && (
            <p className="wrapped-head">
              {MONTH_NAMES[w.busiestMonth - 1]} was your month: {w.months[w.busiestMonth - 1]} books,
              {" "}{fmtWords(w.monthWords[w.busiestMonth - 1])} words.
            </p>
          )}
          <div className="wrapped-months chart-months" role="img"
            aria-label={w.months.map((m, i) => MONTH_NAMES[i] + " " + m).join(", ")}>
            {w.months.map((m, i) => (
              <div key={i} className="wrapped-month">
                <span className="wrapped-month-n" style={{ opacity: m ? 1 : 0 }}>{m}</span>
                <span className="wrapped-month-track">
                  <span className="wrapped-month-bar" style={{ height: `${(m / maxMonth) * 100}%`, minHeight: m ? 4 : 0, opacity: i + 1 === w.busiestMonth ? 1 : 0.55 }} />
                </span>
                <span className="wrapped-month-l">{MONTH_NAMES[i].slice(0, 1)}</span>
              </div>
            ))}
          </div>
          <Facts items={[
            w.quietestMonth && [MONTH_NAMES[w.quietestMonth - 1], `your quietest month (${w.months[w.quietestMonth - 1]} ${w.months[w.quietestMonth - 1] === 1 ? "book" : "books"})`],
            w.monthStreak >= 2 && [`${w.monthStreak}`, w.monthStreak === 12 ? "months in a row with a finished book — all twelve" : "months in a row with a finished book"],
          ]} />
          {(w.first || w.last) && (
            <div className="grid sm:grid-cols-2 gap-2 mt-4">
              {w.first && bookBtn(w.first, "First of the year")}
              {w.last && bookBtn(w.last, "Last of the year")}
            </div>
          )}
        </Card>
      )}

      {/* 5 — Pace */}
      {w.timed.length >= 3 && w.avgDays != null && (
        <Card key="pace" style={next()} kicker="Your reading rhythm">
          <p className="wrapped-big"><CountUp text={w.avgDays.toFixed(1)} /></p>
          <p className="wrapped-lede">days a book, on average{w.timed.length < n ? ` (${w.timed.length} books with exact dates)` : ""}.</p>
          <Facts items={[
            w.daysWithBook != null && [`${w.daysWithBook}`, `days with a book open — ${Math.round((w.daysWithBook / 365) * 100)}% of the year`],
            w.longestStreak != null && w.longestStreak >= 7 && [`${w.longestStreak}`, "days in a row with a book open, your longest run"],
            w.longestBreak != null && w.longestBreak >= 1 && [`${w.longestBreak}`, `days, your longest break between books`],
            w.mostAtOnce != null && w.mostAtOnce >= 2 && [`${w.mostAtOnce}`, "books open at once, at the busiest"],
            w.weekday && [w.weekday.key, `your favourite day to finish a book (${w.weekday.count} of them)`],
            w.bestDay && [shortDay(w.bestDay.date), `you finished ${w.bestDay.books.length} books in one day: ${w.bestDay.books.map((b) => b.book.title).join(", ")}`],
          ]} />
          <div className="grid sm:grid-cols-2 gap-2 mt-4">
            {w.fastest && bookBtn(w.fastest.b, `Fastest · ${days(w.fastest.days)}`)}
            {w.quickestPace && w.quickestPace.wordsPerDay != null && bookBtn(w.quickestPace.b, `Most words a day · ${fmtWords(w.quickestPace.wordsPerDay)}`)}
            {w.slowest && w.slowest !== w.fastest && bookBtn(w.slowest.b, `The long haul · ${days(w.slowest.days)}`)}
          </div>
        </Card>
      )}

      {/* 6 — Genres */}
      {w.genres.length > 0 && (
        <Card key="genres" style={next()} kicker="What you reached for">
          <p className="wrapped-head">
            {w.genres[0].key} — {Math.round((w.topGenreShare ?? 0) * 100)}% of everything you read.
          </p>
          <ul className="wrapped-bars">
            {w.genres.slice(0, 6).map((g, i) => (
              <li key={g.key}>
                <span className="truncate">{g.key}</span>
                <span className="tabular-nums font-semibold">{g.count}</span>
                <span className="wrapped-bar"><span style={{ width: `${(g.count / maxGenre) * 100}%`, background: `var(--genre-${(i % 6) + 1})` }} /></span>
              </li>
            ))}
          </ul>
          <Facts items={[
            [`${w.genres.length}`, w.genres.length === 1 ? "genre" : "different genres"],
            w.newGenres.length > 0 && [`${w.newGenres.length}`, `new to you: ${w.newGenres.join(", ")}`],
          ]} />
        </Card>
      )}

      {/* 7 — Authors */}
      {w.authors.length > 0 && (
        <Card key="authors" style={next()} kicker="Who you spent the year with">
          <p className="wrapped-head">{w.authors[0].key}</p>
          <p className="wrapped-lede">
            {w.authors[0].count} {w.authors[0].count === 1 ? "book" : "books"}
            {w.authorWords[0]?.key === w.authors[0].key ? ` and ${fmtWords(w.authorWords[0].count)} words` : ""} — your most-read author.
          </p>
          <Facts items={[
            w.authorWords[0] && w.authorWords[0].key !== w.authors[0].key && [fmtWords(w.authorWords[0].count), `words by ${w.authorWords[0].key}, the most of anyone`],
            w.authorOfYear && w.authorOfYear.author !== w.authors[0].key && [w.authorOfYear.avg.toFixed(2), `average WA for ${w.authorOfYear.author} across ${w.authorOfYear.books} books — your best-rated author`],
            w.authorOfYear && w.authorOfYear.author === w.authors[0].key && [w.authorOfYear.avg.toFixed(2), `their average WA — your best-rated author too`],
            [`${w.authors.length}`, "different authors"],
            !w.firstYear && w.newAuthors > 0 && [`${w.newAuthors}`, `of them new to you`],
          ]} />
          {w.authors.length > 1 && (
            <ol className="wrapped-rank">
              {w.authors.slice(1, 5).map((a, i) => (
                <li key={a.key}><span className="rank-num">{i + 2}</span><span className="truncate">{a.key}</span><span className="tabular-nums">{a.count}</span></li>
              ))}
            </ol>
          )}
        </Card>
      )}

      {/* 8 — Series */}
      {w.seriesBooks > 0 && (
        <Card key="series" style={next()} kicker="Series life">
          <p className="wrapped-big"><CountUp text={`${Math.round((w.seriesBooks / n) * 100)}%`} /></p>
          <p className="wrapped-lede">of your books were part of a series — {w.seriesTouched.length} {w.seriesTouched.length === 1 ? "series" : "different series"}{w.seriesStarted.length ? `, ${w.seriesStarted.length} of them started this year` : ""}.</p>
          {w.binge && (
            <>
              <p className="wrapped-sub mt-4">Biggest binge: <strong>{w.binge.books.length} {w.binge.series} books</strong> back to back.</p>
              <div className="wrapped-strip">
                {w.binge.books.map((b) => (
                  <button key={b.kind + ":" + b.book.title} type="button" className="book-tap" onClick={() => open(b)} aria-label={`${b.book.title}, details`}>
                    {ring(b, "w-14")}
                  </button>
                ))}
              </div>
            </>
          )}
        </Card>
      )}

      {/* 9 — Length */}
      {w.longest && (
        <Card key="length" style={next()} kicker="Big books, small books">
          <Facts items={[
            w.doorstoppers.length > 0 && [`${w.doorstoppers.length}`, `doorstoppers over ${DOORSTOPPER_WORDS / 1000}k words`],
            w.lengthLove != null && [w.lengthLove.toFixed(2), lengthLoveLine(w.lengthLove)],
          ]} />
          <div className="grid sm:grid-cols-2 gap-2 mt-4">
            {bookBtn(w.longest, `Longest · ${fmtWords(w.longest.book.words ?? 0)} words`)}
            {w.shortest && w.shortest !== w.longest && bookBtn(w.shortest, `Shortest · ${fmtWords(w.shortest.book.words ?? 0)} words`)}
          </div>
        </Card>
      )}

      {/* 10 — Tiers */}
      {tierTotal > 0 && (
        <Card key="tiers" style={next()} kicker="How it all ranked">
          <p className="wrapped-head">
            {(() => {
              const top = w.tiers.filter((t) => ["S+", "S", "A"].includes(t.key)).reduce((s, t) => s + t.count, 0);
              return `${top} of ${tierTotal} fiction books made A or better.`;
            })()}
          </p>
          <div className="flex h-5 rounded-full overflow-hidden gap-px mt-4" style={{ background: "var(--color-surface-2)" }}>
            {w.tiers.map((t) => (
              <span key={t.key} title={`${t.key}: ${t.count}`}
                style={{ width: `${(t.count / tierTotal) * 100}%`, background: `var(--color-${tierSpineClass(t.key) ?? "faint"})` }} />
            ))}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-sm tabular-nums" style={{ color: "var(--color-muted)" }}>
            {w.tiers.map((t) => (
              <span key={t.key} className="inline-flex items-center gap-1.5">
                <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: `var(--color-${tierSpineClass(t.key) ?? "faint"})` }} />
                <strong style={{ color: "var(--color-ink)" }}>{t.key}</strong> {t.count}
              </span>
            ))}
          </div>
        </Card>
      )}

      {/* 11 — Category champions */}
      {w.champions.length > 0 && (
        <Card key="champions" style={next()} kicker="Fiction category champions">
          <p className="wrapped-head">The best of the year, one category at a time.</p>
          {championGrid(w.champions)}
          {w.topMarks > 0 && (
            <Facts items={[
              [`${w.topMarks}`, `single scores of ${TOP_MARK} or higher, across all 14 components`],
              w.mostTopMarks && [`${w.mostTopMarks.count}`, `of them for ${w.mostTopMarks.b.book.title}, the most of any book`],
            ]} />
          )}
        </Card>
      )}

      {w.nonfictionChampions.length > 0 && (
        <Card key="nonfiction-champions" style={next()} kicker="Nonfiction category champions">
          <p className="wrapped-head">Your highest nonfiction scores by category.</p>
          {championGrid(w.nonfictionChampions)}
        </Card>
      )}

      {/* 12 — Predictions */}
      {w.predicted > 0 && (
        <Card key="predictions" style={next()} kicker="Did the ledger know you?">
          <p className="wrapped-big"><CountUp text={`${Math.round((w.close / w.predicted) * 100)}%`} /></p>
          <p className="wrapped-lede">of the {w.predicted} predicted books landed within half a point of your rating.</p>
          <Facts items={[
            w.mae != null && [w.mae.toFixed(2), "points off, on average"],
            [`${w.beat}`, `finished above the prediction, ${w.predicted - w.beat} at or below`],
          ]} />
          <div className="grid sm:grid-cols-2 gap-2 mt-4">
            {w.surprise && <PredictionRow label="Pleasant surprise" entry={w.surprise} book={byTitle.get(w.surprise.title)} open={open} />}
            {w.letdown && <PredictionRow label="Biggest letdown" entry={w.letdown} book={byTitle.get(w.letdown.title)} open={open} />}
            {w.closest && <PredictionRow label="Called it" entry={w.closest} book={byTitle.get(w.closest.title)} open={open} />}
          </div>
        </Card>
      )}

      {/* 13 — The one that didn't land */}
      {w.lowest && (
        <Card key="lowest" style={next()} kicker="The one that didn't land">
          {bookBtn(w.lowest, `${w.lowest.book.wa.toFixed(2)} · your lowest of ${w.year}`)}
          {dnf > 0 && (
            <p className="wrapped-sub mt-3">
              And {dnf} {dnf === 1 ? "book" : "books"} you <Link href="/dnf" className="underline">didn&rsquo;t finish</Link>.
            </p>
          )}
        </Card>
      )}

      {/* 14 — Top five */}
      {w.top.length >= 3 && (
        <Card key="top" style={next()} kicker={`Your top ${Math.min(5, w.top.length)}`}>
          <Podium entries={w.top.slice(0, 3).map((b) => ({
            key: b.book.title, title: b.book.title, author: b.book.author,
            score: b.book.wa.toFixed(2), fill: fillOf(b), onSelect: () => open(b),
          }))} />
          <div className="flex flex-col gap-2">
            {w.top.slice(3).map((b, i) => <div key={b.kind + ":" + b.book.title}>{bookBtn(b, `#${i + 4}`)}</div>)}
          </div>
        </Card>
      )}

      {/* 15 — Book of the year */}
      {w.bookOfYear && (
        <Card key="best" style={next()} kicker={`Your book of ${w.year}`} className="wrapped-finale">
          <button type="button" className="book-tap wrapped-hero-cover" onClick={() => open(w.bookOfYear!)} aria-label={`${w.bookOfYear.book.title}, details`}>
            {ring(w.bookOfYear)}
          </button>
          <p className="wrapped-head text-center mt-4">{w.bookOfYear.book.title}</p>
          <p className="wrapped-lede text-center">{w.bookOfYear.book.author} · {w.bookOfYear.book.genre}</p>
        </Card>
      )}

      {/* 16 — Reader type */}
      {w.badges.length > 0 && (
        <Card key="type" style={next()} kicker={`You, in ${w.year}`}>
          <p className="wrapped-big wrapped-title">{w.badges[0].title}</p>
          <p className="wrapped-lede">{w.badges[0].line}.</p>
          {w.badges.length > 1 && (
            <ul className="wrapped-badges">
              {w.badges.slice(1, 5).map((b) => (
                <li key={b.id}><strong>{b.title}</strong><span>{b.line}</span></li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {/* 17 — Summary */}
      <Card key="summary" style={next()} kicker={`${w.year}, wrapped`}>
        <div className="wrapped-summary">
          <div><span>Books</span><strong>{n}</strong></div>
          {w.words != null && <div><span>Words</span><strong>{fmtWords(w.words)}</strong></div>}
          {w.hours != null && <div><span>Hours</span><strong>{Math.round(w.hours).toLocaleString()}</strong></div>}
          {w.genres[0] && <div><span>Top genre</span><strong>{w.genres[0].key}</strong></div>}
          {w.authors[0] && <div><span>Top author</span><strong>{w.authors[0].key}</strong></div>}
          {w.bookOfYear && <div><span>Book of the year</span><strong>{w.bookOfYear.book.title}</strong></div>}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-5">
          <ShareLinkButton path={(h) => sharePath.year(h, w.year)} title={`My ${w.year} in books`} label={`Share ${w.year}`} />
          <Link href={`/year-in-review?year=${w.year}`} className="text-sm" style={{ color: "var(--color-muted)" }}>Every book in Reading History →</Link>
        </div>
      </Card>
    </>
  );
}

function Card({ kicker, style, className = "", children }: {
  kicker: string; style: React.CSSProperties; className?: string; children: React.ReactNode;
}) {
  return (
    <section className={`wrapped-card ${className}`} style={style}>
      <div className="wrapped-card-body">
        <p className="wrapped-kicker">{kicker}</p>
        {children}
      </div>
    </section>
  );
}

/** How long a card stays up before the story moves on by itself. */
const SLIDE_MS = 8000;

/**
 * THE STORY — Spotify-Wrapped style: the cards one at a time, full screen,
 * over the whole app. Tap the right of the screen (or →, Space) for the next
 * card, the left (or ←) to go back; swipe left / right does the same; press
 * and hold to pause; Esc or × closes.
 * Each card moves on by itself after SLIDE_MS, unless the reader asked for
 * reduced motion. Portalled to <body> so it sits over the tab bar.
 */
function Story({ label, years, year, onPickYear, hold, onClose, children }: {
  /** The year shown ("2025"), or null when there is no open year. */
  label: string | null;
  /** Every open year, newest first — chips in the top bar when there are two or more. */
  years: number[];
  year: number | null;
  onPickYear: (y: number) => void;
  /** Something is open over the story (a book sheet): pause and ignore keys. */
  hold: boolean;
  onClose: () => void;
  children: React.ReactNode[];
}) {
  const { edit } = useCards();
  const items = children;
  const n = items.length;
  const [i, setI] = useState(0);
  const [held, setHeld] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [still] = useState(() => reducedMotion());
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const down = useRef<{ t: number; x: number; y: number; onControl: boolean; drag: boolean } | null>(null);
  const swipedAt = useRef(0);
  const [dir, setDir] = useState<"next" | "prev" | null>(null);
  const paused = hold || held || hidden || still || (isValidElement(items[i]) && items[i].key === "hidden");

  const next = () => {
    if (i + 1 >= n) { onClose(); return; }
    setDir("next");
    setI(i + 1);
  };
  const prev = () => {
    if (i === 0) return;
    setDir("prev");
    setI(i - 1);
  };
  const nav = useRef({ next, prev, onClose });
  useLayoutEffect(() => { nav.current = { next, prev, onClose }; });

  // Auto-advance — never off the last card (that waits for the reader).
  useEffect(() => {
    if (paused || i + 1 >= n) return;
    const t = window.setTimeout(() => nav.current.next(), SLIDE_MS);
    return () => window.clearTimeout(t);
  }, [i, n, paused]);

  // Keys, page visibility, scroll lock, focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (hold) return;
      if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); nav.current.next(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); nav.current.prev(); }
      else if (e.key === "Escape") nav.current.onClose();
    };
    const onVis = () => setHidden(document.hidden);
    window.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [hold]);
  useEffect(() => {
    const html = document.documentElement;
    const before = html.style.overflow;
    html.style.overflow = "hidden";
    root.current?.focus();
    return () => { html.style.overflow = before; };
  }, []);

  // Gestures. Swipe left / right moves between cards (the card follows the
  // finger, and springs back on a short drag). Press and hold pauses. A quick
  // tap moves on (right two-thirds of the screen) or back (left third).
  // Buttons and links on a card keep their own taps, but a swipe that starts
  // on one still swipes (and its click is swallowed).
  const SWIPE_PX = 60;
  const interactive = (t: EventTarget | null) =>
    t instanceof Element && !!t.closest("button, a, input, [role='button']");
  const settle = () => {
    const el = stage.current;
    if (!el) return;
    el.classList.add("is-settling");
    el.style.transform = "";
    el.style.opacity = "";
    window.setTimeout(() => el.classList.remove("is-settling"), 220);
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.target instanceof Element && e.target.closest(".wrapped-strip")) return;
    const onControl = interactive(e.target);
    down.current = { t: performance.now(), x: e.clientX, y: e.clientY, onControl, drag: false };
    if (!onControl) setHeld(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = down.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.drag) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      d.drag = true;
      setHeld(true);
      try { root.current?.setPointerCapture(e.pointerId); } catch { /* already released */ }
    }
    const el = stage.current;
    if (!el) return;
    // Before the first card it only gives a little (swiping on from the last closes).
    const atEdge = dx > 0 && i === 0;
    const x = atEdge ? dx * 0.25 : dx;
    el.style.transform = `translateX(${x}px)`;
    el.style.opacity = String(1 - Math.min(0.5, Math.abs(x) / window.innerWidth));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = down.current;
    down.current = null;
    setHeld(false);
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (d.drag) {
      swipedAt.current = performance.now();
      if (dx <= -SWIPE_PX) next();
      else if (dx >= SWIPE_PX && i > 0) prev();
      else settle();
      return;
    }
    if (d.onControl || performance.now() - d.t > 300 || Math.abs(dx) > 10 || Math.abs(dy) > 10) return;
    if (d.x < window.innerWidth / 3) prev(); else next();
  };
  const onPointerCancel = () => {
    if (down.current?.drag) settle();
    down.current = null;
    setHeld(false);
  };

  return createPortal(
    <div
      ref={root}
      tabIndex={-1}
      className="wrapped-story"
      role="dialog"
      aria-modal="true"
      aria-label={`Your ${label ?? ""} Wrapped, card ${i + 1} of ${n}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onClickCapture={(e) => {
        if (performance.now() - swipedAt.current < 400) { e.preventDefault(); e.stopPropagation(); }
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div key={i} ref={stage} className={`wrapped-story-stage${dir ? ` from-${dir}` : ""}`}>{items[i]}</div>
      <div className="wrapped-story-top">
        <div className="wrapped-story-progress" role="tablist" aria-label="Cards">
          {items.map((_, k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={k === i}
              aria-label={`Card ${k + 1} of ${n}`}
              className={k < i ? "is-done" : k === i ? "is-now" : ""}
              onClick={() => { if (k !== i) { setDir(k > i ? "next" : "prev"); setI(k); } }}
            >
              <span className="wrapped-story-seg"><span
                key={k === i ? `now-${i}` : k}
                style={k === i ? {
                  animationDuration: `${SLIDE_MS}ms`,
                  animationPlayState: paused && !still ? "paused" : "running",
                  ...(still ? { animation: "none", width: "100%" } : {}),
                } : undefined}
              /></span>
            </button>
          ))}
        </div>
        <div className="wrapped-story-bar">
          <span className="wrapped-story-years">
            <span>Reading Wrapped{years.length <= 1 && label ? ` · ${label}` : ""}</span>
            {edit && <button type="button" aria-label="Customize cards" onClick={edit}>Cards</button>}
            {isValidElement(items[i]) && <HideCard key={items[i].key} id={String(items[i].key)} />}
            {years.length > 1 && years.map((y) => (
              <button key={y} type="button" className={y === year ? "is-on" : ""} aria-pressed={y === year}
                onClick={() => y !== year && onPickYear(y)}>{y}</button>
            ))}
          </span>
          <button type="button" className="wrapped-story-close" onClick={onClose} aria-label="Close Wrapped">✕</button>
        </div>
      </div>
      {i > 0 && (
        <button type="button" className="wrapped-story-arrow is-prev" onClick={prev} aria-label="Previous card">‹</button>
      )}
      <button type="button" className="wrapped-story-arrow is-next" onClick={next}
        aria-label={i + 1 >= n ? "Finish" : "Next card"}>›</button>
    </div>,
    document.body,
  );
}

/** Big-number fact rows; falsy entries are skipped. */
function Facts({ items }: { items: (readonly [string, string] | false | null | undefined | 0 | "")[] }) {
  const shown = items.filter((x): x is readonly [string, string] => !!x);
  if (!shown.length) return null;
  return (
    <dl className="wrapped-facts">
      {shown.map(([v, l]) => (
        <div key={l}><dt className="tabular-nums">{v}</dt><dd>{l}</dd></div>
      ))}
    </dl>
  );
}

function PredictionRow({ label, entry, book, open }: {
  label: string; entry: DeltaLogEntry; book?: YearBook; open: Open;
}) {
  const pred = entry.pred_wa as number, act = entry.act_wa as number, gap = act - pred;
  return (
    <button type="button" disabled={!book} onClick={() => book && open(book)} className="wrapped-book book-tap">
      <CoverTintWash title={entry.title} author={book?.book.author ?? ""} under />
      <BookCover title={entry.title} author={book?.book.author ?? ""} className="w-12 shrink-0" />
      <span className="min-w-0 text-left">
        <span className="wrapped-mini">{label}</span>
        <span className="block font-display font-semibold leading-snug line-clamp-2" style={{ color: "var(--color-ink)" }}>{entry.title}</span>
        <span className="block text-xs tabular-nums" style={{ color: "var(--color-muted)" }}>
          {pred.toFixed(2)} → {act.toFixed(2)}{" "}
          <strong style={{ color: gap >= 0 ? "var(--color-sage)" : "var(--color-danger)" }}>{signed(gap, 2)}</strong>
        </span>
      </span>
    </button>
  );
}

/* ── Helpers ───────────────────────────────────────────────────────────────── */

function hue(h: (typeof HUES)[number]): React.CSSProperties {
  return { ["--w-hue" as string]: `var(--color-${h})` };
}

function signed(x: number, dp: number): string {
  const s = Math.abs(x).toFixed(dp);
  return Number(s) === 0 ? s : `${x > 0 ? "+" : "−"}${s}`;
}

function days(n: number): string {
  return `${n} ${n === 1 ? "day" : "days"}`;
}

function compareLine(now: number, then: number, noun: string): string {
  if (now === then) return `Exactly as many ${noun}s as last year.`;
  const pct = Math.round(Math.abs(now - then) / then * 100);
  return now > then ? `${pct}% more ${noun}s than last year.` : `${pct}% fewer ${noun}s than last year.`;
}

function lengthLoveLine(r: number): string {
  if (r >= 0.3) return "the longer the book, the more you liked it (length vs WA correlation)";
  if (r <= -0.3) return "the shorter the book, the more you liked it (length vs WA correlation)";
  return "length made little difference to how much you liked a book (length vs WA correlation)";
}
