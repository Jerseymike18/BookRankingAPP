import { expect, it } from "vitest";
import { COMPONENTS, componentTrend } from "@/lib/analytics";
import type { Book } from "@/lib/types";

it("compares the latest qualifying years and skips undated and unscored ratings", () => {
  const group = (year_read: number | null, Plot: number) =>
    Array.from({ length: 4 }, () => ({ year_read, components: { Story: { Plot } }, title: "Test", genre: "", author: "", wa: Plot, rank: 1, year: null, series: "", series_number: null, words: null, category_avgs: {} } satisfies Book));
  expect(componentTrend([...group(2023, 9), ...group(2021, 6), ...group(null, 7),
    ...group(2024, 0), ...group(2022, 8), ...group(2025, 5).slice(1)], COMPONENTS[0]))
    .toEqual([{year: 2022, count: 4, average: 8}, {year: 2023, count: 4, average: 9}]);
});
