/**
 * Skeleton primitives — the placeholder shapes shown while a page's data is
 * still in flight.
 *
 * All of these are plain presentational Server Components (no hooks, no
 * "use client"), so a route's `loading.tsx` stays in the server graph and ships
 * no extra JS. Every colour comes from the existing Fable tokens via the
 * `.skeleton` class in globals.css — nothing here introduces a new style.
 *
 * The house pattern: keep the real page heading (it is known before the data
 * arrives, so showing it is more useful than a grey bar) and skeletonise only
 * the part that depends on the fetch. See `PageSkeleton`.
 */

import type { CSSProperties, ReactNode } from "react";

/* ── Atom ─────────────────────────────────────────────────────────────────── */

/** One shimmering placeholder block. Size it with `w` / `h` (any CSS length). */
export function Skeleton({
  w = "100%",
  h = "1rem",
  radius,
  className = "",
  style,
}: {
  w?: string | number;
  h?: string | number;
  /** Override the default 0.375rem corner (e.g. "9999px" for a pill). */
  radius?: string;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      aria-hidden
      className={`skeleton ${className}`}
      style={{ width: w, height: h, borderRadius: radius, ...style }}
    />
  );
}

/** A paragraph of placeholder lines; the last one is short, as real text is. */
export function SkeletonText({
  lines = 3,
  className = "",
}: {
  lines?: number;
  className?: string;
}) {
  return (
    <div className={`space-y-2 ${className}`}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} h="0.7rem" w={i === lines - 1 ? "60%" : "100%"} />
      ))}
    </div>
  );
}

/* ── Page chrome ──────────────────────────────────────────────────────────── */

/**
 * The standard page shell used by every `loading.tsx`: the real title (and an
 * optional real subtitle), then a placeholder for the one line of summary copy
 * that depends on the data, then the caller's skeleton body.
 *
 * `role="status"` + `aria-busy` announce the wait once to a screen reader
 * instead of letting it read a screenful of empty boxes.
 */
export function PageSkeleton({
  title,
  subtitle,
  titleClassName = "font-display text-3xl font-bold leading-tight",
  toggle,
  toggleTabs = 2,
  children,
}: {
  /**
   * The page's real heading. Omit only when it genuinely isn't knowable before
   * the fetch (a public profile's display name) — a placeholder bar renders
   * instead.
   */
  title?: string;
  /** Static subtitle copy, when the page's subtitle doesn't depend on the data;
   *  `false` when the real page has no subtitle (so nothing shifts on arrival). */
  subtitle?: string | false;
  /** Match pages that use a smaller heading (Calibration, Track Record, …). */
  titleClassName?: string;
  /**
   * "below" reserves a row of choice chips under the heading (view modes).
   * "above" is a no-op kept for old call sites: the Fiction / Nonfiction
   * switch now lives in the page title itself (components/Switches.tsx).
   */
  toggle?: "above" | "below";
  toggleTabs?: number;
  children?: ReactNode;
}) {
  return (
    <div role="status" aria-busy="true" aria-label={`Loading ${title ?? "page"}`}>
      <span className="sr-only">Loading {title ?? "page"}…</span>
      <div className="mb-6">
        {title ? (
          <h1 className={titleClassName} style={{ color: "var(--color-ink)" }}>
            {title}
          </h1>
        ) : (
          <Skeleton w="14rem" h="2rem" />
        )}
        {subtitle ? (
          <p className="mt-1 text-sm" style={{ color: "var(--color-muted)" }}>
            {subtitle}
          </p>
        ) : subtitle === false ? null : (
          <Skeleton w="18rem" h="0.8rem" className="mt-2" />
        )}
      </div>
      {toggle === "below" && <SkeletonToggle tabs={toggleTabs} />}
      {children}
    </div>
  );
}

/** Placeholder for a row of choice chips (view modes, year chips). */
export function SkeletonToggle({ tabs = 3 }: { tabs?: number }) {
  return (
    <div aria-hidden className="flex gap-2 mb-6 items-center">
      {Array.from({ length: tabs }, (_, i) => (
        <Skeleton key={i} w="5.5rem" h="2.1rem" radius="9999px" />
      ))}
    </div>
  );
}

/** Placeholder for the two shelf buttons (Add a Book, Predict). */
export function SkeletonShelfSwitch() {
  return (
    <div aria-hidden className="grid grid-cols-2 gap-2.5 mb-8">
      <Skeleton h="3.6rem" radius="0.85rem" />
      <Skeleton h="3.6rem" radius="0.85rem" />
    </div>
  );
}

/* ── Composites ───────────────────────────────────────────────────────────── */

/** Placeholder for a `SortableTable`: header rule + evenly spaced rows. */
export function SkeletonTable({
  rows = 8,
  cols = 5,
}: {
  rows?: number;
  cols?: number;
}) {
  return (
    <div
      aria-hidden
      className="rounded-xl overflow-hidden"
      style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
    >
      <div
        className="flex items-center gap-4 px-4 py-3"
        style={{ borderBottom: "1px solid var(--color-rule)" }}
      >
        {Array.from({ length: cols }, (_, i) => (
          <Skeleton key={i} h="0.65rem" w={i === 0 ? "35%" : "12%"} />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div
          key={r}
          className="flex items-center gap-4 px-4 py-3"
          style={{ borderBottom: r === rows - 1 ? "none" : "1px solid var(--color-rule)" }}
        >
          {Array.from({ length: cols }, (_, c) => (
            <Skeleton key={c} h="0.7rem" w={c === 0 ? "35%" : "12%"} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Placeholder for a list of book cards (WA badge + title/author + chips). */
export function SkeletonCardList({ cards = 5 }: { cards?: number }) {
  return (
    <div aria-hidden className="space-y-3">
      {Array.from({ length: cards }, (_, i) => (
        <div
          key={i}
          className="flex items-center gap-4 px-5 py-4 rounded-xl"
          style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
        >
          <Skeleton w="2.5rem" h="2.5rem" radius="9999px" />
          <div className="flex-1 space-y-2">
            <Skeleton h="0.85rem" w={`${70 - i * 6}%`} />
            <Skeleton h="0.65rem" w="35%" />
          </div>
          <Skeleton w="4rem" h="1.1rem" radius="9999px" />
        </div>
      ))}
    </div>
  );
}

/** Placeholder for a row of `StatCard`s. */
export function SkeletonStatCards({
  count = 4,
  cols = "grid-cols-2 sm:grid-cols-4",
}: {
  count?: number;
  cols?: string;
}) {
  return (
    <div aria-hidden className={`grid gap-3 ${cols}`}>
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="rounded-2xl p-4 flex flex-col gap-2"
          style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
        >
          <Skeleton h="0.6rem" w="55%" />
          <Skeleton h="1.9rem" w="45%" />
        </div>
      ))}
    </div>
  );
}

/** Placeholder for a chart/plot panel — a titled card with a blank plot area. */
export function SkeletonChart({ h = "14rem", title = true }: { h?: string; title?: boolean }) {
  return (
    <div
      aria-hidden
      className="rounded-xl p-5"
      style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
    >
      {title && <Skeleton h="0.8rem" w="12rem" className="mb-4" />}
      <Skeleton h={h} radius="0.5rem" />
    </div>
  );
}

/** Placeholder for a bordered panel of prose (methodology-style sections). */
export function SkeletonPanel({ lines = 4 }: { lines?: number }) {
  return (
    <div
      aria-hidden
      className="rounded-xl p-5"
      style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
    >
      <Skeleton h="0.9rem" w="40%" className="mb-3" />
      <SkeletonText lines={lines} />
    </div>
  );
}

/* ── Cover-era composites ────────────────────────────────────────────────────
   These reuse the real layout classes (.book-cover, .cover-score, .podium,
   .tier-wall-item, .year-card …) so each placeholder occupies exactly the
   space its content will — nothing jumps when the data lands. */

/** A 2:3 jacket-shaped placeholder; size it with a width utility. */
export function SkeletonCover({ className = "w-11", style }: { className?: string; style?: CSSProperties }) {
  return <span aria-hidden className={`book-cover skeleton ${className}`} style={{ borderRadius: "var(--radius-cover)", ...style }} />;
}

/** The sort picker row above every ranked list. */
export function SkeletonSortPicker() {
  return (
    <div aria-hidden className="flex items-center gap-2 mb-3">
      <Skeleton h="2.1rem" w="9.5rem" radius="0.6rem" />
      <Skeleton h="2.1rem" w="2.25rem" radius="0.5rem" />
    </div>
  );
}

/** The top-three podium: #2, #1 (raised, larger), #3. */
export function SkeletonPodium() {
  return (
    <div aria-hidden className="podium">
      {[2, 1, 3].map((place) => (
        <div key={place} className={`podium-place${place === 1 ? " is-first" : ""}`}>
          <span className="podium-cover">
            <SkeletonCover className="w-full" />
          </span>
          <Skeleton w="1.25rem" h={place === 1 ? "1.75rem" : "1.3rem"} className="mt-3" />
          <Skeleton w="75%" h="0.7rem" className="mt-2" />
          <Skeleton w="50%" h="0.6rem" className="mt-1.5" />
        </div>
      ))}
    </div>
  );
}

/** A ranked book list as the app draws it: one card per book, 6px apart —
 *  rank, cover with its score badge, title + author, and the genre chip on
 *  wider screens. `podium` puts the top-three podium first; `rank` off for
 *  unranked lists; `stack` swaps the cover for a series' fanned volumes. */
export function SkeletonBookList({
  rows = 8,
  podium = false,
  picker = true,
  rank = true,
  stack = false,
}: {
  rows?: number;
  podium?: boolean;
  picker?: boolean;
  rank?: boolean;
  stack?: boolean;
}) {
  return (
    <div aria-hidden>
      {podium && <SkeletonPodium />}
      {picker && <SkeletonSortPicker />}
      <ul className="flex flex-col gap-1.5">
        {Array.from({ length: rows }, (_, i) => (
          <li
            key={i}
            className="rounded-xl flex items-center gap-2 sm:gap-3 pl-2 pr-3 py-2.5"
            style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
          >
            {rank && <span className="rank-num"><Skeleton w="0.9rem" h="0.75rem" /></span>}
            {stack ? (
              <span className="relative shrink-0" style={{ width: "3.4rem" }}>
                <SkeletonCover className="w-10 absolute left-0 top-0 opacity-50" />
                <SkeletonCover className="w-10 absolute left-[7px] top-0 opacity-75" />
                <SkeletonCover className="w-10 relative left-[14px]" />
              </span>
            ) : (
              <span className="cover-score w-11 sm:w-12">
                <SkeletonCover className="w-full" />
                <span className="wa-badge cover-score-badge skeleton" style={{ borderRadius: "9999px" }} />
              </span>
            )}
            <span className="min-w-0 flex-1 space-y-2">
              <Skeleton h="0.85rem" w={`${78 - (i % 4) * 12}%`} />
              <Skeleton h="0.65rem" w={`${46 - (i % 3) * 8}%`} />
              {stack && (
                <span className="series-mini-shelf">
                  {Array.from({ length: 4 + (i % 4) }, (_, j) => (
                    <span key={j} className="series-mini-cover"><SkeletonCover className="w-full" /></span>
                  ))}
                </span>
              )}
            </span>
            <Skeleton w="4.5rem" h="1.1rem" radius="9999px" className="hidden sm:block shrink-0" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The Tier List cover wall: each tier's label block in its own colour, then
 *  a run of jacket shapes (the top tiers' covers are larger, as on the page). */
export function SkeletonTierWall() {
  const tiers: [string, string, number][] = [
    ["S+", "sp", 2], ["S", "s", 4], ["A", "a", 6], ["B", "b", 8], ["C", "c", 8], ["D", "d", 5], ["F", "f", 3],
  ];
  return (
    <div aria-hidden>
      {/* The tier-share strip + legend above the wall */}
      <div className="mb-4">
        <Skeleton h="0.75rem" radius="9999px" />
        <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2">
          {tiers.map(([t]) => <Skeleton key={t} h="0.65rem" w="2.25rem" />)}
        </div>
      </div>
      <div className="rounded-2xl overflow-hidden" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}>
        {tiers.map(([t, spine, n], i) => (
          <div
            key={t}
            className="flex items-stretch"
            style={{ borderBottom: i === tiers.length - 1 ? "none" : "1px solid var(--color-rule)" }}
          >
            <div
              className="flex items-center justify-center shrink-0"
              style={{
                width: 72,
                minHeight: 64,
                background: `linear-gradient(160deg, var(--circle-lo-spine-${spine}), var(--circle-hi-spine-${spine}))`,
                color: "var(--color-on-accent)",
                fontFamily: "var(--font-display)",
                fontWeight: 800,
                fontSize: "1.6rem",
                textShadow: "0 1px 2px rgba(0,0,0,0.25)",
                opacity: 0.55,
              }}
            >
              {t}
            </div>
            <div className="flex flex-wrap gap-1.5 flex-1" style={{ padding: "8px 10px" }}>
              {Array.from({ length: n }, (_, j) => (
                <span key={j} className={`tier-wall-item${t === "S+" ? " is-xl" : t === "S" ? " is-lg" : ""}`} style={{ cursor: "default" }}>
                  <SkeletonCover className="w-full" />
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Timeline's year cards: year + summary, the best book's cover, and the
 *  strip of that year's covers. */
export function SkeletonYearCards({ years = 2 }: { years?: number }) {
  return (
    <div aria-hidden className="flex flex-col gap-3 mb-10">
      {Array.from({ length: years }, (_, i) => (
        <section key={i} className={`year-card${i === 0 ? " is-current" : ""}`}>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 space-y-2">
              <Skeleton w="5rem" h="2rem" />
              <Skeleton w="9rem" h="0.75rem" />
            </div>
            <div className="flex items-center gap-3">
              <div className="space-y-1.5 text-right">
                <Skeleton w="4.5rem" h="0.6rem" />
                <Skeleton w="7rem" h="0.8rem" />
              </div>
              <SkeletonCover className="w-12 sm:w-14" />
            </div>
          </div>
          <div className="year-strip">
            {Array.from({ length: 9 - i * 2 }, (_, j) => (
              <span key={j} className="year-strip-item"><SkeletonCover className="w-full" /></span>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/** The detail sheet's component scores while they load: category heading +
 *  a grid of tile shapes (ScoreTile's footprint). */
export function SkeletonScoreGrid({ categories = [4, 3, 2, 2, 3] }: { categories?: number[] }) {
  return (
    <div aria-hidden className="flex flex-col gap-4">
      {categories.map((n, i) => (
        <section key={i}>
          <Skeleton w="5.5rem" h="0.65rem" className="mb-2" />
          <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(8.5rem, 1fr))" }}>
            {Array.from({ length: n }, (_, j) => <Skeleton key={j} h="3.1rem" radius="0.75rem" />)}
          </div>
        </section>
      ))}
    </div>
  );
}

/** The Reading panel atop Stats: the Last Read /
 *  Currently Reading / Reading Next cards. */
export function SkeletonReadingStatus() {
  const card = { background: "var(--color-surface)", boxShadow: "var(--shadow-card)" } as const;
  return (
    <div aria-hidden className="mb-8">
      <div className="grid sm:grid-cols-3 gap-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-xl p-5 space-y-3" style={card}>
            <Skeleton w="6rem" h="0.6rem" />
            <div className="flex gap-4">
              <SkeletonCover className="w-16 sm:w-20" />
              <div className="min-w-0 flex-1 space-y-2 pt-1">
                <Skeleton w="80%" h="1.1rem" />
                <Skeleton w="55%" h="0.75rem" />
                <Skeleton w="35%" h="0.7rem" className="mt-2" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
