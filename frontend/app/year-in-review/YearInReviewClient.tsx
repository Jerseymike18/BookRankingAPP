"use client";

import { OrderedCards, OptionalCard, useCards } from "@/components/PageCards";
import { pagesLabel } from "@/lib/format";
import ShareLinkButton from "@/components/ShareLinkButton";
import { sharePath } from "@/lib/api";
import { paceLine } from "@/lib/reading-pace";
import DnfYearCount from "@/components/DnfYearCount";
import { readIn } from "@/lib/reads";
import { useEffect, useMemo, useState } from "react";
import BookCover, { CoverScore } from "@/components/BookCover";
import { CoverTintWash } from "@/lib/cover-tint";
import { LibraryBookSheet, type SheetBook } from "@/components/BookDetailSheet";
import { Podium } from "@/components/Podium";
import StatTile from "@/components/StatTile";
import EmptyState from "@/components/EmptyState";
import Link from "next/link";
import { useToday } from "@/lib/use-today";
import { wrappedOpen } from "@/lib/wrapped";
import HistoryControls from "@/components/HistoryControls";
import { useSearchParams } from "next/navigation";
import { historyYear } from "@/lib/reading-history";
import { parseTypeScope, type TypeScope } from "@/lib/scope";
import { useReadOnly } from "@/lib/readonly-context";
import { fetchDeltaLog } from "@/lib/api";
import { tierSpineClass } from "@/lib/tier-tint";
import { buildYearReview, MONTH_NAMES, reviewYears, type YearBook } from "@/lib/year-review";
import type { DeltaLogEntry, TiersResponse, TimelineResponse } from "@/lib/types";

/**
 * YEAR IN REVIEW — one scrolling page per reading year: the headline numbers,
 * every cover best-first, the top five, the S+ books, the tier and genre mix,
 * month by month, and how the predictions fared. Presentation only: every
 * score is the server's (lib/year-review.ts groups and picks; it never
 * re-scores or averages a WA).
 */
export default function YearInReviewClient({
  library,
  tiersByYear,
  timeline,
  initialType = "all",
}: {
  library: YearBook[];
  /** Fiction tiers per year (bands are computed within a year's cohort). */
  tiersByYear: Record<number, TiersResponse>;
  timeline: TimelineResponse;
  initialType?: TypeScope;
}) {
  const years = useMemo(() => reviewYears(library), [library]);
  const { hidden } = useCards();
  const today = useToday();
  const params = useSearchParams();
  const readOnly = useReadOnly();
  const type = parseTypeScope(params.get("type") ?? undefined, initialType);
  const year = historyYear(params.get("year"), years, "review");
  const controls = <HistoryControls view="review" year={year} type={type} years={[...years].reverse().map((y) => ({
    id: String(y), label: String(y), count: library.filter((b) => readIn(b.book, y)).length,
  }))} />;
  const [deltas, setDeltas] = useState<DeltaLogEntry[]>([]);
  const [sheet, setSheet] = useState<SheetBook | null>(null);

  // The delta log is optional here (the prediction section only).
  useEffect(() => {
    let live = true;
    fetchDeltaLog().then((d) => live && setDeltas(d.entries)).catch(() => {});
    return () => { live = false; };
  }, []);

  const r = useMemo(
    () => (year == null ? null : buildYearReview(year, library, timeline.months ?? [], deltas)),
    [year, library, timeline.months, deltas],
  );

  if (year == null || !r) {
    return (
      <div>
        {controls}
        <EmptyState
          title="No reading year yet"
          body="Once your rated books have a year read, each year gets its own review here."
          action={readOnly ? undefined : { label: "Add a book", href: "/add-book" }}
        />
      </div>
    );
  }

  const tiers = tiersByYear[year];
  const tierOf = new Map((tiers?.books ?? []).map((b) => [b.title, b.tier]));
  const fillOf = (b: YearBook) => {
    const t = b.kind === "fiction" ? tierOf.get(b.book.title) : undefined;
    const cls = t ? tierSpineClass(t) : undefined;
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
      tier: b.kind === "fiction" ? tierOf.get(b.book.title) : undefined,
      tierFill: fillOf(b),
    });
  const byTitle = new Map(r.books.map((b) => [b.book.title, b]));
  const yearRow = timeline.rows.find((row) => row.year === year);
  const sPlus = r.books.filter((b) => b.kind === "fiction" && tierOf.get(b.book.title) === "S+");
  const tierTotal = tiers ? Object.values(tiers.tier_counts).reduce((s, n) => s + n, 0) : 0;
  const maxMonth = Math.max(1, ...r.months.map((m) => m?.books ?? 0));
  const maxGenre = Math.max(1, ...r.genres.map((g) => g.count));

  return (
    <div>
      {controls}
      <div className="mb-6">
        <h2 className="section-title">Your {year} in books</h2>
        {today && wrappedOpen(year, today) && (
          <Link className="inline-block py-3 mr-4 font-semibold text-(--color-sage)" href={`/wrapped?year=${year}`}>
            Play {year} Wrapped →
          </Link>
        )}
        <ShareLinkButton path={(h) => sharePath.year(h, year)} title={`My ${year} in books`} label={`Share ${year}`} />
      </div>

      <DnfYearCount year={year} className="-mt-4 mb-6" />

      {/* Headline numbers */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-10 empty:hidden">
        <OrderedCards>
          <OptionalCard id="books">
            <StatTile
              label="Books read"
              value={String(r.books.length)}
              note={`${r.fiction} fiction · ${r.nonfiction} nonfiction`}
            />
          </OptionalCard>
          <OptionalCard id="pages">
            <StatTile
              label="Pages read"
              value={r.pages != null ? r.pages.toLocaleString() : "—"}
              note={r.pages != null && r.pagesCounted < r.books.length
                ? `${r.pagesCounted} of ${r.books.length} books counted`
                : undefined}
            />
          </OptionalCard>
          <OptionalCard id="words">
            <StatTile
              label="Words read"
              value={r.words != null ? fmtWords(r.words) : "—"}
              note={paceLine(library.map((x) => x.book), year) ?? undefined}
            />
          </OptionalCard>
          <OptionalCard id="avg">
            <StatTile
              label="Average WA"
              value={yearRow?.avg_wa != null ? yearRow.avg_wa.toFixed(2) : "—"}
              note="fiction"
            />
          </OptionalCard>
          {/* Phones: the fifth tile takes the full row. */}
          <OptionalCard id="long">
            <div className="col-span-2 lg:col-span-1 grid">
              <StatTile
                label="Longest book"
                value={r.longest?.book.words ? fmtWords(r.longest.book.words) : "—"}
                note={r.longest
                  ? [r.longest.book.title, pagesLabel(r.longest.book.pages)].filter(Boolean).join(" · ")
                  : undefined}
              />
            </div>
          </OptionalCard>
        </OrderedCards>
      </div>

      {/* Every cover */}
      <OrderedCards>
        <OptionalCard id="covers">
          <Section title="Every book, best first" note="Tap a cover for its scores.">
            <div className="review-mosaic">
              {r.books.map((b) => (
                <button
                  key={`${b.kind}:${b.book.title}`}
                  type="button"
                  className="book-tap"
                  title={`${b.book.title} · ${b.book.wa.toFixed(2)}`}
                  aria-label={`${b.book.title}, details`}
                  onClick={() => open(b)}
                >
                  <BookCover title={b.book.title} author={b.book.author} className="w-full" />
                </button>
              ))}
            </div>
          </Section>
        </OptionalCard>

        {/* Top five */}
        {r.top.length >= 3 && (
          <OptionalCard id="top">
            <Section title="Your top five">
              <Podium
                entries={r.top.slice(0, 3).map((b) => ({
                  key: `${b.kind}:${b.book.title}`,
                  title: b.book.title,
                  author: b.book.author,
                  score: b.book.wa.toFixed(2),
                  fill: fillOf(b),
                  onSelect: () => open(b),
                }))}
              />
              {r.top.length > 3 && (
                <ul className="flex flex-col gap-1.5">
                  {r.top.slice(3).map((b, i) => (
                    <li key={b.book.title}>
                      <button
                        type="button"
                        onClick={() => open(b)}
                        className="app-row relative isolate overflow-hidden w-full rounded-xl flex items-center gap-3 pl-2 pr-3 py-2.5 text-left"
                        style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
                      >
                        <CoverTintWash title={b.book.title} author={b.book.author} under />
                        <span className="rank-num">{i + 4}</span>
                        <CoverScore title={b.book.title} author={b.book.author} score={b.book.wa.toFixed(2)} badgeStyle={badge(b)} />
                        <span className="min-w-0 flex-1">
                          <span className="block font-display font-semibold text-sm leading-snug line-clamp-2" style={{ color: "var(--color-ink)" }}>
                            {b.book.title}
                          </span>
                          <span className="block text-xs mt-0.5 truncate" style={{ color: "var(--color-muted)" }}>{b.book.author}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </OptionalCard>
        )}

        {/* S+ */}
        {sPlus.length > 0 && (
          <OptionalCard id="high">
            <Section title={`S+ this year · ${sPlus.length}`} note="Total Average of 9.5 or more — the very top.">
              <div className="detail-shelf">
                {sPlus.map((b) => (
                  <button key={b.book.title} type="button" className="detail-shelf-item book-tap text-left" onClick={() => open(b)}>
                    <CoverScore title={b.book.title} author={b.book.author} score={b.book.wa.toFixed(2)} badgeStyle={badge(b)} className="w-full" />
                    <span className="detail-shelf-title">{b.book.title}</span>
                  </button>
                ))}
              </div>
            </Section>
          </OptionalCard>
        )}
      </OrderedCards>

      <div className="grid md:grid-cols-2 gap-x-6">
        <OrderedCards>
          {/* Tier mix (fiction — tiers are banded within the year's cohort) */}
          {tiers && tierTotal > 0 && (
            <OptionalCard id="tiers">
              <Section title="Tier mix" note="Fiction, banded within the year.">
                <div className="review-card">
                  <div className="flex h-4 rounded-full overflow-hidden gap-px" style={{ background: "var(--color-surface-2)" }}>
                    {tiers.tier_order.filter((t) => tiers.tier_counts[t]).map((t) => (
                      <span
                        key={t}
                        title={`${t}: ${tiers.tier_counts[t]}`}
                        style={{ width: `${(tiers.tier_counts[t] / tierTotal) * 100}%`, background: `var(--color-${tierSpineClass(t) ?? "faint"})` }}
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-xs tabular-nums" style={{ color: "var(--color-muted)" }}>
                    {tiers.tier_order.filter((t) => tiers.tier_counts[t]).map((t) => (
                      <span key={t} className="inline-flex items-center gap-1.5">
                        <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: `var(--color-${tierSpineClass(t) ?? "faint"})` }} />
                        <strong style={{ color: "var(--color-ink)" }}>{t}</strong> {tiers.tier_counts[t]}
                      </span>
                    ))}
                  </div>
                </div>
              </Section>
            </OptionalCard>
          )}

          {/* Genres */}
          {r.genres.length > 0 && (
            <OptionalCard id="genres">
              <Section title="What you read most">
                <ul className="review-card flex flex-col gap-2.5">
                  {r.genres.map((g) => (
                    <li key={g.genre} className="text-sm">
                      <div className="flex justify-between gap-3 mb-1">
                        <span className="truncate" style={{ color: "var(--color-ink)" }}>{g.genre}</span>
                        <span className="tabular-nums font-semibold" style={{ color: "var(--color-muted)" }}>{g.count}</span>
                      </div>
                      <span className="score-tile-meter" aria-hidden="true">
                        <span style={{ width: `${(g.count / maxGenre) * 100}%` }} />
                      </span>
                    </li>
                  ))}
                </ul>
              </Section>
            </OptionalCard>
          )}
        </OrderedCards>
      </div>

      {/* Month by month (fiction timeline: only books with a recorded month) */}
      {r.months.some(Boolean) && (
        <OptionalCard id="month">
          <Section
            title="Month by month"
            note={[
              "Fiction",
              r.busiestMonth && `busiest: ${MONTH_NAMES[r.busiestMonth.month - 1]} (${r.busiestMonth.books} books)`,
              r.bestMonth?.avg_wa != null && `best-rated: ${MONTH_NAMES[r.bestMonth.month - 1]} (avg WA ${r.bestMonth.avg_wa.toFixed(2)})`,
            ].filter(Boolean).join(" · ") || undefined}
          >
            <div className="review-card">
              <div className="chart-anim chart-months flex items-end gap-1.5" role="img"
                aria-label={r.months.map((m, i) => MONTH_NAMES[i] + " " + (m?.books ?? 0)).join(", ")}>
                {r.months.map((m, i) => (
                  <div key={i} className="year-col flex flex-col items-center gap-1 flex-1 h-full justify-end min-w-0">
                    <span className="text-[11px] font-semibold tabular-nums" style={{ color: m ? "var(--color-ink)" : "transparent" }}>
                      {m?.books ?? 0}
                    </span>
                    <div className="flex-1 w-full flex items-end min-h-0">
                      <div
                        className="year-bar w-full rounded-t-md"
                        style={{
                          height: `${((m?.books ?? 0) / maxMonth) * 100}%`,
                          minHeight: m ? 4 : 0,
                          background: m && m === r.busiestMonth ? "var(--color-sage)" : "color-mix(in srgb, var(--color-sage) 55%, var(--color-surface))",
                        }}
                      />
                    </div>
                    <span className="text-xs" style={{ color: "var(--color-muted)" }}>{MONTH_NAMES[i].slice(0, 1)}</span>
                  </div>
                ))}
              </div>
            </div>
          </Section>
        </OptionalCard>
      )}

      {/* Predictions */}
      {r.predicted > 0 && (!hidden.includes("predictions") ||
        (r.surprise && !hidden.includes("surprise")) || (r.letdown && !hidden.includes("letdown"))) && (
          <Section
            title="How the predictions did"
            note={<OptionalCard id="predictions"><span>{`${r.beat} of ${r.predicted} predicted book${r.predicted === 1 ? "" : "s"} finished above the prediction.`}</span></OptionalCard>}
          >
            <div className="grid sm:grid-cols-2 gap-3">
              <OrderedCards>
                <OptionalCard id="surprise">
                  {r.surprise && (
                    <PredictionCard
                      label="Biggest pleasant surprise"
                      entry={r.surprise}
                      book={byTitle.get(r.surprise.title)}
                      onOpen={open}
                    />
                  )}
                </OptionalCard>
                <OptionalCard id="letdown">
                  {r.letdown && (
                    <PredictionCard
                      label="Biggest letdown"
                      entry={r.letdown}
                      book={byTitle.get(r.letdown.title)}
                      onOpen={open}
                    />
                  )}
                </OptionalCard>
              </OrderedCards>
            </div>
          </Section>
      )}

      {sheet && <LibraryBookSheet book={sheet} onClose={() => setSheet(null)} />}
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mb-10">
      <h2 className="section-title">{title}</h2>
      {note && <div className="text-xs mt-1 empty:hidden" style={{ color: "var(--color-faint)" }}>{note}</div>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function PredictionCard({
  label,
  entry,
  book,
  onOpen,
}: {
  label: string;
  entry: DeltaLogEntry;
  book?: YearBook;
  onOpen: (b: YearBook) => void;
}) {
  const pred = entry.pred_wa as number;
  const act = entry.act_wa as number;
  const gap = act - pred;
  return (
    <button
      type="button"
      disabled={!book}
      onClick={() => book && onOpen(book)}
      className="review-card app-row flex items-center gap-4 text-left w-full"
    >
      <CoverTintWash title={entry.title} author={book?.book.author ?? ""} under />
      <BookCover title={entry.title} author={book?.book.author ?? ""} className="w-14 shrink-0" />
      <span className="min-w-0">
        <span className="detail-kicker block">{label}</span>
        <span className="block font-display font-semibold leading-snug line-clamp-2" style={{ color: "var(--color-ink)" }}>{entry.title}</span>
        <span className="block text-sm mt-1 tabular-nums" style={{ color: "var(--color-muted)" }}>
          Predicted {pred.toFixed(2)} → rated {act.toFixed(2)}{" "}
          <strong style={{ color: gap >= 0 ? "var(--color-sage)" : "var(--color-danger)" }}>
            {gap >= 0 ? "+" : "−"}{Math.abs(gap).toFixed(2)}
          </strong>
        </span>
      </span>
    </button>
  );
}

function fmtWords(w: number): string {
  return w >= 1_000_000 ? `${(w / 1_000_000).toFixed(1)}M` : `${Math.round(w / 1000)}k`;
}
