import { expect, it } from "vitest";
import { tasteHistory } from "@/lib/taste-history";
import type { Book } from "@/lib/types";

it("groups current ratings once per title per reading year, skipping undated titles", () => {
  const book = { title: "A", author: "P", genre: "History", wa: 8, year_read: 2026,
    earlier_reads: [{ year_read: 2025 }, { year_read: 2026 }] } as Book;
  expect(tasteHistory([book, { ...book, title: "B", wa: 6, earlier_reads: [] },
    { ...book, year_read: null, earlier_reads: [] }])).toEqual([
    { year: 2026, books: 2, authors: 1, genres: 1, avgWA: 7 },
    { year: 2025, books: 1, authors: 1, genres: 1, avgWA: 8 },
  ]);
});
