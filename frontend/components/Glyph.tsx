/** Small stroke icons for icon-only buttons (close, +/−, sort direction) and
 *  disclosure chevrons.
 *
 *  Text glyphs like ✕ − + ↑ ↓ sit wherever the font puts them — on the
 *  baseline, with side bearings, and on iOS ✕ even falls back to another font —
 *  so they never land dead-centre in a button. These are drawn on a 24×24 grid
 *  around its exact middle, so inside an `inline-flex items-center
 *  justify-center` button they are centred at every size. Same stroke style as
 *  the BottomSheet close button and the nav icons. */

export type GlyphName =
  | "close" | "plus" | "minus" | "arrow-up" | "arrow-down"
  | "chevron-down" | "chevron-up" | "chevron-right" | "search"
  | "list" | "tiers" | "bookmark" | "bars" | "check"
  | "sun" | "moon" | "auto" | "barcode";

const PATHS: Record<GlyphName, string> = {
  close: "M6 6l12 12M18 6L6 18",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  "arrow-up": "M12 19V5M6 11l6-6 6 6",
  "arrow-down": "M12 5v14M6 13l6 6 6-6",
  // Chevrons are centred on (12,12) so a rotate() spins them in place.
  "chevron-down": "M5 8.5l7 7 7-7",
  "chevron-up": "M5 15.5l7-7 7 7",
  "chevron-right": "M8.5 5l7 7-7 7",
  search: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L20 20",
  // View-mode icons (components/Switches.tsx ViewModeButtons).
  list: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  tiers: "M4 6h16M4 12h11M4 18h6",
  bookmark: "M7 4h10v16l-5-4-5 4z",
  bars: "M6 20v-6M12 20V5M18 20v-10",
  check: "M5 12.5l4.5 4.5L19 7.5",
  barcode: "M4 6v12M8 6v12M11.5 6v12M16 6v12M20 6v12",
  // Theme choice (components/ThemeToggle.tsx).
  sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4",
  moon: "M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z",
  auto: "M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 4v16",
};

export default function Glyph({
  name,
  size = 14,
  strokeWidth = 2.5,
}: {
  name: GlyphName;
  size?: number;
  strokeWidth?: number;
}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
      <path d={PATHS[name]} stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
