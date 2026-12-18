import { expect, it } from "vitest";
import { rankHref } from "@/lib/rank-href";

it("keeps book identity and metadata across ranking shortcuts without sending a score", () => {
  const book = { title: "A + B?", author: "Ž & Co.", genre: "History", series: "Test #1",
    series_number: 2, words: 79000, wa: 8 };
  const url = new URL(rankHref(book, "nonfiction"), "https://example.org");
  expect(url.pathname).toBe("/add-book");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    title: book.title, author: book.author, genre: book.genre, series: book.series,
    kind: "nonfiction", series_number: "2", words: "79000",
  });
});
