import { expect, it } from "vitest";
import { amazonSearchUrl } from "../lib/buy-link";

it("builds an Amazon books search for title + author", () => {
  const u = new URL(amazonSearchUrl(" Wind and Truth ", "Brandon Sanderson"));
  expect(u.origin + u.pathname).toBe("https://www.amazon.com/s");
  expect(u.searchParams.get("k")).toBe("Wind and Truth Brandon Sanderson");
  expect(u.searchParams.get("i")).toBe("stripbooks");
  expect([...u.searchParams.keys()]).toEqual(["k", "i"]);
});

it("encodes punctuation and copes with a missing author", () => {
  const u = new URL(amazonSearchUrl("Rock & Roll: A History?", ""));
  expect(u.searchParams.get("k")).toBe("Rock & Roll: A History?");
});
