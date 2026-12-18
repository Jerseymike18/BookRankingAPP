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
