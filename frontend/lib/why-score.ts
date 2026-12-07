/**
 * "Why this score" — turns the read-queue's `why` block (score_explain.py) into
 * what the book's panel shows. Pure: every number is copied from the server; the
 * only arithmetic is the gap the parts already add up to, and ordering.
 *
 * The panel reads as a verdict ("0.21 above your usual Epic Fantasy book"), a
 * one-line reason (which categories lift it and which hold it back), then a
 * ledger that walks from the reader's genre average to the predicted score, one
 * category at a time.
 */

export type WhyBlock = {
  genre_n: number;
  genre_avg_wa: number | null;
  author_n: number;
  author_avg_wa: number | null;
  /** Each category's pull on WA vs the genre average (null: no genre average). */
  parts: Record<string, number> | null;
  /** Per category: this book's predicted average vs the reader's usual for the
   *  genre. Optional — older snapshots don't carry it. */
  cats?: Record<string, { this: number; usual: number }> | null;
  /** A WA-level adjustment the served score carries beyond its components. */
  adjust: number | null;
  /** How it got there: the model's read, then the tuning to this reader.
   *  Absent when the book's research vector isn't cached. */
  how?: WhyHowBlock;
};

export type WhyHowBlock = {
  model_wa: number;
  /** Saved roll-up − model's read: everything the tuning moved. */
  tuning: number;
  /** Books in the tuning's pool for this genre / by this author. */
  genre_n: number;
  author_n: number;
  /** The pool includes the starter library (too few books of the reader's own). */
  borrowed: boolean;
  cats: Record<string, {
    model: number;
    tuned: number;
    /** Mean (your score − model's) on this genre's / author's books, today. */
    genre_gap: number | null;
    author_gap: number | null;
  }>;
};

export type HowRow = {
  category: string;
  model: string;
  tuned: string;
  /** Signed change the tuning made, e.g. "+0.29". */
  change: string;
  changeValue: number;
  /** "You usually score it +0.35 vs the model on Epic Fantasy · +0.51 on this author." */
  habit: string | null;
};

export type HowView = {
  modelWa: string;
  tuning: string;
  tuningValue: number;
  /** What the tuning learns from, in a sentence. */
  basis: string;
  rows: HowRow[];
};

export type WhyPull = {
  category: string;
  value: number;
  label: string;
  /** "8.6 here vs 7.9 usually", when the server sent the two averages. */
  detail: string | null;
};

export type WhyView = {
  /** How it got there (null without a `how` block). */
  how: HowView | null;
  /** "Predicted 8.31 — 0.21 above your usual Epic Fantasy book." */
  verdict: string;
  /** "Lifted most by its Character and Aesthetics; Story holds it back a little." */
  reason: string | null;
  /** Ledger start: the reader's genre average, or null with no baseline. */
  start: { label: string; value: string } | null;
  /** Signed gap vs the genre average, e.g. "+0.21" (null when there's no average). */
  gap: string | null;
  /** Biggest pull first; tiny ones (< 0.005) dropped. */
  pulls: WhyPull[];
  /** Largest |pull|, to scale the bars. */
  maxPull: number;
  adjust: string | null;
  /** Ledger end: the predicted score. */
  total: string;
  /** Author context, and a caution when the genre average rests on few books. */
  notes: string[];
};

export function signed(v: number): string {
  const r = Math.round(v * 100) / 100;
  return `${r >= 0 ? "+" : "−"}${Math.abs(r).toFixed(2)}`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "A", "A and B", "A, B and C". */
function list(xs: string[]): string {
  return xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

/** A pull this small doesn't earn a mention in the reason line. */
const NOTABLE = 0.05;
/** Under this many rated books the genre average is called out as rough. */
const THIN_GENRE = 3;

export function whyView(why: WhyBlock | undefined | null, genre: string, wa: number): WhyView | null {
  if (!why) return null;
  const hasBase = why.genre_avg_wa != null && why.parts != null;
  const gapV = hasBase ? wa - why.genre_avg_wa! : null;

  const pulls: WhyPull[] = Object.entries(why.parts ?? {})
    .filter(([, v]) => Math.abs(v) >= 0.005)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .map(([category, value]) => {
      const c = why.cats?.[category];
      return {
        category,
        value,
        label: signed(value),
        detail: c ? `${c.this.toFixed(1)} here vs ${c.usual.toFixed(1)} usually` : null,
      };
    });

  let verdict: string;
  if (gapV == null) {
    verdict = `Predicted ${wa.toFixed(2)}. You haven't rated a ${genre} book yet, so there's no genre average to compare it with.`;
  } else if (Math.abs(gapV) < 0.05) {
    verdict = `Predicted ${wa.toFixed(2)} — right in line with your usual ${genre} book.`;
  } else {
    verdict = `Predicted ${wa.toFixed(2)} — ${Math.abs(gapV).toFixed(2)} ${gapV > 0 ? "above" : "below"} your usual ${genre} book.`;
  }

  // Which categories carry the gap, and which push against it.
  let reason: string | null = null;
  if (gapV != null && pulls.length > 0) {
    const dir = gapV >= 0 ? 1 : -1;
    const withGap = pulls.filter((p) => p.value * dir >= NOTABLE).slice(0, 2).map((p) => p.category);
    const against = pulls.filter((p) => p.value * dir <= -NOTABLE).slice(0, 1).map((p) => p.category);
    const parts: string[] = [];
    if (withGap.length) {
      parts.push(dir > 0
        ? `Lifted most by stronger ${list(withGap)} than you usually get`
        : `Pulled down most by weaker ${list(withGap)} than you usually get`);
    }
    if (against.length) {
      parts.push(dir > 0 ? `${against[0]} holds it back` : `${against[0]} helps`);
    }
    if (parts.length) {
      reason = parts.join("; ") + ".";
      reason = reason[0].toUpperCase() + reason.slice(1);
    } else if (Math.abs(gapV) >= 0.05) {
      reason = "No single category stands out — it's a little of everything.";
    }
  }

  const notes: string[] = [];
  if (why.author_n > 0 && why.author_avg_wa != null) {
    notes.push(`You've read ${plural(why.author_n, "book", "books")} by this author, averaging ${why.author_avg_wa.toFixed(2)}.`);
  } else {
    notes.push("You haven't read this author yet.");
  }
  if (hasBase && why.genre_n < THIN_GENRE) {
    notes.push(`Your ${genre} average rests on only ${plural(why.genre_n, "book", "books")}, so treat the comparison as rough.`);
  }

  return {
    how: howView(why.how, genre),
    verdict,
    reason,
    start: hasBase
      ? { label: `Your usual ${genre} (${plural(why.genre_n, "book", "books")})`, value: why.genre_avg_wa!.toFixed(2) }
      : null,
    gap: gapV != null ? signed(gapV) : null,
    pulls,
    maxPull: pulls.reduce((m, p) => Math.max(m, Math.abs(p.value)), 0),
    adjust: why.adjust != null ? signed(why.adjust) : null,
    total: wa.toFixed(2),
    notes,
  };
}

const ORDER = ["Story", "Character", "Aesthetics", "Theme", "Worldbuilding"];

export function howView(how: WhyHowBlock | undefined | null, genre: string): HowView | null {
  if (!how) return null;
  const pool = how.borrowed ? "books in your library and the starter library" : "books you've rated";
  const counts = [
    how.genre_n > 0 ? `${plural(how.genre_n, `${genre} book`, `${genre} books`)}` : null,
    how.author_n > 0 ? `${how.author_n} by this author` : null,
  ].filter(Boolean) as string[];
  const basis = counts.length
    ? `The tuning learns how your scores tend to differ from the model's, on ${pool} that the model also scored (${counts.join(", ")}), leaning on the author's books where there are any. It was set when this book was saved, so it won't exactly match today's habits below.`
    : `You haven't rated a ${genre} book or this author yet, so the tuning leans on how your scores differ from the model's across all your books.`;
  const rows: HowRow[] = Object.entries(how.cats)
    .sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]))
    .map(([category, c]) => {
      const habits = [
        c.genre_gap != null ? `${signed(c.genre_gap)} on ${genre}` : null,
        c.author_gap != null ? `${signed(c.author_gap)} on this author` : null,
      ].filter(Boolean) as string[];
      return {
        category,
        model: c.model.toFixed(1),
        tuned: c.tuned.toFixed(1),
        change: signed(c.tuned - c.model),
        changeValue: c.tuned - c.model,
        habit: habits.length ? `You usually score it ${habits.join(" · ")} vs the model.` : null,
      };
    });
  return {
    modelWa: how.model_wa.toFixed(2),
    tuning: signed(how.tuning),
    tuningValue: how.tuning,
    basis,
    rows,
  };
}
