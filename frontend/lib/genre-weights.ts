import type { EffectiveWeights, GenreWeights } from "@/lib/types";

/**
 * GENRE EDITOR — the pure half of components/GenreSheet.tsx. A genre's stored
 * weights (shares summing to 1) are shown on the app's 0–10 scales: 10 = counts
 * most, 0 = doesn't count. The server normalizes whatever is sent, so only the
 * proportions matter. Nothing here computes a score.
 */

export type Scale = Record<string, string>;

const parse = (s: string | undefined) => {
  const v = parseFloat(s ?? "");
  return Number.isFinite(v) && v > 0 ? v : 0;
};

/** Stored weights → 0–10 positions, the largest at 10. */
export function toScale(weights: Record<string, number>): Scale {
  const max = Math.max(0, ...Object.values(weights));
  return Object.fromEntries(Object.entries(weights).map(([k, w]) =>
    [k, max > 0 ? String(Math.round((w / max) * 100) / 10) : "0"]));
}

/** 0–10 positions → weights to send. A scale the reader hasn't moved keeps its
 *  exact stored proportion, so nudging one never rounds the others. */
export function fromScale(scale: Scale, stored: Record<string, number>): Record<string, number> {
  const start = toScale(stored);
  const max = Math.max(0, ...Object.values(stored));
  return Object.fromEntries(Object.keys(scale).map((k) =>
    [k, scale[k] === start[k] && max > 0 ? (stored[k] / max) * 10 : parse(scale[k])]));
}

export function shares(weights: Record<string, number>): Record<string, number> {
  const sum = Object.values(weights).reduce((a, b) => a + b, 0);
  return Object.fromEntries(Object.entries(weights).map(([k, w]) => [k, sum > 0 ? (w / sum) * 100 : 0]));
}

export const scaleChanged = (a: Scale, b: Scale) =>
  Object.keys(a).some((k) => parse(a[k]) !== parse(b[k]));

export const scaleEmpty = (s: Scale) => Object.values(s).every((v) => parse(v) === 0);

/** Categories worth showing: one with no components to score and no weight can
 *  only drag a book's score down if it's raised, so it isn't offered. */
export function editableCategories(g: GenreWeights, order: string[]): string[] {
  const scored = new Set(g.categories.map((c) => c.category));
  return order.filter((c) => scored.has(c) || (g.category_weights.effective[c] ?? 0) > 0);
}

/** Why a name can't be used, or null. Mirrors db_write._clean_genre_name. */
export function genreNameProblem(name: string, taken: readonly string[]): string | null {
  const n = name.trim().replace(/\s+/g, " ");
  if (!n) return "Give the genre a name.";
  if (n.length > 60) return "Keep the name to 60 characters.";
  if (/[/\\]/.test(n)) return "Leave slashes out of the name.";
  const clash = taken.find((g) => g.toLowerCase() === n.toLowerCase());
  return clash ? `You already have “${clash}”.` : null;
}

const words = (s: string): string[] => s.toLowerCase().match(/[a-z]{3,}/g) ?? [];

/** The genre a new one most likely starts like: the one sharing its last words
 *  ("Cozy Mystery" → Mystery), or null when nothing matches. */
export function suggestBase(name: string, genres: readonly string[]): string | null {
  const mine = words(name);
  let best: string | null = null;
  let bestScore = 0;
  for (const g of genres) {
    const theirs = words(g);
    const hits = theirs.filter((w) => mine.includes(w));
    if (hits.length === 0) continue;
    // Later words name the genre, earlier ones qualify it; prefer fewer extras.
    const score = Math.max(...hits.map((w) => mine.indexOf(w) + 1)) * 10 + hits.length * 2 - theirs.length;
    if (score > bestScore) { best = g; bestScore = score; }
  }
  return best;
}

/** "Mostly Story and Character" — what a genre leans on, for its row. */
export function leanText(g: GenreWeights): string {
  const s = shares(g.category_weights.effective);
  const top = Object.keys(s).filter((k) => s[k] > 0).sort((a, b) => s[b] - s[a]);
  if (top.length === 0) return "";
  if (top.length === 1) return `Only ${top[0]}`;
  if (s[top[0]] - s[top[top.length - 1]] < 1) return "Everything counts equally";
  return `Mostly ${top[0]} and ${top[1]}`;
}

export const isCustomized = (g: GenreWeights) =>
  !g.custom && (g.category_weights.customized || g.categories.some((c) => c.customized));

export const genreNames = (d: EffectiveWeights) => d.genres.map((g) => g.genre);
