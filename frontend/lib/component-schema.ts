import type { BookKind } from "@/lib/types";

/** Each category's components, in display order, per track — the scoring
 *  schema as the UI lays it out (CLAUDE.md "Scoring model"). Shared by Add a
 *  Book and the To-Read sort picker. app/import keeps its own copy on purpose
 *  (self-contained onboarding); keep the two in sync if the schema changes. */
export const COMPONENT_CATEGORIES_BY_KIND: Record<BookKind, Record<string, string[]>> = {
  fiction: {
    Story: ["Plot", "Entertainment", "Action", "Ending"],
    Character: ["Depth", "Emotional Impact", "Motivations"],
    Aesthetics: ["Prose", "Narration"],
    Theme: ["Insights", "Thought-Provokingness"],
    Worldbuilding: ["Depth2", "Integration", "Originality"],
  },
  nonfiction: {
    Substance: ["Informativeness", "Accuracy", "Originality"],
    Reasoning: ["Argumentation", "Evidence"],
    Exposition: ["Clarity", "Structure"],
    Aesthetics: ["Prose", "Voice"],
    Impact: ["Insights", "Thought-Provokingness", "Entertainment"],
  },
};

/** Sort key for one component — namespaced so "comp:Depth" can't collide with
 *  a category or meta key. */
export const compSortKey = (comp: string) => `comp:${comp}`;

/** Plain mean of the scored (non-zero) values — used only to SORT series by a
 *  category or component (the average of the reader's ratings across a
 *  series' books). Display/sort only: the series score is views.py's model and
 *  is never recomputed here. A stored 0 means "not scored" and is skipped. */
export function meanScored(vals: (number | null | undefined)[]): number | null {
  const xs = vals.filter((v): v is number => v != null && v !== 0 && Number.isFinite(v));
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}
