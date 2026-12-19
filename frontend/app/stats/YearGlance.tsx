"use client";

import { OrderedCards, OptionalCard } from "@/components/PageCards";
import { useMemo } from "react";
import StatTile from "@/components/StatTile";
import ReadingGoal from "@/components/ReadingGoal";
import { useFmtScore } from "@/lib/use-appearance";
import { paceLine } from "@/lib/reading-pace";
import { readIn } from "@/lib/reads";
import { countDelta, glanceTrack, percentDelta, scoreDelta, yearFigures, type Delta } from "@/lib/year-glance";
import type { Book, CombinedStatsResponse } from "@/lib/types";
import { fmtWords } from "./StatsClient";

/**
 * The latest year read at a glance, with its pace and goal — the top of
 * Stats. Its book count is /api/stats per_year's, the same number as the
 * year chart's bar for that year.
 */
export function LatestYearGlance({ stats, fiction, nonfiction }: {
  stats: CombinedStatsResponse;
  fiction: Book[];
  nonfiction: Book[];
}) {
  const latest = stats.per_year.reduce<(typeof stats.per_year)[number] | null>(
    (m, r) => (m == null || r.year > m.year ? r : m), null);
  if (latest == null) return null;
  const books = [...fiction, ...nonfiction];
  return (
    <YearGlance
      year={latest.year}
      books={latest.books}
      prevBooks={stats.per_year.find((r) => r.year === latest.year - 1)?.books ?? 0}
      fiction={fiction}
      nonfiction={nonfiction}
      pace={paceLine(books, latest.year)}
      goal={
        <ReadingGoal
          year={latest.year}
          totals={{
            // The strip's own count, so the goal and the big number agree.
            books: latest.books,
            words: books.filter((b) => readIn(b, latest.year)).reduce((n, b) => n + (b.words ?? 0), 0),
          }}
        />
      }
    />
  );
}

/**
 * YEAR AT A GLANCE — direction A's strip of four big numbers for the latest
 * year read, each with its change on the year before: books (the chart's own
 * count), words, one track's average score and authors. Shared StatTiles, so
 * the numbers look like every other page's headline numbers. The reading
 * pace and the reading goal sit under it.
 */
export default function YearGlance({
  year,
  books,
  prevBooks,
  fiction,
  nonfiction,
  pace,
  goal,
}: {
  year: number;
  /** The year's reads, from /api/stats per_year (the chart's bar). */
  books: number;
  /** The calendar year before's reads (0 when none). */
  prevBooks: number;
  fiction: Book[];
  nonfiction: Book[];
  /** The year's reading pace line (lib/reading-pace), if any. */
  pace?: string | null;
  goal?: React.ReactNode;
}) {
  const fmt = useFmtScore();
  const prevYear = year - 1;
  const { track, cur, prev } = useMemo(() => {
    const track = glanceTrack(fiction, year);
    return {
      track,
      cur: yearFigures(fiction, nonfiction, year, track),
      prev: yearFigures(fiction, nonfiction, prevYear, track),
    };
  }, [fiction, nonfiction, year, prevYear]);

  return (
    <section aria-label={`${year} at a glance`} className="mb-8 glance-slots">
      <h2 className="section-title mb-3">{year} at a glance</h2>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <OrderedCards>
          <OptionalCard id="books">
            <StatTile label="Books read" value={books.toLocaleString()} note={<Change d={countDelta(books, prevBooks, prevYear)} />} />
          </OptionalCard>
          <OptionalCard id="words">
            <StatTile label="Words read" value={fmtWords(cur.words)} note={<Change d={percentDelta(cur.words, prev.words, prevYear)} />} />
          </OptionalCard>
          <OptionalCard id="avg">
            <StatTile
              label={track === "fiction" ? "Fiction average" : "Nonfiction average"}
              value={cur.avg != null ? fmt(cur.avg) : "—"}
              note={<Change d={scoreDelta(cur.avg, prev.avg, prevYear)} />}
            />
          </OptionalCard>
          <OptionalCard id="authors">
            <StatTile label="Authors" value={cur.authors.toLocaleString()} note={<Change d={countDelta(cur.authors, prev.authors, prevYear)} />} />
          </OptionalCard>
        </OrderedCards>
      </div>
      <OrderedCards>
        <OptionalCard id="pace">
          {pace && (
            <p className="text-xs mt-2.5 tabular-nums" style={{ color: "var(--color-muted)" }}>{pace}</p>
          )}
        </OptionalCard>
        {/* ReadingGoal renders nothing off its own year or without an account. */}
        <OptionalCard id="goal">
          {goal && <div className="mt-3 empty:hidden">{goal}</div>}
        </OptionalCard>
      </OrderedCards>
    </section>
  );
}

/** A tile's change on last year: emerald when up, muted otherwise (fewer
 *  books isn't an error, so it never takes the danger colour). */
function Change({ d }: { d: Delta | null }) {
  if (!d) return null;
  return (
    <span
      className="font-semibold tabular-nums"
      style={{ color: d.dir === "up" ? "var(--color-sage)" : "var(--color-muted)" }}
    >
      {d.text}
    </span>
  );
}
