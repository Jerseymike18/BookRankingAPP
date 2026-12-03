import { describe, expect, it } from "vitest";
import { normTitle } from "../lib/norm-title";

describe("normTitle", () => {
  it("matches titles loosely (case, articles, punctuation, accents)", () => {
    expect(normTitle("The Hero’s  Journey!")).toBe("heros journey");
    expect(normTitle("the WAY of kings")).toBe(normTitle("Way of Kings"));
    expect(normTitle("Les Misérables")).toBe("les miserables");
  });
});
