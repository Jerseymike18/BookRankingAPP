import { describe, expect, it } from "vitest";
import { whyView, signed } from "../lib/why-score";

const why = {
  genre_n: 60,
  genre_avg_wa: 8.104,
  author_n: 1,
  author_avg_wa: 8.582,
  parts: { Story: -0.041, Character: 0.127, Aesthetics: 0.085, Theme: 0.057, Worldbuilding: 0.002 },
  adjust: null,
};

describe("whyView", () => {
  it("states the genre baseline and the gap", () => {
    const v = whyView(why, "Epic Fantasy", 8.313)!;
    expect(v.baseline).toBe("Your Epic Fantasy books average 8.10 (60 read).");
    expect(v.gap).toBe("+0.21");
    expect(v.author).toBe("You've read 1 book by this author, averaging 8.58.");
  });
  it("orders pulls by size and drops the tiny ones", () => {
    const v = whyView(why, "Epic Fantasy", 8.313)!;
    expect(v.pulls.map((p) => p.category)).toEqual(["Character", "Aesthetics", "Theme", "Story"]);
    expect(v.pulls[3].label).toBe("−0.04");
    expect(v.maxPull).toBeCloseTo(0.127);
  });
  it("handles no genre average and no author", () => {
    const v = whyView({ ...why, genre_n: 0, genre_avg_wa: null, parts: null, author_n: 0, author_avg_wa: null }, "Horror", 7)!;
    expect(v.gap).toBeNull();
    expect(v.pulls).toEqual([]);
    expect(v.baseline).toMatch(/haven't rated a Horror book/);
    expect(v.author).toBe("You haven't read this author yet.");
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
