/** Rereads on the year views (`lib/reads`): a book counts in every year read. */
import { describe, expect, it } from "vitest";
import { isRereadIn, readIn, readsInYear, readYears } from "@/lib/reads";

const once = { year_read: 2025 };
const twice = { year_read: 2026, earlier_reads: [{ year_read: 2024, read_month: 3 }] };
const sameYear = { year_read: 2026, earlier_reads: [{ year_read: 2026, read_month: 1 }] };

describe("reads", () => {
  it("lists every year read", () => {
    expect(readYears(once)).toEqual([2025]);
    expect(readYears(twice)).toEqual([2026, 2024]);
    expect(readYears(sameYear)).toEqual([2026]);
  });
  it("matches any read's year", () => {
    expect(readIn(twice, 2024)).toBe(true);
    expect(readIn(twice, 2026)).toBe(true);
    expect(readIn(twice, 2025)).toBe(false);
  });
  it("marks the latest read's year as the reread", () => {
    expect(isRereadIn(twice, 2026)).toBe(true);
    expect(isRereadIn(twice, 2024)).toBe(false);
    expect(isRereadIn(once, 2025)).toBe(false);
    expect(isRereadIn(twice)).toBe(true);
  });
  it("counts two reads in one year twice", () => {
    expect(readsInYear(sameYear, 2026)).toBe(2);
    expect(readsInYear(twice, 2024)).toBe(1);
  });
});
