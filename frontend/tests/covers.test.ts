import { describe, it, expect } from "vitest";
import { coverKey, searchAttempts, sameTitle, appleArtwork } from "@/lib/covers";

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

describe("Apple fallback", () => {
  it("matches a listing only on the same title (mirrors book_covers.same_title)", () => {
    expect(sameTitle("The Way of Edan: The Edan Trilogy, Book One (Unabridged)", "The Way of Edan")).toBe(true);
    expect(sameTitle("Soldiers and Ghosts", "Soldiers and Ghosts: A History of Battle in Classical Antiquity")).toBe(true);
    expect(sameTitle("Dream A Carnal Dream", "A Succession of Bad Days")).toBe(false);
  });
  it("resizes Apple's 100px artwork to the stored 400x600 shape", () => {
    const base = "https://is1-ssl.mzstatic.com/image/thumb/Publication211/v4/ff/5b/6c/x/9780765399953.jpg";
    expect(appleArtwork(`${base}/100x100bb.jpg`)).toBe(`${base}/400x600bb.jpg`);
    expect(appleArtwork("https://evil.example/100x100bb.jpg")).toBeNull();
  });
});
