"use client";

import { useEffect, useState } from "react";
import { fetchWorldbuildingGenres } from "@/lib/api";
import type { BookKind } from "@/lib/types";

/**
 * WORLDBUILDING — by genre: a category like any other where the genre has it, and not
 * there at all where it doesn't. A fiction genre whose (effective)
 * Worldbuilding weight is 0 has no worldbuilding to score: the predictor masks the
 * three components to the 0 "not scored" sentinel (research_predict.
 * mask_worldbuilding), so the UI neither shows them on a book's card nor asks for
 * them when rating one. The genre list comes from GET /api/worldbuilding-genres,
 * fetched once per page visit and shared. Presentation only.
 */
export const WB_CATEGORY = "Worldbuilding";
export const WB_COMPONENTS = ["Depth2", "Integration", "Originality"] as const;

/** null = not known yet (or unavailable). */
export type WorldbuildingGenres = ReadonlySet<string> | null;

/** Whether a fiction book in `genre` has worldbuilding. Unknown list → assume yes,
 *  so nothing disappears before the list loads; nonfiction never does. */
export function genreHasWorldbuilding(
  genre: string | null | undefined,
  wb: WorldbuildingGenres,
  kind: BookKind = "fiction",
): boolean {
  if (kind !== "fiction") return false;
  if (!wb) return true;
  return wb.has((genre ?? "").trim());
}

const unscored = (v: unknown) => v === null || v === undefined || v === "" || v === 0 || v === "0";

/** Whether to SHOW a category on a book's card: never Worldbuilding for a genre
 *  without it, nor an all-unscored Worldbuilding (stored 0 = not scored). */
export function showScoreCategory(
  cat: string,
  genre: string | null | undefined,
  wb: WorldbuildingGenres,
  values?: Record<string, unknown> | null,
  kind: BookKind = "fiction",
): boolean {
  if (kind !== "fiction" || cat !== WB_CATEGORY) return true;
  if (!genreHasWorldbuilding(genre, wb, kind)) return false;
  if (values && Object.values(values).every(unscored)) return false;
  return true;
}

/** Whether a rating FORM asks for this category (no values check: an empty form). */
export function rateScoreCategory(
  cat: string,
  genre: string | null | undefined,
  wb: WorldbuildingGenres,
  kind: BookKind = "fiction",
): boolean {
  return kind !== "fiction" || cat !== WB_CATEGORY || genreHasWorldbuilding(genre, wb, kind);
}

/** The components a new book must have scored: everything the form shows. Worldbuilding
 *  counts when the genre has it (a blank one is saved as "not scored" and drags the score
 *  down); while the genre list is unknown it is shown but not insisted on. */
export function requiredComponents(
  categories: Record<string, string[]>,
  genre: string | null | undefined,
  wb: WorldbuildingGenres,
  kind: BookKind = "fiction",
): string[] {
  return Object.entries(categories)
    .filter(([cat]) => kind !== "fiction" || cat !== WB_CATEGORY || (wb !== null && genreHasWorldbuilding(genre, wb, kind)))
    .flatMap(([, comps]) => comps);
}

let cached: Promise<ReadonlySet<string> | null> | null = null;
function load(): Promise<ReadonlySet<string> | null> {
  if (!cached) {
    cached = fetchWorldbuildingGenres()
      .then((g) => new Set(g) as ReadonlySet<string>)
      .catch(() => {
        cached = null;          // retry on the next mount
        return null;
      });
  }
  return cached;
}

const listeners = new Set<() => void>();
/** A genre was added or re-weighted: fetch the list again, everywhere it's shown. */
export function refreshWorldbuildingGenres(): void {
  cached = null;
  listeners.forEach((f) => f());
}

/** The reader's worldbuilding genres (null until loaded / if unavailable). */
export function useWorldbuildingGenres(): WorldbuildingGenres {
  const [wb, setWb] = useState<WorldbuildingGenres>(null);
  useEffect(() => {
    let live = true;
    const pull = () => { load().then((s) => live && setWb(s)); };
    pull();
    listeners.add(pull);
    return () => { live = false; listeners.delete(pull); };
  }, []);
  return wb;
}
