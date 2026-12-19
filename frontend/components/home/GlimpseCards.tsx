"use client";

import Link from "next/link";
import BookCover from "@/components/BookCover";
import Glyph from "@/components/Glyph";
import { OrderedCards, OptionalCard } from "@/components/PageCards";
import StatTile from "@/components/StatTile";
import { useFmtScore } from "@/lib/use-appearance";
import { countDelta } from "@/lib/year-glance";
import type { Glimpses } from "@/lib/home-glimpses";

const card = { background: "var(--color-surface)", boxShadow: "var(--shadow-card)", color: "var(--color-ink)" } as const;
/** The top three's place numbers wear the podium's medal colours. */
const MEDAL = ["var(--color-gold-ink)", "var(--color-silver-ink)", "var(--color-bronze-ink)"];

/**
 * "Across your ledger" — one real figure from each part of the site, each card
 * opening its page: the top three (Rankings), the latest year's count (Stats),
 * personal picks (To-Read), the top series (Series), the average prediction miss
 * (Track Record) and series to continue (To-Read). Shared StatTiles and covers,
 * so nothing here is a new style. The section hides itself when every card is
 * empty or hidden (.glance-slots).
 */
export default function GlimpseCards({ top, year, picks, topSeries, accuracy, continueRows }: Glimpses) {
  const fmt = useFmtScore();
  const delta = year && countDelta(year.books, year.prevBooks, year.year - 1);
  return (
    <section aria-labelledby="ledger-glimpses" className="mb-8 glance-slots">
      <h2 id="ledger-glimpses" className="section-title mb-3">Across your ledger</h2>

      <div className="home-glimpses grid grid-cols-2 gap-3">
        <OrderedCards>
          <OptionalCard id="top">
            {top.length > 0 && (
              <Link href="/rankings" className="block rounded-2xl p-4 no-underline" style={card}>
                <CardHead label="Your top three" />
                <ol className="mt-2 flex flex-col gap-2">
                  {top.map((b, i) => (
                    <li key={`${b.type}:${b.title}`} className="flex items-center gap-3 min-w-0">
                      <span className="w-4 shrink-0 text-center text-xl leading-none font-display font-bold tabular-nums"
                        style={{ color: MEDAL[i] ?? "var(--color-muted)" }}>
                        {b.rank}
                      </span>
                      <BookCover title={b.title} author={b.author} className="w-7 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold truncate">{b.title}</span>
                        <span className="block text-xs truncate" style={{ color: "var(--color-muted)" }}>{b.author}</span>
                      </span>
                      <span className="font-display font-bold tabular-nums"
                        style={{ color: i === 0 ? "var(--color-gold-ink)" : "var(--color-ink)" }}>
                        {b.wa != null ? fmt(b.wa) : "—"}
                      </span>
                    </li>
                  ))}
                </ol>
              </Link>
            )}
          </OptionalCard>

          <OptionalCard id="bet">
            {picks.length > 0 && (
              <Link href="/read-queue?type=fiction" className="block rounded-2xl p-4 no-underline" style={card}>
                <CardHead label="Picked for you · Fiction" />
                <p className="mt-1 text-xs text-(--color-muted)">From To-Read, favoring different authors and the earliest available volume in each series.</p>
                <ul className="mt-3 flex flex-col gap-3">
                  {picks.map(({ title, author, wa, reason, range }) => (
                    <li key={title} className="flex items-center gap-3 min-w-0">
                      <BookCover title={title} author={author} className="w-7 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold wrap-anywhere">{title}</span>
                        <span className="block text-xs truncate text-(--color-muted)">{author}</span>
                        <span className="block mt-1 text-xs wrap-anywhere">{reason}</span>
                        {range && <span className="block mt-1 text-xs text-(--color-muted)">80% prediction range {fmt(range[0])}–{fmt(range[1])}</span>}
                      </span>
                      <span className="font-display font-bold tabular-nums text-(--color-gold-ink)">{fmt(wa)}</span>
                    </li>
                  ))}
                </ul>
              </Link>
            )}
          </OptionalCard>
          <OptionalCard id="year">
            {year && (
              <Link href="/stats" className="block min-w-0 no-underline">
                <StatTile label={`Books in ${year.year}`} value={year.books.toLocaleString()} note={delta?.text ?? "books read"} />
              </Link>
            )}
          </OptionalCard>
          <OptionalCard id="series">
            {topSeries && (
              <Link href="/series" className="block min-w-0 no-underline">
                <StatTile label="Top series" value={fmt(topSeries.score)}
                  note={<span className="block truncate">{topSeries.series} · {topSeries.books} {topSeries.books === 1 ? "book" : "books"}</span>} />
              </Link>
            )}
          </OptionalCard>
          <OptionalCard id="accuracy">
            {accuracy && (
              <Link href="/track-record" className="block min-w-0 no-underline">
                <StatTile label="Average prediction miss" value={accuracy.mae.toFixed(2)}
                  note={accuracy.coverage != null
                    ? `${(accuracy.coverage * 100).toFixed(1)}% inside the 80% range`
                    : `over ${accuracy.books} books`} />
              </Link>
            )}
          </OptionalCard>
          <OptionalCard id="continue">
            {continueRows.length > 0 && (
              <Link href="/read-queue" className="block rounded-2xl p-4 no-underline" style={card}>
                <CardHead label="Continue a series" />
                <ul className="mt-2 flex flex-col gap-2">
                  {continueRows.map((r) => (
                    <li key={r.series} className="flex items-center gap-3 min-w-0">
                      <BookCover title={r.next.title} author={r.next.author} className="w-7 shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold truncate">{r.next.title}</span>
                        <span className="block text-xs truncate" style={{ color: "var(--color-muted)" }}>
                          {r.series}{r.next.seriesNumber != null && ` #${r.next.seriesNumber}`} · {r.read} read
                        </span>
                      </span>
                      <span className="text-right shrink-0">
                        <span className="block font-display font-bold tabular-nums">{fmt(r.next.wa)}</span>
                        <span className="block text-xs" style={{ color: "var(--color-muted)" }}>predicted</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </Link>
            )}
          </OptionalCard>
        </OrderedCards>
      </div>
    </section>
  );
}

function CardHead({ label }: { label: string }) {
  return (
    <span className="flex items-center justify-between gap-2 text-xs font-medium" style={{ color: "var(--color-muted)" }}>
      {label}
      <Glyph name="chevron-right" size={14} strokeWidth={2} />
    </span>
  );
}
