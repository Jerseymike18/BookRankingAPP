/**
 * READING GOAL — a books and/or words target for a calendar year, kept on the
 * reader's Supabase account (user_metadata.reading_goal, alongside the welcome
 * wizard's preferences), and the pace maths the Stats page shows for it. Pure.
 *
 * Pace is linear in the calendar: by day d of a 365-day year you "should" have
 * read goal × d/365. A projection extends the current rate to the year's end.
 * Counting only — no score is involved.
 */

export type ReadingGoal = { year: number; books?: number | null; words?: number | null };
export type YearTotals = { books: number; words: number };

export type GoalLine = {
  unit: "books" | "words";
  done: number;
  target: number;
  /** 0–1, capped. */
  fraction: number;
  /** "31 of 40 books" / "2.4M of 3M words". */
  summary: string;
  /** "On pace for 34 · 2 behind" — null once the year is over or not yet begun. */
  pace: string | null;
};

const DAY_MS = 86_400_000;

/** How far through `year` `now` is (0–1), in the reader's local calendar. */
export function yearFraction(year: number, now: Date): number {
  const start = new Date(year, 0, 1).getTime();
  const end = new Date(year + 1, 0, 1).getTime();
  const t = now.getTime();
  if (t <= start) return 0;
  if (t >= end) return 1;
  // Whole days elapsed, counting today — so January 1st already counts a day.
  return Math.min(1, Math.ceil((t - start + 1) / DAY_MS) / Math.round((end - start) / DAY_MS));
}

export function formatWordCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return `${n}`;
}

function line(unit: "books" | "words", done: number, target: number, f: number): GoalLine {
  const fmt = unit === "books" ? (n: number) => `${Math.round(n)}` : formatWordCount;
  let pace: string | null = null;
  if (f > 0 && f < 1) {
    const projected = done / f;
    const expected = target * f;
    const diff = done - expected;
    const gap = unit === "books" ? Math.round(diff) : Math.round(diff / 1000) * 1000;
    const vs = gap === 0 ? "right on pace" : `${fmt(Math.abs(gap))} ${gap > 0 ? "ahead" : "behind"}`;
    pace = done >= target ? "Goal reached" : `On pace for ${fmt(projected)} · ${vs}`;
  } else if (f >= 1) {
    pace = done >= target ? "Goal reached" : null;
  }
  return {
    unit,
    done,
    target,
    fraction: target > 0 ? Math.min(1, done / target) : 0,
    summary: `${fmt(done)} of ${fmt(target)} ${unit}`,
    pace,
  };
}

/** The lines to show for a goal (books first), or [] when it sets no target. */
export function goalLines(goal: ReadingGoal | null | undefined, totals: YearTotals, now: Date): GoalLine[] {
  if (!goal) return [];
  const f = yearFraction(goal.year, now);
  const out: GoalLine[] = [];
  if (goal.books && goal.books > 0) out.push(line("books", totals.books, goal.books, f));
  if (goal.words && goal.words > 0) out.push(line("words", totals.words, goal.words, f));
  return out;
}

/** Shape-check whatever is stored on the account (it is user-editable JSON). */
export function parseGoal(raw: unknown, year: number): ReadingGoal | null {
  if (!raw || typeof raw !== "object") return null;
  const g = raw as Record<string, unknown>;
  if (g.year !== year) return null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : null);
  const books = num(g.books);
  const words = num(g.words);
  return books || words ? { year, books, words } : null;
}
