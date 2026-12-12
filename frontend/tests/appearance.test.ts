import { describe, expect, it } from "vitest";
import { APPEARANCE_BOOT_SCRIPT, formatScore, parseSetting, resolveMotion, resolveTheme } from "@/lib/appearance";

describe("appearance settings", () => {
  it("parses stored values, falling back to each default", () => {
    expect(parseSetting("theme", "dark")).toBe("dark");
    expect(parseSetting("theme", null)).toBe("auto");
    expect(parseSetting("theme", "purple")).toBe("auto");
    expect(parseSetting("tint", "off")).toBe("off");
    expect(parseSetting("tint", "compact")).toBe("full");
    expect(parseSetting("density", "compact")).toBe("compact");
    expect(parseSetting("density", "")).toBe("comfortable");
    expect(parseSetting("text", "large")).toBe("large");
    expect(parseSetting("text", "huge")).toBe("default");
    expect(parseSetting("motion", "more")).toBe("more");
    expect(parseSetting("motion", null)).toBe("auto");
  });
  it("auto follows the device; explicit choices override it", () => {
    expect(resolveTheme("auto", true)).toBe("dark");
    expect(resolveTheme("auto", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
  it("motion: auto follows the device; Reduced and More override it", () => {
    expect(resolveMotion("auto", true)).toBe("reduce");
    expect(resolveMotion("auto", false)).toBe(null);
    expect(resolveMotion("reduced", false)).toBe("reduce");
    expect(resolveMotion("more", true)).toBe("more");
  });
  it("score format: two decimals by default, one on request", () => {
    expect(formatScore(8.744, "hundredths")).toBe("8.74");
    expect(formatScore(8.744, "tenths")).toBe("8.7");
    expect(parseSetting("score", "bogus")).toBe("hundredths");
    expect(parseSetting("covers", "plain")).toBe("plain");
    expect(parseSetting("covers", "tiles")).toBe("covers");
  });
  it("default shelf parses to auto unless a shelf is named", () => {
    expect(parseSetting("shelf", "nonfiction")).toBe("nonfiction");
    expect(parseSetting("shelf", undefined)).toBe("auto");
    expect(parseSetting("shelf", "all")).toBe("auto");
  });
  it("boot script is valid JS", () => {
    expect(() => new Function(APPEARANCE_BOOT_SCRIPT)).not.toThrow();
  });
});
