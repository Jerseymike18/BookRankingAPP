import type { BookKind } from "@/lib/types";

export type Shelf = { name: string; books: string[] };
export type Entry = {
  kind: BookKind;
  book: { title: string; pages?: number | null; series: string; earlier_reads?: unknown[] };
};

export function bookKey(item: Entry) {
  return item.kind + ":" + item.book.title;
}

export function parseShelves(value: unknown): Shelf[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (s) =>
      typeof s?.name === "string" &&
      s.name.trim() &&
      Array.isArray(s.books) &&
      s.books.every((b: unknown) => typeof b === "string"),
  );
}

export function matchesFilters(
  item: Entry,
  shelf: Shelf | undefined,
  readCount: string,
  length: string,
  series: string,
) {
  const b = item.book;
  if (shelf && !shelf.books.includes(bookKey(item))) return false;
  if (readCount && Boolean(b.earlier_reads?.length) !== (readCount === "again")) return false;
  if (
    series &&
    (!!b.series && b.series !== "Standalone") !== (series === "series")
  )
    return false;
  if (!length) return true;
  if (!b.pages) return length === "unknown";
  return (
    length === (b.pages < 250 ? "short" : b.pages <= 500 ? "medium" : "long")
  );
}
