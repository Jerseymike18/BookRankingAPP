import { describe, expect, it } from "vitest";
import { findLinkedBook, linkedToReadBook, toReadHref, withoutLinkedBook } from "@/lib/to-read-link";

const parse = (href: string) => new URL(href, "https://example.org").searchParams;

describe("a link to one To-Read book", () => {
  it("round-trips the library and an awkward title", () => {
    for (const title of ["Dune", "A + B & C?", "Ž: 100% #1", "I, Claudius"]) {
      expect(linkedToReadBook(parse(toReadHref("nonfiction", title)))).toEqual({ kind: "nonfiction", title });
    }
  });
  it("names no book on a plain link, and no library when the address has none", () => {
    expect(toReadHref("fiction")).toBe("/read-queue?type=fiction");
    expect(linkedToReadBook(parse("/read-queue?type=fiction"))).toBeNull();
    expect(linkedToReadBook(parse("/read-queue?book=%20"))).toBeNull();
    expect(linkedToReadBook(parse("/read-queue?book=Dune&type=x"))).toEqual({ kind: null, title: "Dune" });
  });
  it("drops only the book from the address", () => {
    expect(withoutLinkedBook("https://example.org/read-queue?type=fiction&book=Dune")).toBe("/read-queue?type=fiction");
    expect(withoutLinkedBook("https://example.org/read-queue?book=Dune")).toBe("/read-queue");
  });
  it("finds the exact title before a similar one, and never guesses at a non-Latin one", () => {
    const list = [{ title: "The Stranger" }, { title: "Stranger" }, { title: "雪国" }];
    expect(findLinkedBook(list, "Stranger")?.title).toBe("Stranger");
    expect(findLinkedBook(list, "the stranger!")?.title).toBe("The Stranger");
    expect(findLinkedBook(list, "雪国")?.title).toBe("雪国");
    expect(findLinkedBook(list, "人間失格")).toBeUndefined();
  });
});
