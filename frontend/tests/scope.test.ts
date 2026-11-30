import { describe, expect, it } from "vitest";
import { moreReadKind, parseTypeScope } from "@/lib/scope";

describe("moreReadKind", () => {
  it("opens on the shelf read most", () => {
    expect(moreReadKind(143, 6)).toBe("fiction");
    expect(moreReadKind(4, 30)).toBe("nonfiction");
  });
  it("ties and unknown counts fall back to fiction", () => {
    expect(moreReadKind(5, 5)).toBe("fiction");
    expect(moreReadKind(null, null)).toBe("fiction");
    expect(moreReadKind(undefined, 3)).toBe("nonfiction");
  });
  it("an explicit ?type= still wins", () => {
    expect(parseTypeScope("fiction", moreReadKind(1, 9), false)).toBe("fiction");
    expect(parseTypeScope(undefined, moreReadKind(1, 9), false)).toBe("nonfiction");
  });
});
