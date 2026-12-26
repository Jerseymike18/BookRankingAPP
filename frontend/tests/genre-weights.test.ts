import { describe, expect, it } from "vitest";
import {
  editableCategories, fromScale, genreNameProblem, leanText, scaleChanged, scaleEmpty, shares, suggestBase, toScale,
} from "@/lib/genre-weights";
import type { GenreWeights } from "@/lib/types";

const genre = (weights: Record<string, number>, scored = Object.keys(weights)): GenreWeights => ({
  genre: "G", custom: false,
  category_weights: { effective: weights, default: weights, customized: false },
  categories: scored.map((category) => ({ category, components: ["A"], effective: { A: 1 }, default: { A: 1 }, customized: false })),
});

describe("scales", () => {
  const w = { Story: 0.375, Character: 0.225, Theme: 0.4, Worldbuilding: 0 };
  it("puts the largest weight at 10 and zero at 0", () => {
    expect(toScale(w)).toEqual({ Story: "9.4", Character: "5.6", Theme: "10", Worldbuilding: "0" });
  });
  it("sends untouched scales back at their exact proportions", () => {
    const back = shares(fromScale(toScale(w), w));
    expect(back.Story).toBeCloseTo(37.5, 10);
    expect(back.Character).toBeCloseTo(22.5, 10);
  });
  it("moves only the scale that was moved", () => {
    const sent = fromScale({ ...toScale(w), Character: "8" }, w);
    expect(sent.Character).toBe(8);
    expect(sent.Story / sent.Theme).toBeCloseTo(0.375 / 0.4, 10);
  });
  it("reads a blank box as 0", () => {
    expect(scaleEmpty({ A: "", B: "0" })).toBe(true);
    expect(scaleChanged({ A: "" }, { A: "0" })).toBe(false);
    expect(scaleChanged({ A: "1" }, { A: "0" })).toBe(true);
  });
  it("copes with all-zero weights", () => {
    expect(shares({ A: 0, B: 0 })).toEqual({ A: 0, B: 0 });
    expect(toScale({ A: 0 })).toEqual({ A: "0" });
  });
});

describe("editableCategories", () => {
  const order = ["Story", "Worldbuilding"];
  it("hides a category with nothing to score and no weight", () => {
    expect(editableCategories(genre({ Story: 1, Worldbuilding: 0 }, ["Story"]), order)).toEqual(["Story"]);
  });
  it("offers it when the genre has its components", () => {
    expect(editableCategories(genre({ Story: 1, Worldbuilding: 0 }), order)).toEqual(order);
  });
});

describe("genreNameProblem", () => {
  it("refuses blanks, slashes, long names and duplicates in any case", () => {
    expect(genreNameProblem("  ", [])).toBeTruthy();
    expect(genreNameProblem("Sci-Fi/Fantasy", [])).toBeTruthy();
    expect(genreNameProblem("x".repeat(61), [])).toBeTruthy();
    expect(genreNameProblem(" cozy  mystery ", ["Cozy Mystery"])).toContain("Cozy Mystery");
  });
  it("accepts a new name", () => expect(genreNameProblem("Cozy Mystery", ["Mystery"])).toBeNull());
});

describe("suggestBase", () => {
  const all = ["Epic Fantasy", "Literary Fiction", "Mystery", "Science Fiction (Hard)", "Science Fiction (Soft)"];
  it("follows the name", () => {
    expect(suggestBase("Cozy Mystery", all)).toBe("Mystery");
    expect(suggestBase("Grimdark Fantasy", all)).toBe("Epic Fantasy");
    expect(suggestBase("Hard Science Fiction", all)).toBe("Science Fiction (Hard)");
  });
  it("says nothing when nothing matches", () => expect(suggestBase("Westerns", all)).toBeNull());
});

describe("leanText", () => {
  it("names the two that count most", () =>
    expect(leanText(genre({ Story: 0.5, Character: 0.3, Theme: 0.2 }))).toBe("Mostly Story and Character"));
  it("notices an even split", () =>
    expect(leanText(genre({ Story: 0.5, Character: 0.5 }))).toBe("Everything counts equally"));
});
