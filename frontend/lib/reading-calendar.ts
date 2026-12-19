import type { Book, BookKind } from "@/lib/types";

export type Finish = Pick<Book, "title" | "author" | "wa"> & {
  kind: BookKind;
  year: number;
  month: number;
  day: number | null;
};

export function finishes(books: Book[], kind: BookKind): Finish[] {
  return books.flatMap((b) =>
    [b, ...(b.earlier_reads ?? [])].flatMap((read) => {
      const { year_read: year, read_month: month } = read;
      if (!year || !month || month < 1 || month > 12) return [];
      const iso = read === b ? b.finished_on : null;
      const date = iso && new Date(iso);
      const day =
        date &&
        date.getUTCFullYear() === year &&
        date.getUTCMonth() + 1 === month &&
        date.toISOString().slice(0, 10) === iso
          ? date.getUTCDate()
          : null;
      return [
        { title: b.title, author: b.author, wa: b.wa, kind, year, month, day },
      ];
    }),
  );
}
