import { readYears } from "./reads";
import { headerStats } from "./analytics";
import type { Book } from "./types";

export function tasteHistory(books: Book[]) {
  const groups = new Map<number, Book[]>();
  for (const book of books) for (const year of readYears(book)) {
    const group = groups.get(year) ?? [];
    group.push(book);
    groups.set(year, group);
  }
  return [...groups].sort(([a], [b]) => b - a)
    .map(([year, group]) => ({ year, ...headerStats(group) }));
}
