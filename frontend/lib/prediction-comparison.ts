import { COMPONENT_CATEGORIES_BY_KIND } from "./component-schema";
import type { Book, BookKind } from "./types";

type Prediction = Pick<Book, "title" | "author" | "genre" | "words" | "series" | "series_number" | "category_avgs"> & {
  wa: number | null;
  predicted_rank: number | null;
  components: Record<string, number | null>;
  wa_low?: number | null;
  wa_high?: number | null;
  interval_stale?: boolean;
  interval_label?: string | null;
};

export type ComparisonBook = Book & {
  prediction?: { range: string; mood: number | null; low?: number | null; high?: number | null };
};

// Adapt the queue's flat components to the existing comparison. No rescoring.
export function comparisonBook(rec: Prediction, kind: BookKind, mood: number | null): ComparisonBook | null {
  if (rec.wa == null || !Number.isFinite(rec.wa) || rec.predicted_rank == null) return null;
  const low = rec.wa_low, high = rec.wa_high;
  const label = kind === "fiction" ? "80% range" : "Directional range";
  const range = low == null || high == null ? "Range unavailable"
    : `${label} ${low.toFixed(2)}–${high.toFixed(2)}${rec.interval_stale ? " (stale)" : ""}`;
  return {
    ...rec, rank: rec.predicted_rank, wa: rec.wa, year: null, year_read: null,
    components: Object.fromEntries(Object.entries(COMPONENT_CATEGORIES_BY_KIND[kind]).map(([cat, keys]) =>
      [cat, Object.fromEntries(keys.map(k => [k, rec.components[k] ?? null]))])),
    prediction: { range, mood, low, high },
  };
}

export function tradeoff(a: ComparisonBook, b: ComparisonBook) {
  const x = a.prediction, y = b.prediction;
  if (!x || !y) return null;
  const overlap = x.low != null && x.high != null && y.low != null && y.high != null &&
    x.low <= y.high && y.low <= x.high;
  const moodPick = x.mood != null && y.mood != null && Math.abs(x.mood - y.mood) >= 0.005
    ? (x.mood > y.mood ? a : b) : null;
  return { overlap, moodPick };
}
