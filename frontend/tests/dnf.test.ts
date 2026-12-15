import { describe, expect, it } from "vitest";
import { dnfByYear, dnfIn, dnfWhen } from "@/lib/dnf";
import type { DnfBook } from "@/lib/types";

const b = (title: string, year: number, month: number | null, at = "2026-01-01"): DnfBook => ({
  kind: "fiction", title, author: "", genre: "", year, month, progress_pct: null,
  recorded_at: at, predicted_wa: null, reason: null,
});

describe("dnf", () => {
  const shelf = [b("A", 2025, 3), b("B", 2026, 1), b("C", 2026, 11), b("D", 2026, null)];
  it("filters by year", () => {
    expect(dnfIn(shelf, 2026).map((x) => x.title)).toEqual(["B", "C", "D"]);
    expect(dnfIn(shelf, null)).toHaveLength(4);
  });
  it("groups newest year first, latest month first", () => {
    const g = dnfByYear(shelf);
    expect(g.map((x) => x.year)).toEqual([2026, 2025]);
    expect(g[0].books.map((x) => x.title)).toEqual(["C", "B", "D"]);
  });
  it("labels when", () => {
    expect(dnfWhen({ year: 2026, month: 3 })).toBe("Mar 2026");
    expect(dnfWhen({ year: 2026, month: null })).toBe("2026");
  });
});
