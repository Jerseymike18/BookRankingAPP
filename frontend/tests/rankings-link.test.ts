import { describe, expect, it } from "vitest";
import { filterLabel, isNarrowed, parseRankingsFilter, rankingsHref } from "@/lib/rankings-link";

describe("Rankings links from Stats", () => {
  it("round-trips a filter through the URL", () => {
    for (const f of [
      { kind: "all" as const, year: null, genre: null },
      { kind: "fiction" as const, year: 2025, genre: "Epic Fantasy" },
      { kind: "nonfiction" as const, year: 2024, genre: null },
      { kind: "all" as const, year: 2026, genre: null },
    ]) {
      const href = rankingsHref(f);
      const q = Object.fromEntries(new URL(href, "http://x").searchParams);
      expect(parseRankingsFilter(q)).toEqual(f);
    }
  });

  it("is the bare path with nothing filtered", () => {
    expect(rankingsHref({ kind: "all", year: null })).toBe("/rankings");
  });

  it("drops malformed values", () => {
    expect(parseRankingsFilter({ type: "comics", year: "20x5", genre: "Fantasy" }))
      .toEqual({ kind: "all", year: null, genre: null });
    expect(parseRankingsFilter({ type: "fiction", year: "1850" }).year).toBe(null);
    // A genre belongs to the fiction track only.
    expect(parseRankingsFilter({ type: "nonfiction", genre: "History" }).genre).toBe(null);
  });

  it("labels and flags a narrowed list", () => {
    expect(filterLabel({ kind: "fiction", year: 2025, genre: "Fantasy" })).toBe("Fantasy · 2025");
    expect(filterLabel({ kind: "all", year: 2024 })).toBe("All books · 2024");
    expect(isNarrowed({ kind: "fiction", year: null, genre: null })).toBe(false);
    expect(isNarrowed({ kind: "all", year: 2024 })).toBe(true);
  });
});
