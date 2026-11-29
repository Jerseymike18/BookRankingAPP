/* Library search — the pure matching behind components/SearchOverlay.tsx.
 * Case- and accent-insensitive; a title that starts with the query ranks
 * first, then a word in the title, then anywhere in title / author / series.
 * Ordering only: no score is computed or shown from here. */

export type Searchable = { title: string; author: string; series?: string | null };

export function normSearch(s: string | null | undefined): string {
  return (s ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Rank of a match (lower is better), or null for no match. */
export function matchRank(q: string, item: Searchable): number | null {
  const query = normSearch(q);
  if (!query) return null;
  const title = normSearch(item.title);
  if (title.startsWith(query)) return 0;
  if ((" " + title).includes(" " + query)) return 1;
  if (title.includes(query)) return 2;
  const author = normSearch(item.author);
  if (author.startsWith(query) || (" " + author).includes(" " + query)) return 3;
  const series = normSearch(item.series);
  if (series && (" " + series).includes(" " + query)) return 4;
  if (author.includes(query) || series.includes(query)) return 5;
  return null;
}

/** The best `limit` matches, best first (ties keep input order). */
export function searchItems<T extends Searchable>(q: string, items: T[], limit = 8): T[] {
  return items
    .map((item, i) => ({ item, i, r: matchRank(q, item) }))
    .filter((x): x is { item: T; i: number; r: number } => x.r != null)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.item);
}
