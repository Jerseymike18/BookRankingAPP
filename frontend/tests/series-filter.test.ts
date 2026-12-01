import { describe, expect, it } from "vitest";
import { seriesOptions, bySeriesNumber } from "../lib/series-filter";

describe("seriesOptions", () => {
  it("lists each series once, A→Z, with counts, skipping standalones", () => {
    expect(seriesOptions([
      { series: "Red Rising" }, { series: "" }, { series: "Cosmere" }, { series: "Red Rising" },
    ])).toEqual([{ name: "Cosmere", count: 1 }, { name: "Red Rising", count: 2 }]);
  });
});

describe("bySeriesNumber", () => {
  it("orders by number with unnumbered last", () => {
    const xs = [{ series: "a", series_number: null }, { series: "a", series_number: 3 }, { series: "a", series_number: 1 }];
    expect([...xs].sort(bySeriesNumber).map((x) => x.series_number)).toEqual([1, 3, null]);
  });
});
