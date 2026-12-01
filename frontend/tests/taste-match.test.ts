import { describe, expect, it } from "vitest";
import { tasteMatch, pearson, bookKey, verdictFor } from "../lib/taste-match";

const mine = [
  { title: "The Way of Kings", author: "Brandon Sanderson", wa: 9.0 },
  { title: "Dune", author: "Frank Herbert", wa: 8.0 },
  { title: "Gardens of the Moon", author: "Steven Erikson", wa: 6.0 },
  { title: "Only Mine", author: "X", wa: 7.0 },
];
const theirs = [
  { title: "the way of kings", author: "B. Sanderson", wa: 8.5 },
  { title: "Dune", author: "Frank Herbert", wa: 7.0 },
  { title: "Gardens of the Moon", author: "Steven Erikson", wa: 6.5 },
  { title: "Hyperion", author: "Dan Simmons", wa: 9.5 },
  { title: "Piranesi", author: "Susanna Clarke", wa: 9.0 },
];

describe("tasteMatch", () => {
  const m = tasteMatch(mine, theirs, [{ title: "Piranesi", author: "Susanna Clarke", wa: 8.2 }]);
  it("finds shared books loosely (case, initials) and correlates them", () => {
    expect(m.shared.map((s) => s.title)).toEqual(["The Way of Kings", "Dune", "Gardens of the Moon"]);
    expect(m.r).toBeGreaterThan(0.6);
    expect(m.verdict).toBe("Very similar taste");
    expect(m.meanDiff).toBeCloseTo(1 / 3);
  });
  it("orders disagreements by size", () => {
    expect(m.disagreements[0].title).toBe("Dune");
  });
  it("lists their favourites you haven't read, with your To-Read prediction", () => {
    expect(m.theirFavourites).toEqual([
      { title: "Hyperion", author: "Dan Simmons", theirs: 9.5, predicted: null },
      { title: "Piranesi", author: "Susanna Clarke", theirs: 9.0, predicted: 8.2 },
    ]);
  });
  it("needs three shared books before it judges", () => {
    const few = tasteMatch(mine.slice(0, 2), theirs, []);
    expect(few.r).toBeNull();
    expect(few.verdict).toBe("Too few books in common to compare");
  });
});

describe("helpers", () => {
  it("pearson", () => {
    expect(pearson([1, 2, 3], [2, 4, 6])).toBeCloseTo(1);
    expect(pearson([1, 2, 3], [3, 2, 1])).toBeCloseTo(-1);
    expect(pearson([1, 1, 1], [1, 2, 3])).toBeNull();
  });
  it("bookKey matches on title + surname", () => {
    expect(bookKey("The Hobbit", "J.R.R. Tolkien")).toBe(bookKey("Hobbit", "Tolkien"));
  });
  it("verdict bands", () => {
    expect(verdictFor(null, 0)).toBe("No books in common yet");
    expect(verdictFor(-0.2, 10)).toBe("Opposite taste");
  });
});
