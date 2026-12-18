import type { DeltaLogEntry } from "./types";

export function forecastLabel(entry: DeltaLogEntry) {
  switch (entry.forecast_source) {
    case "live": return "Forecast at finish";
    case "workbook": return "Historical workbook forecast";
    case "reconstructed": return "Later reconstruction";
    default: return "Recorded forecast";
  }
}
