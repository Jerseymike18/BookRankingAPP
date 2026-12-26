import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupIsbn, pickBook, toIsbn13 } from "../lib/isbn";

describe("toIsbn13", () => {
  it("takes 13 digits, hyphens, a label and the old 10-digit form", () => {
    for (const s of ["9780441013593", "978-0-441-01359-3", " ISBN-13: 978 0441013593 ", "0441013597", "0-441-01359-7"]) {
      expect(toIsbn13(s)).toBe("9780441013593");
    }
    expect(toIsbn13("043942089X")).toBe("9780439420891");
  });
  it("refuses a mistyped number and other shop barcodes", () => {
    for (const s of ["9780441013594", "0441013598", "0076783007994", "978044101", "", "Dune"]) expect(toIsbn13(s)).toBeNull();
  });
});

describe("pickBook", () => {
  it("uses the edition's English title when the work is filed under the original", () => {
    expect(pickBook({ title: "Crime and Punishment", author: "Фёдор Достоевский" },
      { title: "Преступление и наказание", author: "Фёдор Достоевский" },
      { title: "Crime and Punishment", author: "Fyodor Dostoyevsky" }))
      .toEqual({ title: "Crime and Punishment", author: "Fyodor Dostoyevsky" });
  });
  it("uses the work's tidier spelling of the same title", () => {
    expect(pickBook({ title: "Gardens of the moon", author: "Steven Erikson" }, { title: "Gardens of the Moon" }, {})?.title).toBe("Gardens of the Moon");
    expect(pickBook({ title: "Sapiens A brief Story of Human Kind" }, { title: "Sapiens" }, {})?.title).toBe("Sapiens");
    expect(pickBook({ title: "Hypérion" }, { title: "Hyperion" }, {})?.title).toBe("Hyperion");
  });
  it("drops a series note, and keeps an original title when it is all there is", () => {
    expect(pickBook({ title: "Dune (Dune Chronicles, Book 1)", author: "Frank Herbert" }, {}, {})?.title).toBe("Dune");
    expect(pickBook({ title: "三体" }, {}, {})).toEqual({ title: "三体", author: "" });
    expect(pickBook({}, {}, {})).toBeNull();
  });
});

describe("lookupIsbn", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (by: (url: string) => unknown) => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      const body = by(url);
      if (body === undefined) throw new Error("offline");
      return { ok: true, json: async () => body };
    });
    return asked;
  };
  const isbn = "9780441013593";
  it("doesn't trouble Apple when Open Library knows the book", async () => {
    const asked = answer((u) => (u.includes("api/books")
      ? { [`ISBN:${isbn}`]: { title: "Dune", authors: [{ name: "Frank Herbert" }] } } : { docs: [] }));
    expect(await lookupIsbn(isbn)).toEqual({ title: "Dune", author: "Frank Herbert" });
    expect(asked.some((u) => u.includes("apple"))).toBe(false);
  });
  it("falls back to Apple, says when nobody knows it, and throws when nobody answered", async () => {
    answer((u) => (u.includes("apple") ? { results: [{ trackName: "Dune", artistName: "Frank Herbert" }] } : undefined));
    expect(await lookupIsbn(isbn)).toEqual({ title: "Dune", author: "Frank Herbert" });
    answer((u) => (u.includes("api/books") ? {} : u.includes("apple") ? { results: [] } : { docs: [] }));
    expect(await lookupIsbn(isbn)).toBeNull();
    answer(() => undefined);
    await expect(lookupIsbn(isbn)).rejects.toThrow();
  });
});
