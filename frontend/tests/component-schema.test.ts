import { describe, it, expect } from "vitest";
import { COMPONENT_CATEGORIES_BY_KIND, compSortKey, meanScored } from "@/lib/component-schema";

describe("meanScored (series category/component sort)", () => {
  it("averages only scored values — a stored 0 means not scored", () => {
    expect(meanScored([8, 9, 0, null, undefined])).toBe(8.5);
  });
  it("is null when nothing is scored", () => {
    expect(meanScored([0, null])).toBeNull();
    expect(meanScored([])).toBeNull();
  });
});

describe("component schema", () => {
  it("has the 14 fiction and 12 nonfiction components (CLAUDE.md scoring model)", () => {
    const count = (k: "fiction" | "nonfiction") =>
      Object.values(COMPONENT_CATEGORIES_BY_KIND[k]).flat().length;
    expect(count("fiction")).toBe(14);
    expect(count("nonfiction")).toBe(12);
  });
  it("namespaces component sort keys", () => {
    expect(compSortKey("Depth")).toBe("comp:Depth");
  });
});
