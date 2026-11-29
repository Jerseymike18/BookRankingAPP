"use client";

import BookCover, { CoverScore, TierTag } from "@/components/BookCover";
import { tierBadgeFill, tierCircleStyle, tierSpineClass } from "@/lib/tier-tint";
import type { BookStanding, StandingNeighbour } from "@/lib/api";

/**
 * "Where it landed" — after a save, the new book shown in its slot between the
 * books directly above and below it. Every number comes from the server's
 * standing (the engine's WA and rank); nothing is computed here.
 */
export function LandingLadder({
  title,
  author,
  standing,
  predicted = false,
}: {
  title: string;
  author: string;
  standing: BookStanding;
  /** A prediction, not a save: "Would land around #N". */
  predicted?: boolean;
}) {
  const { above, below, rank, of, tier } = standing;
  if (!above && !below) return null;
  const cls = tier ? tierSpineClass(tier) : undefined;
  const fill = cls ? tierBadgeFill(cls, standing.tier_index ?? 0, standing.tier_count ?? 1) : null;
  return (
    <div
      className="rounded-xl overflow-hidden mb-4 page-enter"
      style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
    >
      <p className="px-4 pt-3 pb-2 text-xs font-semibold" style={{ color: "var(--color-muted)" }}>
        {predicted
          ? rank === 1 ? "Would be your new #1" : `Would land around #${rank}`
          : rank === 1 ? "New #1" : `Landed at #${rank}`}{" "}
        of {of}
        {tier ? ` · ${tier} tier` : ""}
      </p>
      <ul>
        {above && <Neighbour n={above} />}
        <li
          className="flex items-center gap-3 px-4 py-2.5"
          style={{ background: "var(--color-surface-2)" }}
        >
          <span className="rank-num is-podium">{rank}</span>
          <CoverScore
            title={title}
            author={author}
            score={standing.wa.toFixed(2)}
            badgeStyle={tierCircleStyle(standing)}
            className="w-10"
          />
          <span className="min-w-0 flex-1">
            <span className="block font-display font-semibold text-sm leading-snug line-clamp-2" style={{ color: "var(--color-ink)" }}>
              {title}
            </span>
            <span className="block text-xs mt-0.5 truncate" style={{ color: "var(--color-muted)" }}>
              {tier && fill && (
                <>
                  <TierTag tier={tier} fill={fill} />{" "}
                </>
              )}
              {author}
            </span>
          </span>
        </li>
        {below && <Neighbour n={below} />}
      </ul>
    </div>
  );
}

function Neighbour({ n }: { n: StandingNeighbour }) {
  return (
    <li className="flex items-center gap-3 px-4 py-2" style={{ borderTop: "1px solid var(--color-rule)" }}>
      <span className="rank-num">{n.rank}</span>
      <BookCover title={n.title} author={n.author} className="w-7 ml-1.5 mr-1.5" />
      <span className="min-w-0 flex-1">
        <span className="block font-display text-sm leading-snug truncate" style={{ color: "var(--color-ink)" }}>
          {n.title}
        </span>
        <span className="block text-xs truncate" style={{ color: "var(--color-faint)" }}>{n.author}</span>
      </span>
      <span className="shrink-0 text-sm font-semibold tabular-nums" style={{ color: "var(--color-muted)" }}>
        {n.wa.toFixed(2)}
      </span>
    </li>
  );
}
