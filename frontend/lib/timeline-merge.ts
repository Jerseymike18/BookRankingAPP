import type { BookKind, TimelineMonthBook, TimelineMonthRow, TimelineResponse, TimelineRow } from "@/lib/types";

/** A month-shelf book on the combined Timeline: which track it came from, so a
 *  tap opens the right sheet. */
export type KindMonthBook = TimelineMonthBook & { kind: BookKind };

export type MergedTimeline = {
  rows: TimelineRow[];
  months: TimelineMonthRow[];
  month_books: Record<string, KindMonthBook[]>;
};

/** Book-weighted mean of two tracks' averages (each over that track's books). */
function weighted(pairs: [number | null | undefined, number][]): number | null {
  let sum = 0;
  let n = 0;
  for (const [v, k] of pairs) {
    if (v == null || !k) continue;
    sum += v * k;
    n += k;
  }
  return n ? Math.round((sum / n) * 100) / 100 : null;
}

/**
 * The "All books" Timeline: fiction and nonfiction side by side. Presentation
 * only — counts add, averages are the book-weighted mean of each track's own
 * served average (no score is recomputed). Category averages are left out: the
 * two tracks score different categories, so those stay on their own shelves.
 */
export function mergeTimelines(f: TimelineResponse, n: TimelineResponse): MergedTimeline {
  const years = new Map<number, [TimelineRow | undefined, TimelineRow | undefined]>();
  for (const r of f.rows) years.set(r.year, [r, years.get(r.year)?.[1]]);
  for (const r of n.rows) years.set(r.year, [years.get(r.year)?.[0], r]);
  const rows: TimelineRow[] = [...years.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([year, [a, b]]) => ({
      year,
      books: (a?.books ?? 0) + (b?.books ?? 0),
      avg_wa: weighted([[a?.avg_wa, a?.books ?? 0], [b?.avg_wa, b?.books ?? 0]]),
      avg_words: weighted([[a?.avg_words, a?.books ?? 0], [b?.avg_words, b?.books ?? 0]]),
    }));

  const key = (m: TimelineMonthRow) => `${m.year}-${m.month}`;
  const months = new Map<string, [TimelineMonthRow | undefined, TimelineMonthRow | undefined]>();
  for (const m of f.months ?? []) months.set(key(m), [m, months.get(key(m))?.[1]]);
  for (const m of n.months ?? []) months.set(key(m), [months.get(key(m))?.[0], m]);
  const monthRows: TimelineMonthRow[] = [...months.values()]
    .map(([a, b]) => {
      const m = (a ?? b)!;
      const ka = a?.books ?? 0;
      const kb = b?.books ?? 0;
      const top = (b?.top_wa ?? -Infinity) > (a?.top_wa ?? -Infinity) ? b : a ?? b;
      const words = a?.total_words != null || b?.total_words != null
        ? (a?.total_words ?? 0) + (b?.total_words ?? 0)
        : null;
      return {
        year: m.year,
        month: m.month,
        books: ka + kb,
        total_words: words,
        avg_words: weighted([[a?.avg_words, ka], [b?.avg_words, kb]]),
        avg_wa: weighted([[a?.avg_wa, ka], [b?.avg_wa, kb]]),
        avg_total_average: weighted([[a?.avg_total_average, ka], [b?.avg_total_average, kb]]),
        genres: null,
        authors: null,
        top_book: top?.top_book ?? null,
        top_wa: top?.top_wa ?? null,
      };
    })
    .sort((x, y) => x.year - y.year || x.month - y.month);

  const month_books: Record<string, KindMonthBook[]> = {};
  const add = (src: Record<string, TimelineMonthBook[]> | undefined, kind: BookKind) => {
    for (const [k, list] of Object.entries(src ?? {})) {
      (month_books[k] ??= []).push(...list.map((b) => ({ ...b, kind })));
    }
  };
  add(f.month_books, "fiction");
  add(n.month_books, "nonfiction");
  for (const list of Object.values(month_books)) list.sort((x, y) => (y.wa ?? -Infinity) - (x.wa ?? -Infinity));

  return { rows, months: monthRows, month_books };
}
