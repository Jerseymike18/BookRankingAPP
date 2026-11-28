import { describe, it, expect } from "vitest";
import { coverKey, searchAttempts } from "@/lib/covers";

// Must stay byte-identical to book_covers.cover_key (Python) — the server keys
// its answers this way and the client looks them up by the same string.
describe("coverKey", () => {
  it("matches the backend normalization", () => {
    expect(coverKey("The Name of the Wind!", "Patrick  Rothfuss")).toBe(
      "the name of the wind|patrick rothfuss",
    );
    expect(coverKey("Café", "Gabriel García Márquez")).toBe("cafe|gabriel garcia marquez");
    expect(coverKey("Mistborn: The Final Empire", "")).toBe("mistborn the final empire|");
  });
});

describe("searchAttempts", () => {
  it("mirrors book_covers.fetch_cover's search order", () => {
    expect(searchAttempts("The Way of Kings (Stormlight #1)", "Brandon Sanderson")).toEqual([
      { title: "The Way of Kings", author: "Brandon Sanderson" },
      { title: "The Way of Kings", author: "Sanderson" },
    ]);
    expect(searchAttempts("Mistborn: The Final Empire", "Sanderson")).toEqual([
      { title: "Mistborn: The Final Empire", author: "Sanderson" },
      { title: "Mistborn", author: "Sanderson" },
    ]);
    expect(searchAttempts("Dune", "")).toEqual([{ title: "Dune" }]);
  });
});
