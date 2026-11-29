import { describe, expect, it } from "vitest";
import { matchRank, normSearch, searchItems } from "../lib/search";

const items = [
  { title: "The Name of the Wind", author: "Patrick Rothfuss", series: "The Kingkiller Chronicle" },
  { title: "Wind and Truth", author: "Brandon Sanderson", series: "The Stormlight Archive" },
  { title: "Les Misérables", author: "Victor Hugo" },
  { title: "Windward", author: "Someone Else" },
];

describe("library search", () => {
  it("normalizes case, accents and punctuation", () => {
    expect(normSearch("  Misérables! ")).toBe("miserables");
  });
  it("ranks title-start, then title word, then author, then series", () => {
    expect(matchRank("wind", items[1])).toBe(0);
    expect(matchRank("wind", items[0])).toBe(1);
    expect(matchRank("sanderson", items[1])).toBe(3);
    expect(matchRank("kingkiller", items[0])).toBe(4);
    expect(matchRank("zzz", items[0])).toBeNull();
    expect(matchRank("   ", items[0])).toBeNull();
  });
  it("returns the best matches first, capped", () => {
    expect(searchItems("wind", items).map((i) => i.title)).toEqual(["Wind and Truth", "Windward", "The Name of the Wind"]);
    expect(searchItems("miserables", items)[0].title).toBe("Les Misérables");
    expect(searchItems("wind", items, 1)).toHaveLength(1);
  });
});
