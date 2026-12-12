import { describe, expect, it } from "vitest";
import { APPEARANCE_BOOT_SCRIPT, parseSetting, resolveTheme } from "@/lib/appearance";

describe("appearance settings", () => {
  it("parses stored values, falling back to each default", () => {
    expect(parseSetting("theme", "dark")).toBe("dark");
    expect(parseSetting("theme", null)).toBe("auto");
    expect(parseSetting("theme", "purple")).toBe("auto");
    expect(parseSetting("tint", "off")).toBe("off");
    expect(parseSetting("tint", "compact")).toBe("full");
    expect(parseSetting("density", "compact")).toBe("compact");
    expect(parseSetting("density", "")).toBe("comfortable");
  });
  it("auto follows the device; explicit choices override it", () => {
    expect(resolveTheme("auto", true)).toBe("dark");
    expect(resolveTheme("auto", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
  it("boot script is valid JS", () => {
    expect(() => new Function(APPEARANCE_BOOT_SCRIPT)).not.toThrow();
  });
});
