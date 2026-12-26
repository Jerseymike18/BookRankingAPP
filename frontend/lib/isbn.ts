/**
 * From a scanned or typed ISBN to a title and author.
 *
 * The reader's own browser asks Open Library, then Apple Books for what it lacks: the two
 * free catalogues the covers already use (lib/covers.ts). Only the ISBN is sent. Nothing
 * is stored; it only saves typing, and the form stays editable.
 */
import { validEan13 } from "./ean13";

const TIMEOUT_MS = 8000;

export type IsbnBook = { title: string; author: string };

/** A 13-digit ISBN from what was scanned or typed (hyphens, spaces and the old 10-digit
 *  form allowed), or null when it isn't one. */
export function toIsbn13(text: string): string | null {
  const s = text.replace(/^\s*isbn(-1[03])?:?/i, "").replace(/[\s\-–]/g, "").toUpperCase();
  if (/^97[89]\d{10}$/.test(s)) return validEan13(s) ? s : null;
  if (!/^\d{9}[\dX]$/.test(s)) return null;
  const sum = [...s].reduce((t, c, i) => t + (c === "X" ? 10 : Number(c)) * (10 - i), 0);
  if (sum % 11 !== 0) return null;
  const body = `978${s.slice(0, 9)}`;
  const odd = [...body].reduce((t, c, i) => t + Number(c) * (i % 2 ? 3 : 1), 0);
  return `${body}${(10 - (odd % 10)) % 10}`;
}

/** One catalogue's idea of the book. */
type Named = { title?: string | null; author?: string | null };

const plain = (s: string) =>
  s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** Written in the Latin alphabet (accents fine)? */
const latin = (s?: string | null): s is string =>
  !!s && /\p{Script=Latin}/u.test(s) && !/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(s);

/** The name to put in the form. The EDITION is the book in the reader's hand ("Crime and
 *  Punishment"); its WORK can be filed under the original title ("Преступление и
 *  наказание"), but is the tidier spelling when it is the same title. */
export function pickBook(edition: Named, work: Named, apple: Named): IsbnBook | null {
  const names = (key: "title" | "author") => [edition[key], work[key], apple[key]];
  let title = names("title").find(latin) ?? names("title").find(Boolean);
  if (!title) return null;
  if (latin(work.title) && work.title && plain(title).startsWith(plain(work.title))) title = work.title;
  const author = names("author").find(latin) ?? names("author").find(Boolean) ?? "";
  return { title: title.replace(/\s*\([^)]*\)\s*$/, "").trim() || title, author };
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** The book with this ISBN, or null when no catalogue knows it. Throws when none of them
 *  could be reached. */
export async function lookupIsbn(isbn: string): Promise<IsbnBook | null> {
  let answered = false;
  const ask = async <T,>(url: string, read: (j: T) => Named): Promise<Named> => {
    try {
      const named = read((await getJson(url)) as T);
      answered = true;
      return named;
    } catch {
      return {};
    }
  };
  const [edition, work] = await Promise.all([
    ask<Record<string, { title?: string; authors?: { name?: string }[] }>>(
      `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`,
      (j) => ({ title: j[`ISBN:${isbn}`]?.title, author: j[`ISBN:${isbn}`]?.authors?.[0]?.name })),
    ask<{ docs?: { title?: string; author_name?: string[] }[] }>(
      `https://openlibrary.org/search.json?isbn=${isbn}&fields=title,author_name&limit=1`,
      (j) => ({ title: j.docs?.[0]?.title, author: j.docs?.[0]?.author_name?.[0] })),
  ]);
  const enough = [edition.title, work.title].some(latin) && [edition.author, work.author].some(latin);
  const apple = enough ? {} : await ask<{ results?: { trackName?: string; artistName?: string }[] }>(
    `https://itunes.apple.com/lookup?isbn=${isbn}`,
    (j) => ({ title: j.results?.[0]?.trackName, author: j.results?.[0]?.artistName }));
  const book = pickBook(edition, work, apple);
  if (!book && !answered) throw new Error("No book catalogue could be reached.");
  return book;
}
