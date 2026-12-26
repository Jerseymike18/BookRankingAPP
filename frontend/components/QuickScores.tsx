"use client";

import ScoreScale from "@/components/ScoreScale";
import { fillCategory, quickValue } from "@/lib/quick-rating";
import type { BookKind } from "@/lib/types";
import { WB_CATEGORY, rateScoreCategory, useWorldbuildingGenres } from "@/lib/worldbuilding";

/** The Quick rating form: one scale per category, each filling all of that
 *  category's component scores (lib/quick-rating). Add a Book and the import. */
export default function QuickScores({ categories, scores, onScores, kind, genre }: {
  categories: Record<string, string[]>;
  scores: Record<string, string>;
  onScores: (changed: Record<string, string>) => void;
  kind: BookKind;
  /** A genre without worldbuilding isn't asked for it. */
  genre: string;
}) {
  const wb = useWorldbuildingGenres();
  return (
    <div className="grid gap-x-6 gap-y-3"
      style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(15rem, 100%), 1fr))" }}>
      {Object.entries(categories).filter(([cat]) => rateScoreCategory(cat, genre, wb, kind)).map(([cat, comps]) => {
        const { value, mixed } = quickValue(comps, scores);
        return (
          <div key={cat}>
            <ScoreScale
              label={cat}
              value={value}
              optional={kind === "fiction" && cat === WB_CATEGORY}
              // Leaving the box re-sends the number it shows; for a category
              // scored in detail that would flatten the parts to their average.
              onChange={(raw) => { if (!mixed || raw !== value) onScores(fillCategory(comps, raw)); }}
            />
            {mixed && (
              <p className="mt-1 text-xs" style={{ color: "var(--color-faint)" }}>
                {value ? "Average of your detailed scores." : "Partly scored in Detailed."} Changing it replaces them.
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
