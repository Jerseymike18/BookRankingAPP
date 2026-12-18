import type { Book } from "./types";

type Entry = Pick<Book, "year_read" | "read_month" | "earlier_reads" | "words" | "wa" | "genre">;

function bucket() {
  return { reads: 0, words: 0, worded: 0, score: 0, rated: 0 };
}

function add(row: ReturnType<typeof bucket>, book: Entry) {
  row.reads++;
  if (book.words && book.words > 0) {
    row.words += book.words;
    row.worded++;
  }
  if (Number.isFinite(book.wa) && book.wa > 0) {
    row.score += book.wa;
    row.rated++;
  }
}

function summarize(row: ReturnType<typeof bucket>) {
  return {
    reads: row.reads,
    words: row.worded ? row.words : null,
    worded: row.worded,
    average: row.rated ? row.score / row.rated : null,
  };
}

// Match the year chart: each finish counts, using the book's latest WA.
// A year-only finish contributes to totals but never to an invented month.
export function yearOverview(books: Entry[], year: number, period: { year: number; month: number }) {
  const total = bucket();
  const months = Array.from({ length: 12 }, bucket);
  const genres = new Map<string, number>();
  let undated = 0;
  for (const book of books) {
    for (const read of [book, ...(book.earlier_reads ?? [])]) {
      if (read.year_read !== year) continue;
      add(total, book);
      const m = read.read_month;
      if (m && months[m - 1]) add(months[m - 1], book);
      else undated++;
      if (book.genre) genres.set(book.genre, (genres.get(book.genre) ?? 0) + 1);
    }
  }
  const elapsed = year === period.year ? period.month : 12;
  const ranked = [...genres].sort((a, b) => b[1] - a[1]);
  return {
    ...summarize(total),
    pace: year > period.year ? null : total.reads / elapsed,
    months: months.map(summarize),
    undated,
    genres: genres.size,
    leader: ranked[0] && ranked[0][1] > (ranked[1]?.[1] ?? 0) ? ranked[0] : null,
  };
}
