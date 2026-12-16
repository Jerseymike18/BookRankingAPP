/**
 * Head-to-head compare (`lib/compare`): only the server's values, unscored
 * (0 / null) never wins, the worldbuilding mask drops or blanks a category,
 * and the leads / biggest-gap summaries.
 */
import { describe, expect, it } from "vitest";
import { compareBooks, fmtDiff } from "@/lib/compare";
import type { Book } from "@/lib/types";

const book = (title: string, genre: string, wa: number, comps: Record<string, Record<string, number | null>>,
  avgs: Record<string, number>): Book => ({
  rank: 0, title, author: "X", genre, series: "", series_number: null, words: null, year: null,
  year_read: 2025, wa, components: comps, category_avgs: avgs,
});

const A = book("A", "Fantasy", 9.0,
  { Story: { Plot: 9, Ending: 8 }, Aesthetics: { Prose: 7 }, Worldbuilding: { Depth2: 9 } },
  { Story: 8.5, Aesthetics: 7, Worldbuilding: 9 });
const B = book("B", "Thriller", 8.2,
  { Story: { Plot: 7, Ending: 0 }, Aesthetics: { Prose: 9.5 }, Worldbuilding: { Depth2: 0 } },
  { Story: 7, Aesthetics: 9.5, Worldbuilding: 0 });

describe("compareBooks", () => {
  const order = ["Story", "Aesthetics", "Worldbuilding"];
  it("diffs categories and components from the stored values", () => {
    const c = compareBooks(A, B, order);
    const story = c.rows.find((r) => r.category === "Story")!;
    expect(story.diff).toBeCloseTo(1.5);
    expect(story.comps.find((x) => x.comp === "Plot")!.diff).toBe(2);
    expect(c.waDiff).toBeCloseTo(0.8);
    expect(c.sameGenre).toBe(false);
  });
  it("an unscored 0 shows as null and never wins", () => {
    const c = compareBooks(A, B, order);
    const ending = c.rows[0].comps.find((x) => x.comp === "Ending")!;
    expect([ending.a, ending.b, ending.diff]).toEqual([8, null, null]);
  });
  it("counts category leads and ranks the biggest component gaps", () => {
    const c = compareBooks(A, B, order);
    expect(c.leads).toEqual({ a: 1, b: 1, even: 0 });
    expect(c.biggest.map((x) => x.comp)).toEqual(["Prose", "Plot"]);
  });
  it("the worldbuilding mask blanks one side, or drops a category neither has", () => {
    const fantasyOnly = (b: Book, cat: string) => cat !== "Worldbuilding" || b.genre === "Fantasy";
    const wb = compareBooks(A, B, order, fantasyOnly).rows.find((r) => r.category === "Worldbuilding")!;
    expect([wb.a, wb.b]).toEqual([9, null]);
    const none = compareBooks(A, B, order, (_b, cat) => cat !== "Worldbuilding");
    expect(none.rows.map((r) => r.category)).toEqual(["Story", "Aesthetics"]);
  });
});

describe("fmtDiff", () => {
  it("signs, evens and blanks", () => {
    expect(fmtDiff(1.5)).toBe("+1.50");
    expect(fmtDiff(-0.25)).toBe("−0.25");
    expect(fmtDiff(0.001)).toBe("even");
    expect(fmtDiff(null)).toBe("");
  });
});

import { comparisonBook, tradeoff } from "@/lib/prediction-comparison";

describe("unread comparison", () => {
  const rec = { ...A, components: { Plot: 9 }, predicted_rank: 3, wa_low: 8, wa_high: 10 };
  it("keeps the supplied forecast and separates mood from weighted score", () => {
    const a = comparisonBook(rec, "fiction", 0)!;
    const b = comparisonBook({ ...rec, title: "B", wa: 7, wa_low: 6, wa_high: 8 }, "fiction", 8)!;
    expect(a.components.Story.Plot).toBe(9);
    expect(a.wa).toBe(9);
    expect(tradeoff(a, b)).toEqual({ overlap: true, moodPick: b });
    expect(tradeoff(a, A)).toBeNull();
  });
  it("handles missing and stale forecasts", () => {
    expect(comparisonBook({ ...rec, wa: null }, "fiction", null)).toBeNull();
    const a = comparisonBook({ ...rec, interval_stale: true }, "nonfiction", null)!;
    const b = comparisonBook({ ...rec, wa_low: null }, "nonfiction", null)!;
    expect(a.prediction?.range).toMatch(/Directional.*stale/);
    expect(b.prediction?.range).toBe("Range unavailable");
    expect(tradeoff(a, b)).toEqual({ overlap: false, moodPick: null });
  });
});
