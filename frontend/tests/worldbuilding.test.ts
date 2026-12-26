import { describe, expect, it } from "vitest";
import { genreHasWorldbuilding, rateScoreCategory, requiredComponents, showScoreCategory } from "@/lib/worldbuilding";

const WB = new Set(["Epic Fantasy", "Science Fiction (Hard)"]);

describe("worldbuilding by genre", () => {
  it("only listed fiction genres have it", () => {
    expect(genreHasWorldbuilding("Epic Fantasy", WB)).toBe(true);
    expect(genreHasWorldbuilding("Literary Fiction", WB)).toBe(false);
    expect(genreHasWorldbuilding(" Epic Fantasy ", WB)).toBe(true);
    expect(genreHasWorldbuilding("Epic Fantasy", WB, "nonfiction")).toBe(false);
  });
  it("nothing disappears before the list loads", () => {
    expect(genreHasWorldbuilding("Literary Fiction", null)).toBe(true);
  });
  it("cards hide Worldbuilding for a genre without it, or when all unscored", () => {
    const scored = { Depth2: 8, Integration: 7.5, Originality: 9 };
    expect(showScoreCategory("Worldbuilding", "Literary Fiction", WB, scored)).toBe(false);
    expect(showScoreCategory("Worldbuilding", "Epic Fantasy", WB, scored)).toBe(true);
    expect(showScoreCategory("Worldbuilding", "Epic Fantasy", WB, { Depth2: 0, Integration: 0, Originality: null })).toBe(false);
    expect(showScoreCategory("Story", "Literary Fiction", WB, { Plot: 0 })).toBe(true);
  });
  it("a new book needs Worldbuilding exactly when its genre has it", () => {
    const fiction = { Story: ["Plot"], Worldbuilding: ["Depth2", "Integration", "Originality"] };
    expect(requiredComponents(fiction, "Epic Fantasy", WB)).toEqual(["Plot", "Depth2", "Integration", "Originality"]);
    expect(requiredComponents(fiction, "Literary Fiction", WB)).toEqual(["Plot"]);
    expect(requiredComponents(fiction, "", WB)).toEqual(["Plot"]);
    // Genre list not loaded: shown, but nobody is stopped by it.
    expect(requiredComponents(fiction, "Epic Fantasy", null)).toEqual(["Plot"]);
    // Nonfiction's own "Originality" is always needed.
    expect(requiredComponents({ Substance: ["Originality"] }, null, WB, "nonfiction")).toEqual(["Originality"]);
  });
  it("forms don't ask for Worldbuilding in a genre without it", () => {
    expect(rateScoreCategory("Worldbuilding", "Gothic Fiction", WB)).toBe(false);
    expect(rateScoreCategory("Worldbuilding", "Epic Fantasy", WB)).toBe(true);
    expect(rateScoreCategory("Character", "Gothic Fiction", WB)).toBe(true);
  });
});
