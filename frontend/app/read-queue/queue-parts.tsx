"use client";

/**
 * Pieces the To-Read page (ReadQueueClient / NonfictionReadQueueClient) and the
 * Up Next editor (UpNextQueue / NonfictionUpNextQueue) both use. Presentation only.
 */

import { useEffect, useState } from "react";
import { fetchRecommendationBlurb } from "@/lib/api";
import { componentLabel } from "@/lib/format";
import { showScoreCategory, useWorldbuildingGenres } from "@/lib/worldbuilding";
import ScoreTile, { SCORE_GRID_STYLE } from "@/components/ScoreTile";
import { whyView, type WhyBlock } from "@/lib/why-score";
import { amazonSearchUrl } from "@/lib/buy-link";

// Destructive-action red — the same value the fiction Read-Queue page uses; there
// is no design token for it (see globals.css). Kept identical for consistency.
export const DANGER = "var(--color-danger)";

export function formatWords(words: number | null): string | null {
  if (!words) return null;
  if (words >= 1_000_000) return `${(words / 1_000_000).toFixed(1)}M`;
  if (words >= 1_000) return `${Math.round(words / 1_000)}K`;
  return `${words}`;
}

/** The 80% prediction range "7.9–9.6", or null when no interval is present. The
 *  point WA is a shrunk expected value; this shows the calibrated spread. */
export function formatInterval(rec: { wa_low?: number | null; wa_high?: number | null }): string | null {
  if (rec.wa_low == null || rec.wa_high == null) return null;
  return `${rec.wa_low.toFixed(2)}–${rec.wa_high.toFixed(2)}`;
}

/* ── Blurbs (fiction) ─────────────────────────────────────────────────── */

/** A recommendation's blurb, pulled on demand.
 *
 *  The list is fetched without blurbs (they are ~40% of that payload), so a card
 *  pulls its one blurb when it opens. `undefined` means "not loaded"; `""` means
 *  "loaded, there isn't one" — the distinction is what keeps the Generate button
 *  from flashing before the real answer arrives. Callers that DO ship blurbs
 *  inline — the static snapshot, the public-profile view — hand us a string, so
 *  this never fires for them (and must not: it would read the VIEWER's own
 *  recommendations, not the profile owner's). Shared by the Recommendations and
 *  Queue tabs so the two can't disagree about a book's blurb. */
export function useLazyBlurb(title: string, initial: string | undefined) {
  const [blurb, setBlurb] = useState(initial);
  const [loading, setLoading] = useState(initial === undefined);
  useEffect(() => {
    if (initial !== undefined) return;
    let live = true;
    fetchRecommendationBlurb(title)
      .then((b) => { if (live) setBlurb(b); })
      .catch(() => { if (live) setBlurb(""); })   // fall back to "no blurb yet"
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [title, initial]);
  return { blurb, setBlurb, loading };
}

export function BlurbBlock({ blurb }: { blurb: string | undefined }) {
  if (!blurb) return null;
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-widest mb-1" style={{ color: "var(--color-muted)" }}>
        Blurb
      </p>
      <p className="text-sm leading-relaxed" style={{ color: "var(--color-ink)" }}>
        {blurb}
      </p>
    </div>
  );
}

/* ── Component scores ─────────────────────────────────────────────────── */

/* A component the app has no score for. 0 is the "not scored" sentinel used
   throughout (RankingsView already renders a stored 0 as "—"), and the predictor
   masks the three worldbuilding components to it for genres that have no
   worldbuilding. One convention covers both. */
export function isUnscored(v: number | null | undefined): v is null | undefined {
  return v === null || v === undefined || v === 0;
}

export function ComponentScores({ components, genre }: { components: Record<string, number | null>; genre: string }) {
  const wb = useWorldbuildingGenres();
  // Group by category order matching the Python engine
  const CATEGORIES: Record<string, string[]> = {
    Story:         ["Plot", "Entertainment", "Action", "Ending"],
    Character:     ["Depth", "Emotional Impact", "Motivations"],
    Aesthetics:    ["Prose", "Narration"],
    Theme:         ["Insights", "Thought-Provokingness"],
    Worldbuilding: ["Depth2", "Integration", "Originality"],
  };
  const CAT_ORDER = ["Story", "Character", "Aesthetics", "Theme", "Worldbuilding"];

  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--color-muted)" }}>
        Component Scores
      </p>
      {CAT_ORDER.map((cat) => {
        const comps = CATEGORIES[cat];
        // 0 is the app-wide "not scored" component sentinel (RankingsView renders
        // a stored 0 as "—"), and the predictor masks worldbuilding to it for
        // genres that have none (research_predict.mask_worldbuilding). So an
        // all-zero category is an absent one — drop it rather than showing three
        // 0.0 tiles, which read as "terrible worldbuilding" instead of "none".
        const hasAny = comps.some((c) => !isUnscored(components[c]));
        if (!hasAny) return null;
        // …and a genre without worldbuilding never shows it, whatever is stored.
        if (!showScoreCategory(cat, genre, wb)) return null;
        return (
          <div key={cat}>
            <p className="text-xs uppercase tracking-wider mb-1.5" style={{ color: "var(--color-faint)" }}>
              {cat}
            </p>
            <div
              className="grid gap-1.5"
              style={SCORE_GRID_STYLE}
            >
              {comps.map((comp) => {
                const v = components[comp];
                return (
                  <ScoreTile key={comp} label={componentLabel(comp)} value={isUnscored(v) ? null : v} />
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}


/* ── Nonfiction schema: 12 components across 5 categories (2026 redesign; mirrors
 *    nonfiction_engine.NONFICTION_CATEGORY_ORDER + the DB component→category map). ── */
export const NF_CATEGORIES: Record<string, string[]> = {
  Substance:  ["Informativeness", "Accuracy", "Originality"],
  Reasoning:  ["Argumentation", "Evidence"],
  Exposition: ["Clarity", "Structure"],
  Aesthetics: ["Prose", "Voice"],
  Impact:     ["Insights", "Thought-Provokingness", "Entertainment"],
};
export const NF_CAT_ORDER = ["Substance", "Reasoning", "Exposition", "Aesthetics", "Impact"] as const;

/* ── Component scores (grouped by the 3 nonfiction categories) ─────────── */
export function NonfictionComponentScores({ components }: { components: Record<string, number | null> }) {
  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--color-muted)" }}>
        Component Scores
      </p>
      {NF_CAT_ORDER.map((cat) => {
        const comps = NF_CATEGORIES[cat];
        const hasAny = comps.some((c) => components[c] !== null && components[c] !== undefined);
        if (!hasAny) return null;
        return (
          <div key={cat}>
            <p className="text-xs uppercase tracking-wider mb-1.5" style={{ color: "var(--color-faint)" }}>
              {cat}
            </p>
            <div className="grid gap-1.5" style={SCORE_GRID_STYLE}>
              {comps.map((comp) => (
                <ScoreTile key={comp} label={componentLabel(comp, "nonfiction")} value={components[comp]} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ── Why this score (fiction) ─────────────────────────────────────────── */

/** Where a predicted score comes from: the reader's average for the genre, then
 *  each category's pull up or down from it, plus what they've read by the author.
 *  Every number comes from the server's `why` block (score_explain.py). */
export function WhyThisScore({ why, genre, wa }: { why?: WhyBlock; genre: string; wa: number }) {
  const v = whyView(why, genre, wa);
  if (!v) return null;
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-widest mb-1.5" style={{ color: "var(--color-muted)" }}>
        Why this score
      </p>
      <p className="text-sm leading-relaxed" style={{ color: "var(--color-ink)" }}>
        {v.baseline}
        {v.gap && (
          <>
            {" "}This one is predicted <strong>{wa.toFixed(2)}</strong>, <strong>{v.gap}</strong>.
          </>
        )}
        {" "}{v.author}
      </p>
      {v.pulls.length > 0 && (
        <div className="mt-2 space-y-1">
          {v.pulls.map((p) => {
            const up = p.value >= 0;
            const pct = v.maxPull > 0 ? (Math.abs(p.value) / v.maxPull) * 50 : 0;
            return (
              <div key={p.category} className="grid items-center gap-2 text-xs" style={{ gridTemplateColumns: "6.5rem 1fr 3rem" }}>
                <span style={{ color: "var(--color-muted)" }}>{p.category}</span>
                <span className="relative block h-1.5 rounded-full" style={{ background: "var(--color-rule)" }}>
                  <span
                    className="absolute top-0 h-full rounded-full"
                    style={{
                      background: up ? "var(--color-sage)" : "var(--color-warning)",
                      left: up ? "50%" : `${50 - pct}%`,
                      width: `${pct}%`,
                    }}
                  />
                </span>
                <span className="text-right tabular-nums font-semibold" style={{ color: up ? "var(--color-sage)" : "var(--color-warning)" }}>
                  {p.label}
                </span>
              </div>
            );
          })}
        </div>
      )}
      {v.adjust && (
        <p className="mt-1.5 text-xs" style={{ color: "var(--color-faint)" }}>
          Includes a small-library adjustment of {v.adjust}.
        </p>
      )}
    </div>
  );
}

/* ── Buy link ─────────────────────────────────────────────────────────── */

/** "Buy on Amazon ↗" — an Amazon books search for the book, in a new tab. */
export function BuyLink({ title, author }: { title: string; author: string }) {
  return (
    <div>
      <a
        href={amazonSearchUrl(title, author)}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-quiet inline-flex items-center gap-1 text-sm px-3 py-1.5 rounded-lg no-underline"
        style={{ color: "var(--color-sage)" }}
      >
        Buy on Amazon <span aria-hidden="true">↗</span>
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    </div>
  );
}
