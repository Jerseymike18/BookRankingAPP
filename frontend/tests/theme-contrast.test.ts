import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";

const css = readFileSync("app/globals.css", "utf8");
const dark = css.indexOf(':root[data-theme="dark"] {');
function luminance(hex: string) {
  const [r, g, b] = hex.match(/../g)!.map(pair => {
    const n = parseInt(pair, 16) / 255;
    return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4;
  });
  return r * .2126 + g * .7152 + b * .0722;
}

for (const theme of ["light", "dark"]) {
  const source = css.slice(0, theme === "light" ? dark : css.indexOf("}", dark));
  const colors = Object.fromEntries([...source.matchAll(/--color-([\w-]+):\s*#([a-f0-9]{6});/gi)].map(m => [m[1], luminance(m[2])]));
  function check(a: string, b: string, min = 4.5) {
    const ratio = (Math.max(colors[a], colors[b]) + .05) / (Math.min(colors[a], colors[b]) + .05);
    expect(ratio, a + " on " + b).toBeGreaterThanOrEqual(min);
  }
  describe(theme + " contrast", () => {
    it("keeps chart text readable on cards and pages", () => {
      for (const bg of ["surface", "ground", "surface-2"]) {
        for (const ink of ["ink", "muted", "faint"]) check(ink, bg);
      }
    });
    it("separates action backgrounds from chart marks", () => {
      check("on-accent", theme === "dark" ? "action" : "sage");
      check("sage", "surface", 3);
      check("on-forest-muted", "forest");
    });
  });
}
