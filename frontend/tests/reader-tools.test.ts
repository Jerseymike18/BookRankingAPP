import { expect, it } from "vitest";
import { finishes } from "@/lib/reading-calendar";
import { bookKey, matchesFilters, parseShelves } from "@/lib/bookshelves";
import type { Book } from "@/lib/types";

const book = {
  title: "Sun",
  author: "Writer",
  series: "Standalone",
  genre: "Fantasy",
  pages: 250,
  year_read: 2024,
  read_month: 2,
  finished_on: "2024-02-29",
  earlier_reads: [
    { year_read: 2024, read_month: 1 },
    { year_read: 2022, read_month: null },
  ],
} as Book;
const entry = { kind: "fiction" as const, book };
it("includes rereads and exact leap days without inventing missing dates", () => {
  expect(finishes([book], "fiction").map((r) => [r.month, r.day])).toEqual([
    [2, 29],
    [1, null],
  ]);
  expect(
    finishes([{ ...book, finished_on: "2024-02-30" }], "fiction")[0].day,
  ).toBeNull();
});
it("keeps identical titles separate by track and rejects malformed shelves", () => {
  const shelves = parseShelves([
    { name: "Favorites", books: [bookKey(entry)] },
    { name: "Bad", books: [1] },
    null,
  ]);
  expect(shelves).toHaveLength(1);
  expect(matchesFilters(entry, shelves[0], "again", "medium", "solo")).toBe(
    true,
  );
  expect(
    matchesFilters({ ...entry, kind: "nonfiction" }, shelves[0], "", "", ""),
  ).toBe(false);
});
it("combines page, reread and series filters and handles missing pages", () => {
  expect(matchesFilters(entry, undefined, "again", "short", "solo")).toBe(
    false,
  );
  expect(matchesFilters(entry, undefined, "again", "medium", "series")).toBe(
    false,
  );
  expect(matchesFilters(entry, undefined, "once", "", "")).toBe(false);
  expect(
    matchesFilters(
      { ...entry, book: { ...book, pages: null } },
      undefined,
      "",
      "unknown",
      "",
    ),
  ).toBe(true);
});
