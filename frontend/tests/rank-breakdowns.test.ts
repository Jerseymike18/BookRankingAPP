/**
 * Ranking breakdowns (`lib/rank-breakdowns`): genre leaderboards, category
 * champions and rank-then-vs-now. Pure regrouping of server scores — these pin
 * the grouping, the unscored / masked handling and the reading-order cut.
 */
import { describe, expect, it } from "vitest";
import {
  asOfLabel,
  categoryChampions,
  genreLeaderboards,
  genreChipLabel,
  genreRankIndex,
  genreStanding,
  rankThenAndNow,
  type RankableBook,
} from "@/lib/rank-breakdowns";

const bk = (title: string, genre: string, wa: number, year_read: number | null, read_month: number | null = null,
  category_avgs: Record<string, number | null> = {}): RankableBook => ({ title, genre, wa, year_read, read_month, category_avgs });

describe("genreLeaderboards", () => {
  const lib = [
    bk("A", "Fantasy", 9.1, 2025), bk("B", "Sci-Fi", 8.0, 2025), bk("C", "Fantasy", 9.4, 2025),
    bk("D", "Fantasy", 7.0, 2026), bk("E", "Sci-Fi", 8.5, 2026), bk("F", "", 9.9, 2026),
  ];
  it("ranks within each genre, biggest genre first, skipping blank genres", () => {
    const boards = genreLeaderboards(lib);
    expect(boards.map((g) => g.genre)).toEqual(["Fantasy", "Sci-Fi"]);
    expect(boards[0].books.map((x) => [x.book.title, x.rank])).toEqual([["C", 1], ["A", 2], ["D", 3]]);
    expect(boards[1].books.map((x) => x.book.title)).toEqual(["E", "B"]);
  });
  it("ties share a rank", () => {
    const boards = genreLeaderboards([bk("X", "G", 8, 2025), bk("Y", "G", 8, 2025), bk("Z", "G", 7, 2025)]);
    expect(boards[0].books.map((x) => x.rank)).toEqual([1, 1, 3]);
  });
  it("genreStanding gives #n of m", () => {
    expect(genreStanding(lib[0], lib)).toEqual({ rank: 2, of: 3 });
    expect(genreStanding(lib[5], lib)).toBeNull();
  });
});

describe("categoryChampions", () => {
  const lib = [
    bk("A", "Fantasy", 9, 2025, null, { Story: 9, Worldbuilding: 9.5 }),
    bk("B", "Thriller", 8, 2025, null, { Story: 9.5, Worldbuilding: 0 }),
    bk("C", "Fantasy", 7, 2025, null, { Story: 6, Worldbuilding: 8 }),
    bk("D", "Literary", 8, 2025, null, { Story: null, Worldbuilding: 7 }),
  ];
  it("orders by the category average and skips unscored (0 / null)", () => {
    const [story, wb] = categoryChampions(lib, ["Story", "Worldbuilding"], 2);
    expect(story.books.map((x) => x.book.title)).toEqual(["B", "A"]);
    expect(story.scored).toBe(3);
    expect(wb.books.map((x) => x.book.title)).toEqual(["A", "C"]);
  });
  it("drops a category the book's genre does not score (the worldbuilding mask)", () => {
    const masked = (b: RankableBook, cat: string) => cat !== "Worldbuilding" || b.genre === "Fantasy";
    const [, wb] = categoryChampions(lib, ["Story", "Worldbuilding"], 5, masked);
    expect(wb.books.map((x) => x.book.title)).toEqual(["A", "C"]);
    expect(wb.scored).toBe(2);
  });
});

describe("rankThenAndNow", () => {
  const lib = [
    bk("First", "G", 8.0, 2025, 1),
    bk("Second", "G", 7.0, 2025, 3),
    bk("Better", "G", 9.0, 2025, 6),
    bk("YearOnly", "G", 8.5, 2025, null),
    bk("Best", "G", 9.5, 2026, 2),
    bk("Undated", "G", 6.0, null),
  ];
  const by = Object.fromEntries(rankThenAndNow(lib).map((r) => [r.book.title, r]));
  it("ranks among books read by the end of that month", () => {
    expect([by.First.then, by.First.thenOf]).toEqual([1, 1]);
    expect([by.Second.then, by.Second.thenOf]).toEqual([2, 2]);
    expect([by.Better.then, by.Better.thenOf]).toEqual([1, 3]);
  });
  it("a missing month counts as the end of its year", () => {
    expect([by.YearOnly.then, by.YearOnly.thenOf]).toEqual([2, 4]);
    expect(asOfLabel(by.YearOnly.asOf)).toBe("2025");
  });
  it("today's rank counts the whole library and overtaken = now − then", () => {
    expect([by.First.now, by.First.nowOf, by.First.overtakenBy]).toEqual([4, 6, 3]);
    expect([by.Best.then, by.Best.now, by.Best.overtakenBy]).toEqual([1, 1, 0]);
  });
  it("books with no year read are left out but still count today", () => {
    expect(by.Undated).toBeUndefined();
    expect(by.Second.now).toBe(5);
  });
  it("labels months", () => {
    expect(asOfLabel(by.Second.asOf)).toBe("Mar 2025");
  });
});

describe("genreRankIndex / genreChipLabel", () => {
  const lib = [bk("A", "Fantasy", 9.1, 2025), bk("B", "Fantasy", 9.4, 2025), bk("C", "Solo", 8, 2025)];
  const idx = genreRankIndex(lib);
  it("indexes each book's place in its genre", () => {
    expect(idx.get("A")).toEqual({ genre: "Fantasy", rank: 2, of: 2 });
    expect(idx.get("B")?.rank).toBe(1);
  });
  it("labels '#n in genre', and leaves a one-book genre bare", () => {
    expect(genreChipLabel("Fantasy", idx.get("A"))).toBe("#2 in Fantasy");
    expect(genreChipLabel("Solo", idx.get("C"))).toBe("Solo");
    expect(genreChipLabel("Fantasy", undefined)).toBe("Fantasy");
  });
});
