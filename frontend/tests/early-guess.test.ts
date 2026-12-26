import { describe, expect, it } from "vitest";
import { earlyGuess } from "../lib/early-guess";

describe("earlyGuess", () => {
  it("says which way the reader's ratings moved the score", () => {
    expect(earlyGuess({ total: 3, own_level: { offset: -0.52, n_books: 3 } }, 3)).toMatch(/3 books you rated moved it down by about 0\.5/);
    expect(earlyGuess({ total: 1, own_level: { offset: 0.31, n_books: 1 } }, 1)).toMatch(/1 book you rated moved it up by about 0\.3/);
    expect(earlyGuess({ total: 2, own_level: { offset: 0.02, n_books: 2 } }, 2)).toMatch(/didn’t move it/);
  });
  it("never credits ratings that weren't used", () => {
    expect(earlyGuess({ total: 0 }, 0)).toMatch(/not on your ratings yet/);
    expect(earlyGuess({ total: 1 }, 1)).toMatch(/doesn’t use them yet/);
  });
  it("is silent once the reader's own library is big enough", () => {
    expect(earlyGuess({ total: 15 }, 3)).toBeNull();
  });
});
