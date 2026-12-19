import { describe, expect, it } from "vitest";
import { cardSections, cardOrder, inCardOrder, cardChoices, cardsByPage, hiddenCards, type CardPage } from "@/lib/page-cards";

describe("personal card preferences", () => {
  it("defaults to showing every card and ignores malformed metadata", () => {
    for (const value of [undefined, null, "profile", { profile: true }, [false, 12, "__proto__"]]) {
      expect(hiddenCards("/analytics", value)).toEqual([]);
    }
  });

  it("keeps only unique IDs belonging to the current page", () => {
    const choices = ["profile", "profile", "books", "retired"];
    expect(hiddenCards("/analytics", choices)).toEqual(["profile"]);
    expect(hiddenCards("/stats", choices)).toEqual(["books"]);
  });

  it("can hide every optional card and restore the defaults on every page", () => {
    for (const page of Object.keys(cardsByPage) as CardPage[]) {
      const ids = Object.keys(cardsByPage[page]);
      expect(hiddenCards(page, JSON.parse(JSON.stringify(ids)))).toEqual(ids);
      expect(hiddenCards(page, [])).toEqual([]);
    }
  });
});

it("keeps both home reading shelves together in the current reading order, including hidden cards", () => {
  for (const first of [true, false]) {
    const ids = cardChoices("/", first).map(([id]) => id);
    expect(ids[2]).toBe(first ? "nonfiction-now" : "fiction-now");
    expect(ids[6]).toBe(first ? "fiction-now" : "nonfiction-now");
    expect(ids.slice(10)).toEqual(Object.keys(cardsByPage["/"]).slice(10));
    expect(new Set(ids)).toEqual(new Set(Object.keys(cardsByPage["/"])));
  }
});

it("round-trips each section independently and drops invalid preferences", () => {
  for (const page of Object.keys(cardsByPage) as CardPage[]) {
    const groups = cardSections[page] ?? [];
    expect(new Set(groups.flat()).size).toBe(groups.flat().length);
    expect(cardOrder(page, Object.keys(cardsByPage[page]))).toEqual([]);
    for (const group of groups) {
      const reversed = [...group].reverse();
      expect(cardOrder(page, [null, ...reversed, "__proto__", ...reversed])).toEqual(reversed);
      expect(inCardOrder(group, reversed, id => id)).toEqual(reversed);
    }
  }
});

it("leaves new slots in place and preserves a hidden card's saved position", () => {
  const order = cardOrder("/stats", ["avg", "books"]);
  expect(order).toEqual(["avg", "words", "books", "authors"]);
  expect(inCardOrder(["books", "avg", "authors"], order, id => id)).toEqual(["avg", "books", "authors"]);
  expect(inCardOrder(["books", "words", "avg", "authors"], order, id => id)).toEqual(order);
  expect(cardOrder("/analytics", order)).toEqual([]);
  expect(cardOrder("/stats", {})).toEqual([]);
});
