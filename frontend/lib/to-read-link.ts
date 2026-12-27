import { normTitle } from "./norm-title";
import type { BookKind } from "./types";

/** The server's answer to saving a prediction for a book that is on To-Read already
 *  (core.ALREADY_LISTED). Not a failure: the book is where the reader wanted it. */
export const ALREADY_LISTED = "Already in To-Read.";

/** The To-Read page on one library; with a title, it opens that book. */
export function toReadHref(kind: BookKind, title?: string): string {
  const q = new URLSearchParams({ type: kind });
  if (title) q.set("book", title);
  return `/read-queue?${q.toString()}`;
}

/** Read a link back. `kind` is null when the link names no library. */
export function linkedToReadBook(q: { get(name: string): string | null }): { kind: BookKind | null; title: string } | null {
  const title = q.get("book")?.trim();
  if (!title) return null;
  const type = q.get("type");
  return { kind: type === "fiction" || type === "nonfiction" ? type : null, title };
}

/** The same address without the book, so closing it, or a reload, stays on the list. */
export function withoutLinkedBook(url: string): string {
  const u = new URL(url);
  u.searchParams.delete("book");
  return u.pathname + u.search + u.hash;
}

/** The linked book on the list: its exact title, else the same title typed differently.
 *  normTitle is empty for a title with no Latin letters, so that one must match exactly. */
export function findLinkedBook<R extends { title: string }>(books: readonly R[], title: string): R | undefined {
  const want = normTitle(title);
  return books.find((b) => b.title.trim() === title.trim())
    ?? (want ? books.find((b) => normTitle(b.title) === want) : undefined);
}
