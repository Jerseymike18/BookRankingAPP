"use client";

import { useFmtScore } from "@/lib/use-appearance";
import BookCover, { TierTag } from "@/components/BookCover";
import { tierBadgeFill, tierSpineClass } from "@/lib/tier-tint";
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
  compact = false,
}: {
  title: string;
  author: string;
  standing: BookStanding;
  /** A prediction, not a save: "Would land around #N". */
  predicted?: boolean;
  /** The rows alone, for a page that already states the rank. A prediction's
   *  own book is left out there; a finished book sits between its neighbours. */
  compact?: boolean;
}) {
  const fmt = useFmtScore();
  const { above, below, rank, of, tier } = standing;
  if (!above && !below) return null;
  const cls = tier ? tierSpineClass(tier) : undefined;
  const fill = cls ? tierBadgeFill(cls, standing.tier_index ?? 0, standing.tier_count ?? 1) : null;
  // This book: the same row shape as its neighbours (rank · cover · title ·
  // score), set apart by its tint, a sage rank and a bold score.
  const self = (
    <li className={`ladder-self flex items-center gap-3 px-4 py-2.5${compact ? " rounded-xl" : ""}`} style={{ background: "var(--color-surface-2)" }}>
      <span className="ladder-rank" style={{ color: "var(--color-sage)" }}>{rank}</span>
      <BookCover title={title} author={author} className="w-9" />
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
      <span className="shrink-0 font-display text-base font-bold tabular-nums" style={{ color: "var(--color-sage)" }}>
        {fmt(standing.wa)}
      </span>
    </li>
  );
  if (compact) return (
    <section>
      <h3 className="text-xs font-semibold mb-2">Nearby in your rankings</h3>
      <ul>
        {above && <Neighbour n={above} />}
        {!predicted && self}
        {below && <Neighbour n={below} />}
      </ul>
    </section>
  );
  // A saved book that lands at #1 or in S+ gets a small moment: the card is
  // ringed in its tier's colour and a light sweeps across its row once.
  const celebrate = !predicted && (rank === 1 || tier === "S+");
  return (
    <div
      className={`rounded-xl overflow-hidden mb-4 page-enter${celebrate ? " ladder-celebrate" : ""}`}
      style={{
        background: "var(--color-surface)",
        boxShadow: "var(--shadow-card)",
        ...(celebrate ? ({ "--accent": fill ?? "var(--color-sage)" } as React.CSSProperties) : {}),
      }}
    >
      <p className="ladder-head px-4 pt-3 pb-2 text-xs font-semibold" style={{ color: "var(--color-muted)" }}>
        {predicted
          ? rank === 1 ? "Would be your new #1" : `Would land around #${rank}`
          : rank === 1 ? "Your new #1" : tier === "S+" ? `Into S+ · landed at #${rank}` : `Landed at #${rank}`}{" "}
        of {of}
        {tier && !(celebrate && tier === "S+") ? ` · ${tier} tier` : ""}
      </p>
      <ul>
        {above && <Neighbour n={above} />}
        {self}
        {below && <Neighbour n={below} />}
      </ul>
    </div>
  );
}

function Neighbour({ n }: { n: StandingNeighbour }) {
  const fmt = useFmtScore();
  return (
    <li className="flex items-center gap-3 px-4 py-2" style={{ borderTop: "1px solid var(--color-rule)" }}>
      <span className="ladder-rank">{n.rank}</span>
      {/* Same width as the middle row's cover, so the titles line up. */}
      <span className="w-9 shrink-0 flex justify-center">
        <BookCover title={n.title} author={n.author} className="w-7" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-display text-sm leading-snug truncate" style={{ color: "var(--color-ink)" }}>
          {n.title}
        </span>
        <span className="block text-xs truncate" style={{ color: "var(--color-faint)" }}>{n.author}</span>
      </span>
      <span className="shrink-0 text-sm font-semibold tabular-nums" style={{ color: "var(--color-muted)" }}>
        {fmt(n.wa)}
      </span>
    </li>
  );
}
