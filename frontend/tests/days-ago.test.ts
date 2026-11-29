import { describe, expect, it } from "vitest";
import { daysAgoLabel } from "../lib/checkpoints";

describe("daysAgoLabel", () => {
  const now = new Date(2026, 10, 29, 9, 0);
  it("counts calendar days", () => {
    expect(daysAgoLabel(new Date(2026, 10, 29, 1, 0).toISOString(), now)).toBe("today");
    expect(daysAgoLabel(new Date(2026, 10, 28, 23, 0).toISOString(), now)).toBe("yesterday");
    expect(daysAgoLabel(new Date(2026, 10, 25).toISOString(), now)).toBe("4 days ago");
    expect(daysAgoLabel(new Date(2026, 9, 25).toISOString(), now)).toBe("5 weeks ago");
    expect(daysAgoLabel(new Date(2026, 5, 1).toISOString(), now)).toBe("6 months ago");
  });
  it("is empty for a bad date", () => {
    expect(daysAgoLabel("nope", now)).toBe("");
  });
});
