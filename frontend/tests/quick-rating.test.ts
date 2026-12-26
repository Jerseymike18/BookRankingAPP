import { describe, expect, it } from "vitest";
import { COMPONENT_CATEGORIES_BY_KIND } from "@/lib/component-schema";
import { finishReflection } from "@/lib/finish-reflection";
import {
  fillCategory, hasDetail, isQuickRated, missingCategories, openingRatingMode, quickValue, requiredCategories,
} from "@/lib/quick-rating";

const FICTION = COMPONENT_CATEGORIES_BY_KIND.fiction;
const NONFICTION = COMPONENT_CATEGORIES_BY_KIND.nonfiction;
const required = Object.values(FICTION).flat().filter((c) => !FICTION.Worldbuilding.includes(c));
const quick = (cats: Record<string, string[]>, by: Record<string, number>) =>
  Object.fromEntries(Object.entries(by).flatMap(([cat, v]) => cats[cat].map((c) => [c, v])));

describe("quick rating", () => {
  it("opens for a small library only", () => {
    expect([0, 14, 15, 159].map(openingRatingMode)).toEqual(["quick", "quick", "detailed", "detailed"]);
  });
  it("one category score fills each of its parts and reads back unchanged", () => {
    for (const cats of [FICTION, NONFICTION]) for (const comps of Object.values(cats)) {
      const filled = fillCategory(comps, "8.5");
      expect(Object.keys(filled)).toEqual(comps);
      expect(quickValue(comps, filled)).toEqual({ value: "8.5", mixed: false });
    }
  });
  it("keeps half-typed numbers and clears", () => {
    expect(quickValue(FICTION.Theme, fillCategory(FICTION.Theme, "8."))).toEqual({ value: "8.", mixed: false });
    expect(quickValue(FICTION.Theme, {})).toEqual({ value: "", mixed: false });
  });
  it("flags parts scored separately instead of passing the average off as a score", () => {
    expect(quickValue(["a", "b"], { a: "8", b: "9.5" })).toEqual({ value: "8.8", mixed: true });
    expect(quickValue(["a", "b"], { a: "8", b: "" })).toEqual({ value: "", mixed: true });
    expect(hasDetail(FICTION, { Plot: "8" })).toBe(true);
    expect(hasDetail(FICTION, fillCategory(FICTION.Story, "8"))).toBe(false);
    expect(hasDetail(FICTION, {})).toBe(false);
  });
  it("names missing categories, never worldbuilding", () => {
    expect(requiredCategories(FICTION, required)).toEqual(["Story", "Character", "Aesthetics", "Theme"]);
    expect(missingCategories(FICTION, required, quick(FICTION, { Story: 8, Theme: 7 }))).toEqual(["Character", "Aesthetics"]);
    expect(missingCategories(FICTION, required, { ...quick(FICTION, { Character: 8, Aesthetics: 7, Theme: 7 }), Plot: 9 })).toEqual(["Story"]);
  });
  it("a book counts as quick-rated only when every scored category has one score", () => {
    expect(isQuickRated([[9, 9], [8, 8, 8], [0, 0, 0]])).toBe(true);   // no worldbuilding
    expect(isQuickRated([[9, 9], [8, 8, 7]])).toBe(false);             // one coincidence isn't quick
    expect(isQuickRated([[9, 9], [8, undefined]])).toBe(false);
    expect(isQuickRated([])).toBe(false);
  });
  it("the finish screen names the category, not a part nobody judged", () => {
    const f = finishReflection("fiction", quick(FICTION, { Story: 9, Character: 8, Aesthetics: 7, Theme: 7 }));
    expect(f.highlight).toEqual({ label: "Story", score: 9 });
    const n = finishReflection("nonfiction", quick(NONFICTION, { Substance: 6, Reasoning: 7, Exposition: 7, Aesthetics: 7, Impact: 9 }));
    expect(n.highlight).toEqual({ label: "Impact", score: 9 });
    expect(n.prompt).toBeTruthy();
    expect(finishReflection("fiction", quick(FICTION, { Story: 8, Character: 8, Aesthetics: 8, Theme: 8 })).highlight).toBeNull();
  });
});
