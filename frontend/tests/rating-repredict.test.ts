import { describe, expect, it } from "vitest";
import { ratingRepredictNote } from "@/lib/use-rating-repredict";
import type { RepredictReport } from "@/lib/types";

const report = (affected: number, level = 0) => ({
  affected: Array.from({ length: affected }, (_, i) => ({ title: `Book ${i}` })),
  level: level ? { checked: 80, updated: level, deferred: 0, mean_d_wa: 0.1 } : null,
}) as unknown as RepredictReport;

describe("the line after a changed rating", () => {
  it("counts every prediction that was rewritten", () => {
    expect(ratingRepredictNote(report(1))).toBe("Updated 1 To-Read prediction.");
    expect(ratingRepredictNote(report(4))).toBe("Updated 4 To-Read predictions.");
    expect(ratingRepredictNote(report(2, 10))).toBe("Updated 12 To-Read predictions.");
  });
  it("says so when nothing moved, or the pass had no report", () => {
    expect(ratingRepredictNote(report(0))).toBe("No To-Read predictions needed to change.");
    expect(ratingRepredictNote(null)).toBe("No To-Read predictions needed to change.");
  });
});
