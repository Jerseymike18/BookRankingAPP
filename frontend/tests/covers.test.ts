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
      { params: { title: "The Way of Kings", author: "Brandon Sanderson" } },
      { params: { title: "The Way of Kings", author: "Sanderson" } },
      { params: { q: "The Way of Kings Brandon Sanderson" }, surname: "sanderson" },
    ]);
    expect(searchAttempts("Mistborn: The Final Empire", "Sanderson")).toEqual([
      { params: { title: "Mistborn: The Final Empire", author: "Sanderson" } },
      { params: { title: "Mistborn", author: "Sanderson" } },
      { params: { q: "Mistborn: The Final Empire Sanderson" }, surname: "sanderson" },
    ]);
    expect(searchAttempts("Dune", "")).toEqual([{ params: { title: "Dune" } }]);
  });
});
