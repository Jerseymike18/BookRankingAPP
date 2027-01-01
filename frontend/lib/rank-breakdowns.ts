/**
 * RANKING BREAKDOWNS — other ways to cut the ranked library (the Stats page's
 * Leaderboards section). Presentation only: every score here is the server's
 * (a book's WA and its category averages); this file only groups, filters and
 * orders them. It never re-scores, averages or rounds a WA.
 *
 *   - genreLeaderboards: a ranked list per genre. Fiction WA weights each genre
 *     differently, so "#2 of 14 Fantasy" is a fairer comparison than a place in
 *     one cross-genre list.
 *   - categoryChampions: the top books in each category by that category's
 *     average, skipping unscored (0 / null) values and any category a book's
 *     genre doesn't score (the worldbuilding mask).
 *   - rankThenAndNow: where a book ranked among the books read by the end of the
 *     month it was finished, next to where it ranks today.
 */

export type RankableBook = {
  title: string;
  genre: string;
  wa: number | null;
  year_read: number | null;
  /** 1–12; null when only the year is known. */
  read_month?: number | null;
  category_avgs?: Record<string, number | null>;
};

/** Higher score first; equal scores keep their incoming order (the server's ranking). */
function byScoreDesc<B extends RankableBook>(books: B[]): B[] {
  return books
    .map((b, i) => ({ b, i }))
    .sort((x, y) => (y.b.wa ?? -Infinity) - (x.b.wa ?? -Infinity) || x.i - y.i)
    .map((x) => x.b);
}

/** 1-based standard competition rank of `score` in `pool` ("1, 2, 2, 4"). */
function rankIn(score: number | null, pool: RankableBook[]): number {
  if (score == null) return pool.length;
  return 1 + pool.filter((b) => (b.wa ?? -Infinity) > score).length;
}

export type GenreBoard<B> = { genre: string; books: { book: B; rank: number }[] };

/** One ranked list per genre, biggest genre first (ties: alphabetical). */
export function genreLeaderboards<B extends RankableBook>(books: B[]): GenreBoard<B>[] {
  const groups = new Map<string, B[]>();
  for (const b of books) {
    const g = (b.genre ?? "").trim();
    if (!g) continue;
    groups.set(g, [...(groups.get(g) ?? []), b]);
  }
  return [...groups.entries()]
    .map(([genre, list]) => {
      const sorted = byScoreDesc(list);
      return { genre, books: sorted.map((book) => ({ book, rank: rankIn(book.wa, sorted) })) };
    })
    .sort((a, b) => b.books.length - a.books.length || a.genre.localeCompare(b.genre));
}

/** "#2 of 14 in Fantasy" for one book, or null when it has no genre. */
export function genreStanding<B extends RankableBook>(book: B, library: B[]): { rank: number; of: number } | null {
  const g = (book.genre ?? "").trim();
  if (!g) return null;
  const peers = library.filter((b) => (b.genre ?? "").trim() === g);
  return { rank: rankIn(book.wa, peers), of: peers.length };
}

export type CategoryBoard<B> = { category: string; books: { book: B; score: number; rank: number }[]; scored: number };

/** The top `n` books in each category by its category average. A 0 / null
 *  average means "not scored" and never ranks; `scores(book, category)` lets the
 *  caller drop a category the book's genre doesn't score (worldbuilding). */
export function categoryChampions<B extends RankableBook>(
  books: B[],
  categories: string[],
  n = 5,
  scores: (book: B, category: string) => boolean = () => true,
): CategoryBoard<B>[] {
  return categories.map((category) => {
    const pool = books
      .map((book, i) => ({ book, i, score: book.category_avgs?.[category] ?? null }))
      .filter((x): x is { book: B; i: number; score: number } =>
        x.score != null && Number.isFinite(x.score) && x.score > 0 && scores(x.book, category))
      .sort((a, b) => b.score - a.score || a.i - b.i);
    const top = pool.slice(0, n).map((x) => ({
      book: x.book,
      score: x.score,
      rank: 1 + pool.filter((y) => y.score > x.score).length,
    }));
    return { category, books: top, scored: pool.length };
  });
}

/** When a book was finished, as a sortable key. A missing month sorts at the
 *  END of its year (we only know it was read by then). */
function readKey(b: RankableBook): number | null {
  if (b.year_read == null) return null;
  const m = b.read_month != null && b.read_month >= 1 && b.read_month <= 12 ? b.read_month : 13;
  return b.year_read * 100 + m;
}

export type ThenAndNow<B> = {
  book: B;
  /** Rank among the books read by the end of the month (or year) it was finished. */
  then: number;
  thenOf: number;
  now: number;
  nowOf: number;
  /** How many books read since have overtaken it (now − then, never negative). */
  overtakenBy: number;
  /** The reading-order key the "then" cohort was cut at (YYYYMM, MM = 13 for year-only). */
  asOf: number;
};

/** Each book's rank when it was finished vs. today. Books with no year read
 *  have no "then" and are left out (they still count in today's ranking). */
export function rankThenAndNow<B extends RankableBook>(books: B[]): ThenAndNow<B>[] {
  const out: ThenAndNow<B>[] = [];
  for (const book of books) {
    const key = readKey(book);
    if (key == null) continue;
    const cohort = books.filter((b) => {
      const k = readKey(b);
      return k != null && k <= key;
    });
    const then = rankIn(book.wa, cohort);
    const now = rankIn(book.wa, books);
    out.push({ book, then, thenOf: cohort.length, now, nowOf: books.length, overtakenBy: Math.max(0, now - then), asOf: key });
  }
  return out.sort((a, b) => a.now - b.now || a.asOf - b.asOf);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Mar 2025", or "2025" when only the year is known. */
export function asOfLabel(key: number): string {
  const y = Math.floor(key / 100), m = key % 100;
  return m >= 1 && m <= 12 ? `${MONTHS[m - 1]} ${y}` : String(y);
}

export type GenreStanding = { genre: string; rank: number; of: number };

/** Every book's place within its genre, keyed by title — one pass over the
 *  library, for the "#n in genre" tag on book rows and sheets. */
export function genreRankIndex<B extends RankableBook>(books: B[]): Map<string, GenreStanding> {
  const out = new Map<string, GenreStanding>();
  for (const g of genreLeaderboards(books)) {
    for (const x of g.books) out.set(x.book.title, { genre: g.genre, rank: x.rank, of: g.books.length });
  }
  return out;
}

/** The genre chip's text: "#3 in Epic Fantasy"; the bare genre when the genre
 *  has a single book (a "#1 of 1" says nothing). */
export function genreChipLabel(genre: string, s: GenreStanding | undefined): string {
  return s && s.of > 1 ? `#${s.rank} in ${genre}` : genre;
}
