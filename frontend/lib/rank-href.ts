import type { BookKind } from "./types";

/** Add a Book, pre-filled with this book's title, author, genre and series. */
export function rankHref(slot: {
  title: string; author: string; genre?: string | null; words?: number | null;
  series?: string | null; series_number?: number | string | null;
}, kind: BookKind): string {
  const q = new URLSearchParams({ kind, title: slot.title, author: slot.author });
  if (slot.words && slot.words > 0) q.set("words", String(slot.words));
  if (slot.genre) q.set("genre", slot.genre);
  if (slot.series) q.set("series", slot.series);
  if (slot.series_number != null) q.set("series_number", String(slot.series_number));
  return `/add-book?${q.toString()}`;
}
