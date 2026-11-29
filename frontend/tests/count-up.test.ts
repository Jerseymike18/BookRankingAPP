import { describe, expect, it } from "vitest";
import { formatFrame, parseCountable } from "../lib/count-up";

describe("parseCountable", () => {
  it("keeps decimals, grouping, prefix and suffix", () => {
    expect(parseCountable("7.42")).toEqual({ pre: "", value: 7.42, decimals: 2, grouped: false, post: "" });
    expect(parseCountable("1,204")).toMatchObject({ value: 1204, grouped: true, decimals: 0 });
    expect(parseCountable("1.2M")).toMatchObject({ value: 1.2, decimals: 1, post: "M" });
    expect(parseCountable("81.4%")).toMatchObject({ value: 81.4, post: "%" });
  });
  it("leaves non-numbers alone", () => {
    expect(parseCountable("—")).toBeNull();
    expect(parseCountable("S+")).toBeNull();
  });
});

describe("formatFrame", () => {
  it("formats frames like the final text", () => {
    const p = parseCountable("1,204 books")!;
    expect(formatFrame(p, 602)).toBe("602 books");
    expect(formatFrame(p, 1204)).toBe("1,204 books");
    expect(formatFrame(parseCountable("7.42")!, 3.7)).toBe("3.70");
  });
});
