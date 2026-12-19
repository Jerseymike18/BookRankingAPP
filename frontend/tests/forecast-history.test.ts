import { expect, it } from "vitest";
import { forecastLabel } from "@/lib/forecast-history";

it("does not imply a reconstructed or unclassified score was a live prediction", () => {
  const entry = { id: 1, title: "Test", logged_at: "", read_year: null, read_month: null,
    pred_wa: 8, act_wa: 9, d_wa: 1 };
  expect(forecastLabel(entry)).toBe("Recorded forecast");
  expect(forecastLabel({ ...entry, forecast_source: "live" })).toBe("Forecast at finish");
  expect(forecastLabel({ ...entry, forecast_source: "workbook" })).toBe("Historical workbook forecast");
  expect(forecastLabel({ ...entry, forecast_source: "reconstructed" })).toBe("Later reconstruction");
});

import { largestMiss, liveSummary, ratingGap, recordedRange } from "@/lib/forecast-history";
const live = { id: 1, title: "Sample", logged_at: "", read_year: null, read_month: null,
  pred_wa: 7, act_wa: 8, d_wa: 1, forecast_source: "live", ci_low: 6, ci_high: 8 };

it("uses actual minus forecast and only recorded component pairs", () => {
  expect(ratingGap(live)).toBe(1);
  expect(ratingGap({ ...live, act_wa: null })).toBeNull();
  expect(largestMiss({ ...live, pred_Plot: 10, act_Plot: 7, act_Prose: 2 }, ["Plot", "Prose"])).toEqual({ name: "Plot", gap: -3 });
});

it("keeps unclassified, workbook and reconstructed forecasts out of live figures", () => {
  const rows = [live, { ...live, id: 2, act_wa: 5, ci_low: null },
    ...["workbook", "reconstructed", "unknown"].map(forecast_source => ({ ...live, forecast_source }))];
  expect(liveSummary(rows)).toMatchObject({ count: 2, eligible: 1, inside: 1, error: 1.5 });
  expect(liveSummary([]).error).toBeNull();
  expect(recordedRange({ ...live, ci_low: 9 })).toBeNull();
  expect(recordedRange({ ...live, act_wa: 5 })?.inside).toBe(false);
});
