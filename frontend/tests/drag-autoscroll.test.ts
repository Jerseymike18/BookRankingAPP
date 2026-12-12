import { describe, expect, it } from "vitest";
import { autoScrollStep } from "@/lib/use-drag-autoscroll";

// Visible list area: from y=60 (under the top bar) to y=800.
describe("drag auto-scroll step", () => {
  it("does nothing in the middle of the list", () => {
    expect(autoScrollStep(400, 60, 800)).toBe(0);
  });
  it("scrolls up near the top, faster the closer to the edge", () => {
    const shallow = autoScrollStep(140, 60, 800);
    const deep = autoScrollStep(70, 60, 800);
    expect(shallow).toBeLessThan(0);
    expect(deep).toBeLessThan(shallow);
  });
  it("keeps scrolling at full speed when pulled past the top", () => {
    expect(autoScrollStep(-50, 60, 800)).toBe(autoScrollStep(0, 60, 800));
    expect(autoScrollStep(-50, 60, 800)).toBeLessThan(0);
  });
  it("scrolls down near the bottom", () => {
    expect(autoScrollStep(790, 60, 800)).toBeGreaterThan(0);
  });
});
