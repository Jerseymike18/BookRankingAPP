import { describe, expect, it } from "vitest";
import { leanRecommendation } from "@/lib/lean-recommendation";
import type { Recommendation } from "@/lib/types";

const full: Recommendation = {
  title: "A", author: "B", genre: "Epic Fantasy", series: "", series_number: null, words: 1000,
  blurb: "Long prose.", keywords: "war, quest", components: { Plot: 7.81826163688767, Ending: null, Depth2: 0 },
  wa: 8.3162, predicted_rank: 52, category_avgs: { Story: 8.0003 }, wa_low: 7.3, wa_high: 9.2,
  why: { genre_n: 1, genre_avg_wa: 8, author_n: 0, author_avg_wa: null, parts: null, adjust: null },
};

describe("leanRecommendation", () => {
  const lean = leanRecommendation(full);
  it("leaves out what only an opened book shows, so the card knows to load it", () => {
    expect("blurb" in lean).toBe(false);
    expect("why" in lean).toBe(false);
  });
  it("keeps components to 4 decimals, unscored ones untouched", () => {
    expect(lean.components).toEqual({ Plot: 7.8183, Ending: null, Depth2: 0 });
  });
  it("keeps every other field as it was, and the original intact", () => {
    const { blurb, why, components, ...rest } = full;
    expect(lean).toMatchObject(rest);
    expect(blurb && why && components.Plot).toBe(7.81826163688767);
  });
});
