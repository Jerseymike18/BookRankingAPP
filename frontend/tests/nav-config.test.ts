/**
 * App-shell routing (`components/nav-config`).
 *
 * The phone tab bar lights ONE tab from the current path, and the top bar shows
 * Back only on detail routes. Both are pure path → group decisions; a wrong one
 * is purely visual (nothing throws), so pin them here.
 */
import { describe, expect, it } from "vitest";
import { READONLY } from "@/lib/readonly";
import {
  NAV_GROUPS,
  activeGroup,
  activeItemHref,
  isChromeless,
  isDetailRoute,
  isRememberablePath,
  navSections,
} from "@/components/nav-config";

const groupOf = (p: string) => activeGroup(NAV_GROUPS, p)?.id ?? null;

describe("activeGroup", () => {
  it.each([
    ["/stats", "books"],
    ["/rankings", "books"],
    ["/edit-ratings", "books"],
    ["/read-queue", "reading"],
    ["/tier-list", "books"],
    ["/series", "books"],
    ["/timeline", "explore"],
    ["/year-in-review", "explore"],
    ["/wrapped", "explore"],
    ["/methodology", "nerds"],
    ["/analytics", "explore"],
    ["/breakdowns", "explore"],
  ])("%s → %s", (path, id) => {
    expect(groupOf(path)).toBe(id);
  });

  it("a public profile lives under Community via the route hint", () => {
    // Community is dropped on the read-only build, so only assert when present.
    if (NAV_GROUPS.some((g) => g.id === "community")) {
      expect(groupOf("/u/someone")).toBe("community");
    }
  });

  it("Import, Genres and Setup live under Your Library", () => {
    // Your Library is dropped on the read-only build, so only assert when present.
    if (NAV_GROUPS.some((g) => g.id === "library")) {
      for (const p of ["/import", "/weights", "/welcome"]) expect(groupOf(p)).toBe("library");
    }
  });

  it("routes outside the nav have no group", () => {
    expect(groupOf("/login")).toBe(null);
    expect(groupOf("/try")).toBe(null);
    expect(groupOf("/")).toBe(null);
  });

  it("every group has items and a unique id", () => {
    const ids = NAV_GROUPS.map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const g of NAV_GROUPS) expect(g.items.length).toBeGreaterThan(0);
  });

  it("at most 4 primary tabs, so the tab bar (+ More) fits a phone", () => {
    expect(NAV_GROUPS.filter((g) => g.tab).length).toBeLessThanOrEqual(4);
  });
});

describe("isDetailRoute", () => {
  it("nav destinations are not detail routes — including nested ones", () => {
    expect(isDetailRoute(NAV_GROUPS, "/stats")).toBe(false);
    expect(isDetailRoute(NAV_GROUPS, "/methodology")).toBe(false);
    expect(isDetailRoute(NAV_GROUPS, "/tier-list")).toBe(false);
  });

  it("a page beneath a destination is", () => {
    expect(isDetailRoute(NAV_GROUPS, "/u/someone")).toBe(true);
  });

  it("top-level non-nav pages are not", () => {
    expect(isDetailRoute(NAV_GROUPS, "/try")).toBe(false);
    expect(isDetailRoute(NAV_GROUPS, "/")).toBe(false);
  });
});

describe("isChromeless", () => {
  it("login is full-screen", () => {
    expect(isChromeless("/login")).toBe(true);
    expect(isChromeless("/stats")).toBe(false);
    expect(isChromeless("/loginx")).toBe(false);
    expect(isChromeless("/try")).toBe(true);
    expect(isChromeless("/reset-password")).toBe(true);
  });
});

describe("isRememberablePath", () => {
  const remember = (p: string) => {
    const g = activeGroup(NAV_GROUPS, p);
    return g ? isRememberablePath(NAV_GROUPS, g, p) : false;
  };
  it("remembers a section's own pages and detail pages", () => {
    expect(remember("/queue")).toBe(!READONLY);
    expect(remember("/read-queue")).toBe(true);
    expect(remember("/tier-list")).toBe(true);
    expect(remember("/series")).toBe(true);
    expect(remember("/breakdowns")).toBe(true);
    expect(remember("/u/someone")).toBe(!READONLY);
  });
  it("never remembers Add a Book, so the Reading tab can't reopen it", () => {
    expect(remember("/add-book")).toBe(false);
    expect(remember("/edit-ratings")).toBe(false);
  });
});


describe("navSections", () => {
  it("keeps library browsing in Books and analysis in Explore", () => {
    const books = NAV_GROUPS.find((g) => g.id === "books")!;
    const explore = NAV_GROUPS.find((g) => g.id === "explore")!;
    expect(books.items.map(({ href, label }) => [href, label])).toEqual([
      ["/rankings", "Rankings"],
      ["/tier-list", "Tier List"],
      ["/series", "Series"],
      ["/stats", "Stats"],
    ]);
    expect(explore.items.map(({ href, label }) => [href, label])).toEqual([
      ["/breakdowns", "Leaderboards"],
      ["/timeline", "Reading History"],
      ["/analytics", "Taste Lab"],
      ["/wrapped", "Wrapped"],
    ]);
    expect(navSections(explore.items)).toEqual([{ label: null, items: explore.items }]);
    expect(activeItemHref(explore.items, "/year-in-review")).toBe("/timeline");
    expect(activeItemHref(explore.items, "/year-in-reviewed")).toBeNull();
    expect(isDetailRoute(NAV_GROUPS, "/year-in-review")).toBe(false);
    expect(isRememberablePath(NAV_GROUPS, explore, "/year-in-review")).toBe(true);
  });

  it("a group with no sections is one unlabelled run, drawn as a plain list", () => {
    const books = NAV_GROUPS.find((g) => g.id === "books")!;
    expect(navSections(books.items)).toEqual([{ label: null, items: books.items }]);
  });

  it("keeps the given order: a section that comes back later starts a new run", () => {
    const runs = navSections([
      { href: "/a", label: "A", section: "X" },
      { href: "/b", label: "B", section: "Y" },
      { href: "/c", label: "C", section: "X" },
    ]);
    expect(runs.map((r) => r.label)).toEqual(["X", "Y", "X"]);
  });
});
