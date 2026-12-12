"use client";

import { useFmtScore } from "@/lib/use-appearance";
import { reducedMotion } from "@/lib/appearance";
import { useState, useCallback, useEffect } from "react";
import BookCover from "@/components/BookCover";
import { tierBadgeFill, tierSpineClass } from "@/lib/tier-tint";

const TIER_COLORS: Record<string, string> = {
  "S+": "var(--color-spine-sp)",
  "S":  "var(--color-spine-s)",
  "A":  "var(--color-spine-a)",
  "B":  "var(--color-spine-b)",
  "C":  "var(--color-spine-c)",
  "D":  "var(--color-spine-d)",
  "F":  "var(--color-spine-f)",
};

/* Boxes are filled like the rankings WA circles (lib/tier-tint tierBadgeFill):
   the tier's colour, deepest for its best book (items arrive best-first), with
   semibold white titles — the fills are tuned so white holds >= 3:1. */

export interface TierItem {
  label: string;
  author?: string;
  /** The book whose cover stands for this item in the cover wall (a series
   *  uses its first volume); defaults to label + author. */
  cover?: { title: string; author: string };
  genre?: string;
  series?: string;
  seriesNumber?: number | null;
  words?: number | null;
  yearRead?: number | null;
  rank?: number;
  score?: number;
  scoreLabel?: string;
  tier?: string;
}

/* ── Hover tooltip ────────────────────────────────────────────────────────────
   Reuses the analytics dark-ink tooltip look. Rendered as a fixed-position
   sibling of the ladder (not a child) so the ladder's overflow:hidden — which
   keeps the rounded corners — never clips it. Positioned off each box's rect on
   mouse-enter, flipping above when the box sits near the bottom of the viewport. */

interface HoverState {
  item: TierItem;
  left: number;
  top: number;
  flipUp: boolean;
}

function TierTip({ hover }: { hover: HoverState }) {
  const fmt = useFmtScore();
  const { item } = hover;
  const scoreLine = [
    item.tier,
    item.rank != null ? `#${item.rank}` : null,
    item.score != null ? `${item.scoreLabel ?? "Score"} ${fmt(item.score)}` : null,
  ]
    .filter(Boolean)
    .join("  ·  ");
  const genreSeries = [
    item.genre,
    item.series
      ? `${item.series}${item.seriesNumber != null ? ` #${item.seriesNumber}` : ""}`
      : null,
  ]
    .filter(Boolean)
    .join("  ·  ");
  const wordsYear = [
    item.words != null ? `${item.words.toLocaleString()} words` : null,
    item.yearRead != null ? `read ${item.yearRead}` : null,
  ]
    .filter(Boolean)
    .join("  ·  ");

  return (
    <div
      style={{
        position: "fixed",
        left: hover.left,
        top: hover.top,
        transform: hover.flipUp ? "translateY(-100%)" : "none",
        pointerEvents: "none",
        zIndex: 50,
        maxWidth: 260,
        background: "var(--color-ink)",
        color: "var(--color-surface)",
        padding: "8px 10px",
        borderRadius: 6,
        fontSize: 11.5,
        lineHeight: 1.4,
        boxShadow: "0 4px 14px rgba(0,0,0,0.28)",
      }}
    >
      <div
        style={{
          fontFamily: "var(--font-display)",
          fontWeight: 700,
          fontSize: 12.5,
          marginBottom: 2,
        }}
      >
        {item.label}
      </div>
      {item.author && (
        <div style={{ color: "color-mix(in srgb, var(--color-surface) 72%, transparent)", marginBottom: 3 }}>
          by {item.author}
        </div>
      )}
      {scoreLine && <div style={{ fontVariantNumeric: "tabular-nums" }}>{scoreLine}</div>}
      {genreSeries && <div style={{ color: "color-mix(in srgb, var(--color-surface) 72%, transparent)" }}>{genreSeries}</div>}
      {wordsYear && (
        <div style={{ color: "color-mix(in srgb, var(--color-surface) 72%, transparent)", fontVariantNumeric: "tabular-nums" }}>
          {wordsYear}
        </div>
      )}
    </div>
  );
}

function TierRow({
  tier,
  items,
  onHover,
  onLeave,
  covers = false,
  last = false,
  onOpen,
}: {
  tier: string;
  items: TierItem[];
  onHover: (item: TierItem, e: React.MouseEvent<HTMLDivElement>, toggle?: boolean) => void;
  onLeave: () => void;
  covers?: boolean;
  last?: boolean;
  onOpen?: (item: TierItem, fill: string) => void;
}) {
  const fmt = useFmtScore();
  const color = TIER_COLORS[tier] ?? "var(--color-faint)";
  const spine = tierSpineClass(tier);

  return (
    <div
      id={tierAnchor(tier)}
      className="scroll-mt-24"
      style={{
        display: "flex",
        alignItems: "stretch",
        borderBottom: last ? "none" : "1px solid var(--color-rule)",
      }}
    >
      {/* Label block: the letter, how many it holds, on the tier's own fill
          (its lo → hi circle shades, the same pair the badges blend between). */}
      <div
        style={{
          width: 72,
          flexShrink: 0,
          background: spine
            ? `linear-gradient(160deg, var(--circle-lo-${spine}), var(--circle-hi-${spine}))`
            : color,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 2,
          minHeight: 64,
          color: "var(--color-on-accent)",
          textShadow: "0 1px 2px rgba(0,0,0,0.25)",
        }}
      >
        <span style={{ fontFamily: "var(--font-display)", fontWeight: 800, fontSize: "1.6rem", lineHeight: 1 }}>
          {tier}
        </span>
        <span style={{ fontSize: "0.65rem", fontWeight: 600, opacity: 0.9, fontVariantNumeric: "tabular-nums" }}>
          {items.length}
        </span>
      </div>

      {/* Book/series boxes, on a faint wash of the tier colour */}
      <div
        style={{
          flex: 1,
          display: "flex",
          flexWrap: "wrap",
          gap: 6,
          padding: "8px 10px",
          background: `color-mix(in srgb, ${color} 7%, var(--color-surface))`,
          alignContent: "flex-start",
          minHeight: 64,
        }}
      >
        {covers && items.map((item, i) => {
          const fill = spine ? tierBadgeFill(spine, i, items.length) : "var(--color-surface-2)";
          return (
            <div
              key={i}
              className={`tier-wall-item${tier === "S+" ? " is-xl" : tier === "S" ? " is-lg" : ""}`}
              role="button"
              tabIndex={0}
              aria-label={item.author ? `${item.label} by ${item.author}` : item.label}
              onMouseEnter={(e) => onHover(item, e)}
              onMouseLeave={onLeave}
              // Touch has no hover: a tap shows the same card, a second tap hides it.
              // With `onOpen` (a book wall) any tap or click opens the detail
              // sheet; the hover card stays a mouse-only preview.
              onClick={(e) => {
                if (onOpen) {
                  onLeave();
                  onOpen(item, fill);
                  return;
                }
                // A mouse already opened it on enter; toggling here would shut it.
                if ((e.nativeEvent as PointerEvent).pointerType === "mouse") return;
                onHover(item, e, true);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  if (onOpen) onOpen(item, fill);
                  else onHover(item, e as unknown as React.MouseEvent<HTMLDivElement>, true);
                }
              }}
              onBlur={onLeave}
            >
              <BookCover
                title={item.cover?.title ?? item.label}
                author={item.cover?.author ?? item.author ?? ""}
                className="w-full"
                placeholder={
                  // No cover (yet): the old filled title box, in jacket shape.
                  <span
                    className="tier-wall-title"
                    style={{
                      background: fill,
                      color: spine ? "var(--color-on-accent)" : "var(--color-ink)",
                      textShadow: spine ? "0 1px 2px rgba(0, 0, 0, 0.3)" : undefined,
                    }}
                  >
                    {item.label}
                  </span>
                }
              />
              {/* The score, fading up from the jacket's foot on hover. */}
              {item.score != null && (
                <span className="tier-wall-score" aria-hidden="true">{fmt(item.score)}</span>
              )}
            </div>
          );
        })}
        {items.length === 0 && (
          <span className="self-center text-xs italic" style={{ color: "var(--color-faint)" }}>No books yet</span>
        )}
        {!covers && items.map((item, i) => (
          <div
            key={i}
            onMouseEnter={(e) => onHover(item, e)}
            onMouseLeave={onLeave}
            style={{
              height: 50,
              width: 144,
              padding: "0 10px",
              background: spine ? tierBadgeFill(spine, i, items.length) : "var(--color-surface-2)",
              border: "1px solid transparent",
              borderRadius: 6,
              display: "flex",
              alignItems: "center",
              overflow: "hidden",
              cursor: "default",
            }}
          >
            <span
              style={{
                fontFamily: "var(--font-display)",
                fontSize: "0.78rem",
                color: spine ? "var(--color-on-accent)" : "var(--color-ink)",
                fontWeight: spine ? 600 : undefined,
                textShadow: spine ? "0 1px 2px rgba(0, 0, 0, 0.3)" : undefined,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                lineHeight: 1.3,
              }}
            >
              {item.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** In-page anchor for a tier row ("S+" → "tier-S-plus"). */
function tierAnchor(tier: string): string {
  return `tier-${tier.replace("+", "-plus")}`;
}

/* ── Tier mix strip ───────────────────────────────────────────────────────────
   The ladder's shape at a glance: one segment per non-empty tier, sized by how
   many it holds, in the tier colours. Each segment jumps to its row. Counts are
   just the lengths of the lists the ladder is about to draw. */
function TierStrip({ tierOrder, itemsByTier }: { tierOrder: string[]; itemsByTier: Record<string, TierItem[]> }) {
  const tiers = tierOrder.filter((t) => (itemsByTier[t]?.length ?? 0) > 0);
  const total = tiers.reduce((n, t) => n + itemsByTier[t].length, 0);
  if (tiers.length < 2) return null;
  const jump = (t: string) =>
    document.getElementById(tierAnchor(t))?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
  return (
    <div className="mb-4">
      <div className="flex h-3 rounded-full overflow-hidden gap-px" style={{ background: "var(--color-surface-2)" }}>
        {tiers.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => jump(t)}
            aria-label={`Jump to ${t} tier (${itemsByTier[t].length})`}
            title={`${t}: ${itemsByTier[t].length}`}
            style={{ width: `${(itemsByTier[t].length / total) * 100}%`, background: TIER_COLORS[t] }}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2">
        {tiers.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => jump(t)}
            className="flex items-center gap-1 text-xs"
            style={{ color: "var(--color-muted)" }}
          >
            <span className="inline-block w-2 h-2 rounded-full" style={{ background: TIER_COLORS[t] }} />
            {t} <span className="tabular-nums" style={{ color: "var(--color-ink)" }}>{itemsByTier[t].length}</span>
          </button>
        ))}
        <span className="text-xs ml-auto tabular-nums" style={{ color: "var(--color-faint)" }}>{total} total</span>
      </div>
    </div>
  );
}

export function TierLadder({
  tierOrder,
  itemsByTier,
  covers = false,
  onOpen,
}: {
  tierOrder: string[];
  itemsByTier: Record<string, TierItem[]>;
  /** Tap/click on a cover opens this (the book detail sheet) instead of
   *  pinning the hover card. `fill` is the item's own tier fill. */
  onOpen?: (item: TierItem, fill: string) => void;
  /** Show each item as a cover (a Tiermaker-style wall). Series pass their
   *  first volume as `cover`. */
  covers?: boolean;
}) {
  const [hover, setHover] = useState<HoverState | null>(null);

  const onHover = useCallback(
    (item: TierItem, e: React.MouseEvent<HTMLDivElement>, toggle = false) => {
      const r = e.currentTarget.getBoundingClientRect();
      const flipUp = r.bottom > window.innerHeight - 150;
      const next = {
        item,
        left: Math.max(8, Math.min(r.left, window.innerWidth - 268)),
        top: flipUp ? r.top - 6 : r.bottom + 6,
        flipUp,
      };
      setHover((h) => (toggle && h?.item === item ? null : next));
    },
    [],
  );

  // A tapped card is fixed-position, so it would float off its cover on scroll.
  useEffect(() => {
    if (!hover) return;
    const close = () => setHover(null);
    window.addEventListener("scroll", close, { passive: true, capture: true });
    return () => window.removeEventListener("scroll", close, { capture: true });
  }, [hover]);

  const onLeave = useCallback(() => setHover(null), []);

  return (
    <>
      <TierStrip tierOrder={tierOrder} itemsByTier={itemsByTier} />
      <div
        style={{
          borderRadius: 16,
          overflow: "hidden",
          boxShadow: "var(--shadow-card)",
          background: "var(--color-surface)",
        }}
      >
        {tierOrder.map((tier, i) => (
          <TierRow
            key={tier}
            tier={tier}
            items={itemsByTier[tier] ?? []}
            onHover={onHover}
            onLeave={onLeave}
            covers={covers}
            onOpen={onOpen}
            last={i === tierOrder.length - 1}
          />
        ))}
      </div>
      {hover && <TierTip hover={hover} />}
    </>
  );
}
