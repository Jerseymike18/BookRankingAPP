/**
 * Book covers — client side of POST /api/covers (backend/book_covers.py).
 *
 * Presentation only. Each <BookCover> asks for its own cover when it scrolls near
 * the viewport; requests made in the same tick are batched into one call. Answers
 * live in a module-level map for the life of the page (survives client-side
 * navigation, no storage). The static showcase has no backend, so it never asks
 * and every cover renders its fallback.
 */

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const STATIC = process.env.NEXT_PUBLIC_STATIC_DATA === "1";
const BATCH = 60;       // the endpoint's max per call
const MAX_ROUNDS = 6;   // re-asks for books the server deferred ("pending")

/** Must match book_covers.cover_key exactly: NFKD, strip marks, lowercase,
 *  runs of non [a-z0-9] → one space, trimmed; "title|author". */
export function coverKey(title: string, author: string): string {
  const norm = (s: string) =>
    (s ?? "")
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  return `${norm(title)}|${norm(author)}`;
}

type Waiter = (url: string | null) => void;

const known = new Map<string, string | null>();
const waiting = new Map<string, { title: string; author: string; waiters: Waiter[] }>();
let timer: ReturnType<typeof setTimeout> | null = null;

/** The cover already known for a book: a URL, null (none), or undefined (not asked yet). */
export function knownCover(title: string, author: string): string | null | undefined {
  return known.get(coverKey(title, author));
}

export function requestCover(title: string, author: string): Promise<string | null> {
  const key = coverKey(title, author);
  if (known.has(key)) return Promise.resolve(known.get(key) ?? null);
  if (STATIC || !title) return Promise.resolve(null);
  return new Promise((resolve) => {
    const w = waiting.get(key);
    if (w) w.waiters.push(resolve);
    else waiting.set(key, { title, author, waiters: [resolve] });
    if (!timer) timer = setTimeout(flush, 30);
  });
}

function settle(key: string, url: string | null) {
  known.set(key, url);
  const w = waiting.get(key);
  waiting.delete(key);
  w?.waiters.forEach((fn) => fn(url));
}

async function flush() {
  timer = null;
  const batch = [...waiting.entries()].slice(0, BATCH);
  if (waiting.size > BATCH) timer = setTimeout(flush, 30);
  let todo = batch.map(([key, { title, author }]) => ({ key, title, author }));
  for (let round = 0; todo.length && round < MAX_ROUNDS; round++) {
    let data: { covers?: Record<string, string | null>; pending?: string[] };
    try {
      const res = await fetch(`${API}/api/covers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ books: todo.map(({ title, author }) => ({ title, author })) }),
      });
      if (!res.ok) throw new Error(String(res.status));
      data = await res.json();
    } catch {
      todo.forEach(({ key }) => settle(key, null));   // fallback; no retry storm
      return;
    }
    const pending = new Set(data.pending ?? []);
    for (const t of todo) {
      if (!pending.has(t.key)) settle(t.key, data.covers?.[t.key] ?? null);
    }
    todo = todo.filter((t) => pending.has(t.key));
  }
  todo.forEach(({ key }) => settle(key, null));
}
