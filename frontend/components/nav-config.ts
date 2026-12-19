/**
 * NAV CONFIG — the one source of truth for the app shell's destinations.
 *
 * Both layouts of the shell read from here:
 *   - desktop (md+): a top bar of primary sections + a More menu;
 *   - phone (<md): a bottom tab bar (one tab per primary group + "More").
 * A section with several pages opens a menu of them, exactly like More — there
 * is no row of sibling tabs anywhere.
 *
 * Pure data + pure functions only (no React), so it is unit-testable in the
 * vitest node env.
 */
import { READONLY } from "@/lib/readonly";

/** `short` is a tight-width label; `blurb` is the one-line description under
 *  the label in a section's menu. `section` sorts a long menu into labelled
 *  runs (see `navSections`): consecutive items with the same `section` sit
 *  under one small header. */
export type NavItem = { href: string; label: string; short?: string; blurb?: string; section?: string };

/** A nav group. `tab` = it gets its own slot in the phone tab bar; groups
 *  without it live behind the "More" tab. `icon` keys into the shell's icon set. */
export type NavGroup = {
  id: string;
  label: string;
  items: NavItem[];
  tab?: boolean;
  icon: IconName;
};

export type IconName = "stats" | "reading" | "predict" | "explore" | "community" | "library" | "nerds" | "more";

// Books — Rankings (every rated book, best first) and Stats (the year at a
// glance, month by month and the books-by-year chart, which link to Rankings
// filtered). One tab; like Reading, it opens a menu of its two pages.
const BOOKS_ITEMS: NavItem[] = [
  { href: "/rankings", label: "Rankings", blurb: "Every book you've rated, best first" },
  { href: "/stats", label: "Stats", blurb: "Your reading, year by year" },
];

// Reading — To-Read (the mood-scored list) and (write-only) Up Next (the
// ordered queue). Import lives under Your Library. Currently Reading leads the home screen (/reading
// redirects there). Add a Book is not a nav item: the floating "+" opens it
// as a sheet from any page (components/Nav.tsx AddBookFab).
const READING_ITEMS: NavItem[] = [
  { href: "/read-queue", label: "To-Read", blurb: "Ranked by how much you'll like them" },
  // The ordered queue is an editor, so the read-only build leaves it out.
  ...(READONLY ? [] : [{ href: "/queue", label: "Up Next", blurb: "The order you'll read them in" }]),
  ...(READONLY ? [] : [{ href: "/dnf", label: "Did Not Finish", short: "DNF", blurb: "Books you started and stopped" }]),
];

// Book prediction is not a nav item: the floating Predict button opens it as a
// sheet from any page (components/Nav.tsx PredictFab), like Add a Book.

// Explore — eight pages, so its menu is sorted into three labelled runs:
//   Your shelves — other ways to see the ranked books (each with its own
//     in-page Fiction / Nonfiction toggle; Breakdowns = genre leaderboards,
//     category champions, then vs now);
//   Over time — the reading by year;
//   Your taste — Taste Lab (patterns in the reader's own ratings) and Genre
//     Prediction, which spends tokens and so is dropped on the read-only build.
const EXPLORE_ITEMS: NavItem[] = [
  { href: "/tier-list", label: "Tier List", blurb: "Every book, S+ to F", section: "Your shelves" },
  { href: "/series", label: "Series", blurb: "Series ranked as a whole", section: "Your shelves" },
  { href: "/breakdowns", label: "Breakdowns", blurb: "Rankings by genre, category and over time", section: "Your shelves" },
  { href: "/timeline", label: "Timeline", blurb: "What you read, and when", section: "Over time" },
  { href: "/year-in-review", label: "Year in Review", short: "Year", blurb: "A year of reading at a glance", section: "Over time" },
  { href: "/wrapped", label: "Wrapped", blurb: "Your year in books, unwrapped every Dec 31", section: "Over time" },
  { href: "/analytics", label: "Taste Lab", blurb: "Patterns in your ratings", section: "Your taste" },
  ...(READONLY
    ? []
    : [{ href: "/predict/genres", label: "Genre Prediction", short: "Genres", blurb: "Genres you'd likely enjoy", section: "Your taste" }]),
];

// Community — public profiles; needs the live backend + auth.
const COMMUNITY_ITEMS: NavItem[] = [
  { href: "/directory", label: "Directory", blurb: "Other readers' public shelves" },
  { href: "/profile", label: "My Profile", short: "Profile", blurb: "What others see of you" },
];

// Your Library — set-up and tuning of the reader's own data: Import, Genre
// Weights and the Tutorial. All per-user, so the whole group is dropped on the
// read-only build (each page also self-guards).
const LIBRARY_ITEMS: NavItem[] = [
  { href: "/import", label: "Import", blurb: "Bring in your Goodreads library" },
  { href: "/weights", label: "Genre Weights", short: "Weights", blurb: "What matters in each genre" },
  { href: "/welcome", label: "Tutorial", blurb: "Set up your taste from scratch" },
];

// For Nerds — how the engine works + diagnostics. Delta Log is intentionally
// absent (the DeltaTracker layer is retired).
const NERD_ITEMS: NavItem[] = [
  { href: "/methodology", label: "Methodology", blurb: "How predictions are made" },
  { href: "/track-record", label: "Track Record", blurb: "How past predictions did" },
  { href: "/series-breakdown", label: "Series Breakdown", short: "Series Math", blurb: "The series score, step by step" },
  { href: "/calibration", label: "Calibration", blurb: "How well-tuned the engine is" },
];

export const NAV_GROUPS: NavGroup[] = [
  { id: "books", label: "Books", items: BOOKS_ITEMS, tab: true, icon: "stats" },
  { id: "reading", label: "Reading", items: READING_ITEMS, tab: true, icon: "reading" },
  { id: "explore", label: "Explore", items: EXPLORE_ITEMS, tab: true, icon: "explore" },
  ...(READONLY
    ? []
    : [
        { id: "community", label: "Community", items: COMMUNITY_ITEMS, icon: "community" as const },
        { id: "library", label: "Your Library", items: LIBRARY_ITEMS, icon: "library" as const },
      ]),
  { id: "nerds", label: "For Nerds", items: NERD_ITEMS, icon: "nerds" },
];

/** A group's items as consecutive runs by `section`, in order — what a menu
 *  draws under small headers. Items with no `section` form an unlabelled run
 *  (`label: null`), so a group that never sets one comes back as a single run
 *  and draws exactly as before. */
export function navSections(items: NavItem[]): { label: string | null; items: NavItem[] }[] {
  const runs: { label: string | null; items: NavItem[] }[] = [];
  for (const item of items) {
    const label = item.section ?? null;
    const last = runs[runs.length - 1];
    if (last && last.label === label) last.items.push(item);
    else runs.push({ label, items: [item] });
  }
  return runs;
}

/** Which item of a section the current path belongs to — LONGEST match wins.
 *
 *  Items can NEST (e.g. `/predict` and `/predict/genres`), and there a prefix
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

/** Extra path → group claims for routes that are not nav items themselves but
 *  belong under one (so the right tab stays lit and the title is sensible). */
const ROUTE_GROUP_HINTS: { prefix: string; group: string }[] = [
  { prefix: "/u", group: "community" },
  { prefix: "/add-book", group: "reading" },
  { prefix: "/predict", group: "reading" },
  { prefix: "/edit-ratings", group: "books" },
];

/** The group the current path lives in, or null (e.g. /login, /try). When two
 *  groups both match, the longer matching href wins — same rule as within one. */
export function activeGroup(groups: NavGroup[], currentPath: string): NavGroup | null {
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
  for (const g of groups) for (const { href } of g.items) if (href === currentPath) return false;
  return currentPath.split("/").filter(Boolean).length > 1;
}

/** Whether a tab may return the reader to `path` later. Only the group's own
 *  pages and detail pages beneath them (e.g. /u/<handle>) qualify. Routes that
 *  merely BELONG to a group via ROUTE_GROUP_HINTS (Add a Book under Reading,
 *  Edit Ratings under Books) do not: Add a Book opens as a sheet from the "+"
 *  button, and remembering it made the Reading tab reopen the form. */
export function isRememberablePath(groups: NavGroup[], group: NavGroup, currentPath: string): boolean {
  return (
    activeItemHref(group.items, currentPath) !== null ||
    isDetailRoute(groups, currentPath)
  );
}

/** Routes rendered with no shell chrome at all (a full-screen flow). /try is
 *  the public no-login demo: the app's nav and "+" would only bounce a visitor
 *  to sign-in, so it draws its own slim header instead (app/try/TryClient). */
export function isChromeless(currentPath: string): boolean {
  return ["/login", "/try"].some((p) => currentPath === p || currentPath.startsWith(p + "/"));
}
