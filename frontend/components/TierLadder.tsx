"use client";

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
  const { item } = hover;
  const scoreLine = [
    item.tier,
    item.rank != null ? `#${item.rank}` : null,
    item.score != null ? `${item.scoreLabel ?? "Score"} ${item.score.toFixed(2)}` : null,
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
}: {
  tier: string;
  items: TierItem[];
  onHover: (item: TierItem, e: React.MouseEvent<HTMLDivElement>, toggle?: boolean) => void;
  onLeave: () => void;
  covers?: boolean;
}) {
  const color = TIER_COLORS[tier] ?? "var(--color-faint)";
  const spine = tierSpineClass(tier);

  return (
    <div
      style={{
        display: "flex",
        alignItems: "stretch",
        borderBottom: "1px solid var(--color-rule)",
      }}
    >
      {/* Label block */}
      <div
        style={{
          width: 72,
          flexShrink: 0,
          background: color,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          minHeight: 64,
        }}
      >
        <span
          style={{
            fontFamily: "var(--font-display)",
            fontWeight: 700,
            fontSize: "1.25rem",
            color: "var(--color-on-accent)",
            textShadow: "0 1px 2px rgba(0,0,0,0.25)",
          }}
        >
          {tier}
        </span>
      </div>

      {/* Book/series boxes */}
      <div
        style={{
          flex: 1,
          display: "flex",
          flexWrap: "wrap",
          gap: 6,
          padding: "8px 10px",
          background: "var(--color-surface)",
          alignContent: "flex-start",
          minHeight: 64,
        }}
      >
        {covers && items.map((item, i) => {
          const fill = spine ? tierBadgeFill(spine, i, items.length) : "var(--color-surface-2)";
          return (
            <div
              key={i}
              className="tier-wall-item"
              role="button"
              tabIndex={0}
              aria-label={item.author ? `${item.label} by ${item.author}` : item.label}
              onMouseEnter={(e) => onHover(item, e)}
              onMouseLeave={onLeave}
              // Touch has no hover: a tap shows the same card, a second tap hides it.
              onClick={(e) => {
                // A mouse already opened it on enter; toggling here would shut it.
                if ((e.nativeEvent as PointerEvent).pointerType === "mouse") return;
                onHover(item, e, true);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onHover(item, e as unknown as React.MouseEvent<HTMLDivElement>, true);
                }
              }}
              onBlur={onLeave}
            >
              <BookCover
                title={item.label}
                author={item.author ?? ""}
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
            </div>
          );
        })}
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

export function TierLadder({
  tierOrder,
  itemsByTier,
  covers = false,
}: {
  tierOrder: string[];
  itemsByTier: Record<string, TierItem[]>;
  /** Show each book as its cover (a Tiermaker-style wall). Books only — series
   *  have no single cover, so the series ladder keeps the title boxes. */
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
      <div
        style={{
          border: "1px solid var(--color-rule)",
          borderRadius: 12,
          overflow: "hidden",
        }}
      >
        {tierOrder.map((tier, i) => (
          <div
            key={tier}
            style={i === tierOrder.length - 1 ? { borderBottom: "none" } : undefined}
          >
            <TierRow
              tier={tier}
              items={itemsByTier[tier] ?? []}
              onHover={onHover}
              onLeave={onLeave}
              covers={covers}
            />
          </div>
        ))}
      </div>
      {hover && <TierTip hover={hover} />}
    </>
  );
}
