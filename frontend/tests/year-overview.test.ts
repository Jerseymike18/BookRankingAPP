import { expect, it } from "vitest";
import { yearOverview } from "../lib/year-overview";

const now = { year: 2026, month: 4 };
const book = { year_read: 2026, read_month: 3, genre: "Fantasy", words: 50000, wa: 8 };

it("counts each finish in its year and keeps year-only reads out of monthly bars", () => {
  const data = [{ ...book, earlier_reads: [{ year_read: 2026, read_month: null }, { year_read: 2025, read_month: 2 }] }];
  const current = yearOverview(data, 2026, now);
  expect(current).toMatchObject({ reads: 2, words: 100000, average: 8, pace: 0.5, undated: 1 });
  expect(current.months[2].reads).toBe(1);
  expect(yearOverview(data, 2025, now).pace).toBeCloseTo(1 / 12);
});
it("does not report a genre winner on ties or replace missing scores and counts with zero", () => {
  const missing = { ...book, words: null, wa: 0 };
  const result = yearOverview([missing, { ...missing, genre: "History" }], 2026, now);
  expect(result).toMatchObject({ leader: null, genres: 2, average: null, words: null });
  expect(yearOverview([book, missing], 2026, now)).toMatchObject({ worded: 1, average: 8, leader: ["Fantasy", 2] });
});
