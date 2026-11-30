/**
 * NAV CONFIG — the one source of truth for the app shell's destinations.
 *
 * Both layouts of the shell read from here:
 *   - desktop (md+): a top bar of primary sections + a More menu;
 *   - phone (<md): a bottom tab bar (one tab per primary group + "More").
 * A section with several pages opens on its HUB (/hub/<id>): a list of its
 * pages to drill into. Its pages then show "‹ Section" back to the hub — there
 * is no row of sibling tabs anywhere.
 *
 * Pure data + pure functions only (no React), so it is unit-testable in the
 * vitest node env.
 */
import { READONLY } from "@/lib/readonly";

/** `short` is a tight-width label; `blurb` is the one-liner on the section hub. */
export type NavItem = { href: string; label: string; short?: string; blurb?: string };

/** A nav group. `tab` = it gets its own slot in the phone tab bar; groups
 *  without it live behind the "More" tab. `icon` keys into the shell's icon set. */
export type NavGroup = {
  id: string;
  label: string;
  items: NavItem[];
  tab?: boolean;
  icon: IconName;
};

export type IconName = "stats" | "reading" | "predict" | "explore" | "community" | "nerds" | "more";

// Stats — the merged Rankings + Stats page, the home screen (/ redirects here).
const STATS_ITEMS: NavItem[] = [{ href: "/stats", label: "Stats" }];

// Reading — To-Read (the mood-scored list), Up Next (the ordered queue) and
// (write-only) Import. Currently Reading lives at the top of Stats (/reading
// redirects there). Add a Book is not a nav item: the floating "+" opens it
// as a sheet from any page (components/Nav.tsx AddBookFab). Import is dropped
// on the read-only build (the page also self-guards).
const READING_ITEMS: NavItem[] = [
  { href: "/read-queue", label: "To-Read", blurb: "Everything you've predicted, scored for your mood" },
  // The ordered queue is an editor, so the read-only build leaves it out.
  ...(READONLY ? [] : [{ href: "/queue", label: "Up Next", blurb: "The order you'll read in" }]),
  ...(READONLY ? [] : [{ href: "/import", label: "Import", blurb: "Bring in your Goodreads history" }]),
];

// Predict — book prediction (the daily errand) and genre prediction (the
// occasional one). Nested hrefs: see activeItemHref.
const PREDICT_ITEMS: NavItem[] = [
  { href: "/predict", label: "Book Prediction", short: "Books", blurb: "How much you'd like a book, before you read it" },
  { href: "/predict/genres", label: "Genre Prediction", short: "Genres", blurb: "Which genres to try next, and why" },
];

// Explore — read-only-safe analytical views, each with its own in-page
// Fiction / Nonfiction toggle.
const EXPLORE_ITEMS: NavItem[] = [
  { href: "/tier-list", label: "Tier List", blurb: "Every book from S+ to F" },
  { href: "/series", label: "Series", blurb: "Whole series, ranked and tiered" },
  { href: "/timeline", label: "Timeline", blurb: "What you read when" },
  { href: "/year-in-review", label: "Year in Review", short: "Year", blurb: "Your year in books" },
];

// Community — public profiles; needs the live backend + auth.
const COMMUNITY_ITEMS: NavItem[] = [
  { href: "/directory", label: "Directory", blurb: "Readers who share their shelves" },
  { href: "/profile", label: "My Profile", short: "Profile", blurb: "Your public page and handle" },
];

// For Nerds — how-it-works + diagnostics. Genre Weights + Tutorial are per-user
// and dropped on the read-only build. Delta Log is intentionally absent (the
// DeltaTracker layer is retired).
const NERD_ITEMS: NavItem[] = [
  { href: "/methodology", label: "Methodology", blurb: "How a prediction is made" },
  { href: "/track-record", label: "Track Record", blurb: "Predictions against how you rated" },
  { href: "/series-breakdown", label: "Series Breakdown", short: "Series Math", blurb: "The math behind a series score" },
  { href: "/calibration", label: "Calibration", blurb: "How well the ranges hold up" },
  { href: "/analytics", label: "Taste Lab", blurb: "Your taste by genre and author" },
  ...(READONLY
    ? []
    : [
        { href: "/weights", label: "Genre Weights", short: "Weights", blurb: "How much each category counts" },
        { href: "/welcome", label: "Tutorial", blurb: "The first-run walkthrough" },
      ]),
];

export const NAV_GROUPS: NavGroup[] = [
  { id: "stats", label: "Stats", items: STATS_ITEMS, tab: true, icon: "stats" },
  { id: "reading", label: "Reading", items: READING_ITEMS, tab: true, icon: "reading" },
  ...(READONLY
    ? []
    : [{ id: "predict", label: "Predict", items: PREDICT_ITEMS, tab: true, icon: "predict" as const }]),
  { id: "explore", label: "Explore", items: EXPLORE_ITEMS, tab: true, icon: "explore" },
  ...(READONLY
    ? []
    : [{ id: "community", label: "Community", items: COMMUNITY_ITEMS, icon: "community" as const }]),
  { id: "nerds", label: "For Nerds", items: NERD_ITEMS, icon: "nerds" },
];

/** Which item of a section the current path belongs to — LONGEST match wins.
 *
 *  Predict's items NEST (`/predict` and `/predict/genres`), and there a prefix
 *  test lights up BOTH. Returns the active item's href, or null when the path is
 *  outside this section. The `href + "/"` boundary also stops "/predictfoo"
 *  matching "/predict". */
export function activeItemHref(items: NavItem[], currentPath: string): string | null {
  let best: string | null = null;
  for (const { href } of items) {
    const hit = currentPath === href || currentPath.startsWith(href + "/");
    if (hit && (best === null || href.length > best.length)) best = href;
  }
  return best;
}

/** A section's own page: its hub when it has several pages, else its one page. */
export function hubHref(g: NavGroup): string {
  return g.items.length > 1 ? `/hub/${g.id}` : g.items[0].href;
}

/** The group whose hub this path is, or null. */
export function hubGroup(groups: NavGroup[], currentPath: string): NavGroup | null {
  const m = /^\/hub\/([^/]+)\/?$/.exec(currentPath);
  return m ? groups.find((g) => g.id === m[1] && g.items.length > 1) ?? null : null;
}

/** Extra path → group claims for routes that are not nav items themselves but
 *  belong under one (so the right tab stays lit and the title is sensible). */
const ROUTE_GROUP_HINTS: { prefix: string; group: string }[] = [
  { prefix: "/u", group: "community" },
  { prefix: "/add-book", group: "reading" },
  { prefix: "/edit-ratings", group: "stats" },
  { prefix: "/rankings", group: "stats" },
];

/** The group the current path lives in, or null (e.g. /login, /try). When two
 *  groups both match, the longer matching href wins — same rule as within one. */
export function activeGroup(groups: NavGroup[], currentPath: string): NavGroup | null {
  const hub = hubGroup(groups, currentPath);
  if (hub) return hub;
  let best: { g: NavGroup; len: number } | null = null;
  for (const g of groups) {
    const href = activeItemHref(g.items, currentPath);
    if (href !== null && (best === null || href.length > best.len)) best = { g, len: href.length };
  }
  if (best) return best.g;
  for (const { prefix, group } of ROUTE_GROUP_HINTS) {
    if (currentPath === prefix || currentPath.startsWith(prefix + "/")) {
      return groups.find((g) => g.id === group) ?? null;
    }
  }
  return null;
}

/** True when the path is a detail page beneath a nav destination rather than a
 *  destination itself (e.g. /u/<handle>) — the phone top bar shows Back there. */
export function isDetailRoute(groups: NavGroup[], currentPath: string): boolean {
  if (hubGroup(groups, currentPath)) return false;
  for (const g of groups) for (const { href } of g.items) if (href === currentPath) return false;
  return currentPath.split("/").filter(Boolean).length > 1;
}

/** Whether a tab may return the reader to `path` later. Only the group's own
 *  pages and detail pages beneath them (e.g. /u/<handle>) qualify. Routes that
 *  merely BELONG to a group via ROUTE_GROUP_HINTS (Add a Book under Reading,
 *  Edit Ratings under Stats) do not: Add a Book opens as a sheet from the "+"
 *  button, and remembering it made the Reading tab reopen the form. */
export function isRememberablePath(groups: NavGroup[], group: NavGroup, currentPath: string): boolean {
  return (
    activeItemHref(group.items, currentPath) !== null ||
    hubGroup(groups, currentPath)?.id === group.id ||
    isDetailRoute(groups, currentPath)
  );
}

/** Routes rendered with no shell chrome at all (a full-screen flow). /try is
 *  the public no-login demo: the app's nav and "+" would only bounce a visitor
 *  to sign-in, so it draws its own slim header instead (app/try/TryClient). */
export function isChromeless(currentPath: string): boolean {
  return ["/login", "/try"].some((p) => currentPath === p || currentPath.startsWith(p + "/"));
}
