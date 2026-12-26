import type { ScoreAnchorBand } from "./types";

/** First problem with a typed rating scale, or null. Bands arrive weakest reaction first,
 *  so values may not fall along them: that would reorder books rather than re-price them
 *  (the server refuses it too). */
export function scaleProblem(bands: Pick<ScoreAnchorBand, "key" | "label">[], raw: Record<string, string>): string | null {
  let prev = -Infinity;
  for (const b of bands) {
    const v = parseFloat(raw[b.key] ?? "");
    if (!Number.isFinite(v) || v < 0 || v > 10) return `Give “${b.label}” a number between 0 and 10.`;
    if (v < prev) return `“${b.label}” can’t be worth less than a weaker reaction.`;
    prev = v;
  }
  return null;
}
