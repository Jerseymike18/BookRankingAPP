import { describe, expect, it } from "vitest";
import { whyView, howView, signed } from "../lib/why-score";

const why = {
  genre_n: 60,
  genre_avg_wa: 8.104,
  author_n: 1,
  author_avg_wa: 8.582,
  parts: { Story: -0.071, Character: 0.157, Aesthetics: 0.085, Theme: 0.037, Worldbuilding: 0.002 },
  cats: { Character: { this: 8.6, usual: 7.94 }, Story: { this: 7.8, usual: 8.1 } },
  adjust: null,
};

describe("whyView", () => {
  it("gives a verdict against the genre average", () => {
    const v = whyView(why, "Epic Fantasy", 8.313)!;
    expect(v.verdict).toBe("0.21 above your usual Epic Fantasy book.");
    expect(v.gap).toBe("+0.21");
    expect(v.start).toEqual({ label: "Your usual Epic Fantasy (60 books)", value: "8.10" });
    expect(v.total).toBe("8.31");
  });
  it("names what lifts it and what holds it back", () => {
    const v = whyView(why, "Epic Fantasy", 8.313)!;
    expect(v.reason).toBe("Lifted most by stronger Character and Aesthetics than you usually get; Story holds it back.");
    const down = whyView({ ...why, parts: { Story: -0.3, Theme: 0.08 } }, "Epic Fantasy", 7.88)!;
    expect(down.verdict).toMatch(/0\.22 below/);
    expect(down.reason).toBe("Pulled down most by weaker Story than you usually get; Theme helps.");
  });
  it("calls a near-zero gap in line", () => {
    const v = whyView({ ...why, parts: { Story: 0.01 } }, "Epic Fantasy", 8.12)!;
    expect(v.verdict).toBe("Right in line with your usual Epic Fantasy book.");
    expect(v.reason).toBeNull();
  });
  it("orders pulls by size, drops tiny ones and carries the two averages", () => {
    const v = whyView(why, "Epic Fantasy", 8.313)!;
    expect(v.pulls.map((p) => p.category)).toEqual(["Character", "Aesthetics", "Story", "Theme"]);
    expect(v.pulls[0].detail).toBe("8.6 here vs 7.9 usually");
    expect(v.pulls[1].detail).toBeNull();
    expect(v.pulls[2].label).toBe("−0.07");
    expect(v.maxPull).toBeCloseTo(0.157);
  });
  it("handles no genre average and no author", () => {
    const v = whyView({ ...why, genre_n: 0, genre_avg_wa: null, parts: null, author_n: 0, author_avg_wa: null }, "Horror", 7)!;
    expect(v.gap).toBeNull();
    expect(v.start).toBeNull();
    expect(v.pulls).toEqual([]);
    expect(v.verdict).toMatch(/haven't rated a Horror book/);
    expect(v.verdict).not.toContain(v.total);
    expect(v.notes).toEqual(["You haven't read this author yet."]);
  });
  it("flags a thin genre average", () => {
    const v = whyView({ ...why, genre_n: 2 }, "Horror", 8.3)!;
    expect(v.notes[1]).toMatch(/only 2 books/);
  });
  it("reports an adjustment and returns null without a block", () => {
    expect(whyView({ ...why, adjust: 0.25 }, "X", 8)!.adjust).toBe("+0.25");
    expect(whyView(undefined, "X", 8)).toBeNull();
  });
  it("signed() never prints −0.00", () => {
    expect(signed(-0.001)).toBe("+0.00");
    expect(signed(-0.5)).toBe("−0.50");
  });
});

const how = {
  model_wa: 8.12,
  tuning: 0.193,
  genre_n: 60,
  author_n: 1,
  borrowed: false,
  cats: {
    Theme: { model: 7.66, tuned: 8.26, genre_gap: 0.443, author_gap: 0.75 },
    Story: { model: 7.96, tuned: 8.0, genre_gap: 0.364, author_gap: null },
  },
};

describe("howView", () => {
  it("walks from the model's read to the prediction", () => {
    const v = howView(how, "Epic Fantasy")!;
    expect(v.modelWa).toBe("8.12");
    expect(v.tuning).toBe("+0.19");
    expect(v.basis).toMatch(/60 Epic Fantasy books, 1 by this author/);
  });
  it("lists categories in schema order with the habit behind each", () => {
    const v = howView(how, "Epic Fantasy")!;
    expect(v.rows.map((r) => r.category)).toEqual(["Story", "Theme"]);
    expect(v.rows[1]).toMatchObject({ model: "7.7", tuned: "8.3", change: "+0.60" });
    expect(v.rows[1].habit).toBe("You usually score it +0.44 on Epic Fantasy · +0.75 on this author vs the model.");
    expect(v.rows[0].habit).toBe("You usually score it +0.36 on Epic Fantasy vs the model.");
  });
  it("says so when the tuning borrows the starter library or has no analogs", () => {
    expect(howView({ ...how, borrowed: true }, "X")!.basis).toMatch(/starter library/);
    expect(howView({ ...how, genre_n: 0, author_n: 0 }, "Horror")!.basis).toMatch(/haven't rated a Horror book/);
    expect(howView(undefined, "X")).toBeNull();
  });
  it("rides along on whyView", () => {
    expect(whyView({ ...why, how }, "Epic Fantasy", 8.313)!.how?.tuning).toBe("+0.19");
    expect(whyView(why, "Epic Fantasy", 8.313)!.how).toBeNull();
  });
});
