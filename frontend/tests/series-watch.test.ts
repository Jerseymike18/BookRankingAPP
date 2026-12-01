import { describe, expect, it } from "vitest";
import { pickMissing, normTitle, mapLimited } from "../lib/series-watch";

const docs = [
  { title: "Edgedancer", first_publish_year: 2016 },
  { title: "The Way of Kings", first_publish_year: 2010 },
  { title: "Words of Radiance", first_publish_year: 2012 },
  { title: "Oathbringer", first_publish_year: 2017 },
  { title: "Dawnshard", first_publish_year: 2020 },
  { title: "Wind and Truth", first_publish_year: 2024 },
  { title: "The Stormlight Archive" },
  { title: "Words of Radiance, Part Two", first_publish_year: 2015 },
  { title: "The Stormlight Archive Series 6 Books Collection Set by Brandon Sanderson", first_publish_year: 2020 },
  { title: "Wind and Truth" },
];

describe("pickMissing", () => {
  it("drops what's read or listed, split editions, box sets and the series itself; newest first", () => {
    const known = ["The Way of Kings", "Words of Radiance", "Oathbringer", "Edgedancer"];
    expect(pickMissing(docs, "The Stormlight Archive", known)).toEqual([
      { title: "Wind and Truth", year: 2024 },
      { title: "Dawnshard", year: 2020 },
    ]);
  });
  it("matches titles loosely (case, articles, punctuation)", () => {
    expect(normTitle("The Hero’s  Journey!")).toBe("heros journey");
    expect(pickMissing([{ title: "the WAY of kings" }], "S", ["Way of Kings"])).toEqual([]);
  });
});

describe("mapLimited", () => {
  it("keeps order and never runs more than the limit at once", async () => {
    let live = 0, peak = 0;
    const out = await mapLimited([1, 2, 3, 4, 5], 2, async (n) => {
      live++; peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 5));
      live--;
      return n * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10]);
    expect(peak).toBe(2);
  });
});
