import { expect, it } from "vitest";
import { scaleProblem } from "../lib/rating-scale";

const bands = [{ key: "poor", label: "poor" }, { key: "good", label: "good" }];

it("accepts a rising scale and names the first problem otherwise", () => {
  expect(scaleProblem(bands, { poor: "4", good: "8" })).toBeNull();
  expect(scaleProblem(bands, { poor: "8", good: "8" })).toBeNull();
  expect(scaleProblem(bands, { poor: "9", good: "8" })).toMatch(/good.*weaker/);
  expect(scaleProblem(bands, { poor: "", good: "8" })).toMatch(/poor.*0 and 10/);
  expect(scaleProblem(bands, { poor: "4", good: "11" })).toMatch(/good/);
});
