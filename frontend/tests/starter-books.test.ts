import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STARTER_BOOKS, suggestBooks } from "../lib/starter-books";

describe("starter books", () => {
  it("are all researched already, so a tap is instant and free", () => {
    const cache = JSON.parse(readFileSync("../llm_scores_richer.json", "utf8"));
    const missing = STARTER_BOOKS.filter((b) => {
      const e = cache[b.title];
      return Object.keys(e?.scores ?? {}).length < 14 || (e.author && e.author !== b.author);
    });
    expect(missing).toEqual([]);
    expect(new Set(STARTER_BOOKS.map((b) => b.title)).size).toBe(STARTER_BOOKS.length);
  });

  it("puts the picked genres first, in turn, and never repeats a used book", () => {
    const s = suggestBooks(["Epic Fantasy", "Literary Fiction"], [" the hobbit "], 4);
    expect(s.map((b) => b.genre)).toEqual(["Epic Fantasy", "Literary Fiction", "Epic Fantasy", "Literary Fiction"]);
    expect(suggestBooks(["Epic Fantasy"], ["The Hobbit"], 99).some((b) => b.title === "The Hobbit")).toBe(false);
  });

  it("still offers books for a genre it has none of", () => {
    expect(suggestBooks(["Romance"], [], 8)).toHaveLength(8);
    expect(suggestBooks([], [], 99)).toHaveLength(STARTER_BOOKS.length);
  });
});
