import { describe, expect, it } from "vitest";
import { matchesQuery, groupSeries, filterSeries, sortSeries, SERIES_LENGTH_BANDS, inCountBand } from "../lib/series-queue";

const rec = (title: string, series: string, n: number | null, wa: number | null, words: number | null, genre = "Fantasy") => ({
  rec: { title, author: "A", genre, series, series_number: n, words, wa, keywords: "" },
  moodScore: null as number | null,
});

const items = [
  rec("B2", "Beta", 2, 8, 200_000),
  rec("Solo", "", null, 9, 100_000),
  rec("B1", "Beta", 1, 7, 100_000),
  rec("A1", "Alpha", 1, 9, null, "Sci-Fi"),
];

describe("groupSeries", () => {
  const g = groupSeries(items);
  it("groups by series, leaves out standalones, orders books by number", () => {
    expect(g.map((s) => s.name).sort()).toEqual(["Alpha", "Beta"]);
    const beta = g.find((s) => s.name === "Beta")!;
    expect(beta.items.map((i) => i.rec.title)).toEqual(["B1", "B2"]);
    expect(beta.count).toBe(2);
    expect(beta.avgWa).toBe(7.5);
    expect(beta.bestWa).toBe(8);
    expect(beta.words).toBe(300_000);
  });
  it("leaves words null when no length is known", () => {
    expect(g.find((s) => s.name === "Alpha")!.words).toBeNull();
  });
});

describe("filterSeries", () => {
  const g = groupSeries(items);
  const base = { text: "", genre: "All genres", count: "Any", length: SERIES_LENGTH_BANDS.fiction[0] };
  it("filters by series genre, count and total length", () => {
    expect(filterSeries(g, { ...base, genre: "Sci-Fi" }).map((s) => s.name)).toEqual(["Alpha"]);
    expect(filterSeries(g, { ...base, count: "2–3 books" }).map((s) => s.name)).toEqual(["Beta"]);
    expect(filterSeries(g, { ...base, length: SERIES_LENGTH_BANDS.fiction[1] }).map((s) => s.name)).toEqual(["Beta"]);
  });
  it("text matches the series name or any book title", () => {
    expect(filterSeries(g, { ...base, text: "b2" }).map((s) => s.name)).toEqual(["Beta"]);
  });
  it("text also matches an author or keyword tag", () => {
    expect(filterSeries(g, { ...base, text: "a" }).length).toBe(2);
  });
});

describe("matchesQuery", () => {
  const rec = { title: "The Way of Kings", series: "Stormlight", author: "Brandon Sanderson", keywords: "epic, magic" };
  it("matches title, series, author or tag, case-insensitive", () => {
    for (const q of ["way", "STORM", "sanderson", "magic", "", "  "]) expect(matchesQuery(rec, q)).toBe(true);
    expect(matchesQuery(rec, "dune")).toBe(false);
  });
  it("tolerates a missing series or keywords", () => {
    expect(matchesQuery({ title: "X", author: "Y", series: null, keywords: undefined }, "y")).toBe(true);
  });
});

describe("sortSeries", () => {
  it("sorts by value with missing last", () => {
    const g = groupSeries(items);
    expect(sortSeries(g, "words", "desc").map((s) => s.name)).toEqual(["Beta", "Alpha"]);
    expect(sortSeries(g, "words", "asc").map((s) => s.name)).toEqual(["Beta", "Alpha"]);
    expect(sortSeries(g, "avg", "desc").map((s) => s.name)).toEqual(["Alpha", "Beta"]);
  });
  it("count bands", () => {
    expect([1, 2, 3, 4].map((n) => inCountBand(n, "2–3 books"))).toEqual([false, true, true, false]);
  });
});

it("reverses mood and average series orders independently, leaving missing scores last", () => {
  const groups = groupSeries([
    { ...rec("First", "Alpha", 1, 7, null, "Nonfiction"), moodScore: 9 },
    { ...rec("Second", "Beta", 1, 8, null, "Nonfiction"), moodScore: 6 },
    rec("Third", "Unknown", 1, null, null, "Nonfiction"),
  ]);
  const order = (field: "avg" | "mood", dir: "asc" | "desc") =>
    sortSeries(groups, field, dir).map(g => g.name);
  expect(order("mood", "asc")).toEqual(["Beta", "Alpha", "Unknown"]);
  expect(order("mood", "desc")).toEqual(["Alpha", "Beta", "Unknown"]);
  expect(order("avg", "asc")).toEqual(["Alpha", "Beta", "Unknown"]);
  expect(order("avg", "desc")).toEqual(["Beta", "Alpha", "Unknown"]);
});
