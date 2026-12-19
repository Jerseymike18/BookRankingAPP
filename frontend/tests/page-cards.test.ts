import { describe, expect, it } from "vitest";
import { cardsByPage, hiddenCards, type CardPage } from "@/lib/page-cards";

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
