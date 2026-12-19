import { describe, expect, it } from "vitest";
import { cardChoices, cardsByPage, hiddenCards, type CardPage } from "@/lib/page-cards";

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

it("keeps both Stats shelves together in the current reading order, including hidden cards", () => {
  for (const first of [true, false]) {
    const ids = cardChoices("/stats", first, [], []).map(([id]) => id);
    expect(ids[1]).toBe(first ? "nonfiction-now" : "fiction-now");
    expect(ids[5]).toBe(first ? "fiction-now" : "nonfiction-now");
    expect(ids.slice(9)).toEqual(Object.keys(cardsByPage["/stats"]).slice(9));
    expect(new Set(ids)).toEqual(new Set(Object.keys(cardsByPage["/stats"])));
  }
});

it("follows rendered order, keeping hidden cards available and conditional cards last", () => {
  const ids = cardChoices("/analytics", false, ["radar", "profile"], ["favorite"]).map(([id]) => id);
  expect(ids.slice(0, 3)).toEqual(["radar", "favorite", "profile"]);
  expect(new Set(ids)).toEqual(new Set(Object.keys(cardsByPage["/analytics"])));
});
