/** QUICK RATING — one score per category instead of one per component.
 *
 *  There is no separate quick rating in the database: a category's score fills
 *  every one of its components, so saving, ranking, drafts, later edits and
 *  predictions all treat the book like any other. (Replayed over the owner's
 *  library, predictions trained on quick ratings miss by the same amount as on
 *  detailed ones; leaving those books out is what hurts.) Entry only: no score
 *  is computed here beyond the average shown for a category already rated in
 *  detail. */

export type RatingMode = "quick" | "detailed";

export const RATING_MODES = [
  { id: "quick", label: "Quick" },
  { id: "detailed", label: "Detailed" },
] as const satisfies readonly { id: RatingMode; label: string }[];

/** Same bar as genre_affinity.MIN_LIBRARY_BOOKS ("library big enough"). */
export const QUICK_BELOW_BOOKS = 15;

/** The form Add a Book opens on, from how many books the reader has rated. */
export const openingRatingMode = (rated: number): RatingMode =>
  rated < QUICK_BELOW_BOOKS ? "quick" : "detailed";

type Raw = Record<string, string>;
type Categories = Record<string, string[]>;

const text = (scores: Raw, comp: string) => (scores[comp] ?? "").trim();

/** What a category's one scale shows. `mixed` = its parts were scored
 *  separately, so the value is only their average (blank until all are in). */
export function quickValue(comps: string[], scores: Raw): { value: string; mixed: boolean } {
  const vals = comps.map((c) => text(scores, c));
  if (vals.every((v) => v === vals[0])) return { value: scores[comps[0]] ?? "", mixed: false };
  const nums = vals.map(parseFloat);
  if (nums.some((n) => !Number.isFinite(n))) return { value: "", mixed: true };
  const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
  return { value: String(Math.round(mean * 10) / 10), mixed: true };
}

/** The component scores one category score stands for. */
export const fillCategory = (comps: string[], value: string): Raw =>
  Object.fromEntries(comps.map((c) => [c, value]));

/** Has any category been scored part by part? Then Quick would hide real work,
 *  so a restored draft opens on Detailed. */
export const hasDetail = (categories: Categories, scores: Raw): boolean =>
  Object.values(categories).some((comps) => quickValue(comps, scores).mixed);

/** The categories still short of a required score, for the progress count and
 *  the error. `required` is the form's own list of required components. */
export const missingCategories = (
  categories: Categories, required: string[], parsed: Record<string, number>,
): string[] =>
  Object.entries(categories)
    .filter(([, comps]) => comps.some((c) => required.includes(c) && parsed[c] === undefined))
    .map(([cat]) => cat);

/** The categories that need a score at all (worldbuilding only in a genre that has it). */
export const requiredCategories = (categories: Categories, required: string[]): string[] =>
  missingCategories(categories, required, {});

/** Whether a saved book was rated with one score per category: every category
 *  that is scored (0 = not scored) carries a single number across its parts. */
export function isQuickRated(categories: (number | null | undefined)[][]): boolean {
  const scored = categories.filter((vals) => vals.some((v) => (v ?? 0) > 0));
  return scored.length > 1 && scored.every((vals) => vals.every((v) => v === vals[0]));
}

