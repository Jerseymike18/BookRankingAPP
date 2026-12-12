import { describe, expect, it } from "vitest";
import { parseThemePref, resolveTheme, THEME_BOOT_SCRIPT } from "@/lib/theme";

describe("theme preference", () => {
  it("parses stored values, defaulting to auto", () => {
    expect(parseThemePref("light")).toBe("light");
    expect(parseThemePref("dark")).toBe("dark");
    expect(parseThemePref(null)).toBe("auto");
    expect(parseThemePref("purple")).toBe("auto");
  });
  it("auto follows the device; explicit choices override it", () => {
    expect(resolveTheme("auto", true)).toBe("dark");
    expect(resolveTheme("auto", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
  it("boot script is valid JS", () => {
    expect(() => new Function(THEME_BOOT_SCRIPT)).not.toThrow();
  });
});
