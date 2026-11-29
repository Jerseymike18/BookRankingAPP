/**
 * Book covers — the browser half of backend/book_covers.py.
 *
 * 1. Ask POST /api/covers for what the shared cache already knows (instant).
 * 2. For the rest ("pending"), search from THIS browser — Open Library, then
 *    Apple Books / audiobooks for what it lacks (a few percent: indie and
 *    newer titles, or works with no image). The server can't: Open Library
 *    tarpits Railway's datacenter egress, while both answer browsers quickly
 *    and allow CORS.
 * 3. Report what was found back (/api/covers/report, signed-in readers only), so
 *    the next visitor gets it from step 1.
 *
 * Presentation only. Requests from <BookCover>s in the same tick are batched;
 * answers live in a module-level map for the life of the page. The static
 * showcase has no backend and never asks.
 */
import { reportCovers } from "@/lib/api";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const STATIC = process.env.NEXT_PUBLIC_STATIC_DATA === "1";
const BATCH = 60;          // the endpoint's max per call
const FLUSH_MS = 150;      // gather a scroll's worth of covers into one call
const OL_CONCURRENCY = 4;  // Open Library slows sharply past a few at once
const OL_TIMEOUT_MS = 8000;
/** Must match book_covers.SEARCH_VERSION. Bump when the search gains fallbacks:
 *  the server then retries every "no cover" an older search stored. */
export const SEARCH_VERSION = 4;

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

/** One Open Library search; `surname`, when set, must appear in a result's
 *  author_name for it to count (the loose free-text fallback). */
export type Attempt = { params: Record<string, string>; surname?: string };

/** The Open Library searches to try, in order — mirrors book_covers.fetch_cover:
 *  bare title + author, + author surname, the title before a colon, then free
 *  text (forgives "11" vs "Eleven", a leading "The") checked against the surname. */
export function searchAttempts(title: string, author: string): Attempt[] {
  const bare = (title ?? "").replace(/\s*\(.*?\)\s*$/, "").trim();
  const a = (author ?? "").trim();
  const out: Record<string, string>[] = [];
  if (a) out.push({ title: bare, author: a });
  const last = a.split(/\s+/).pop();
  if (last && last !== a) out.push({ title: bare, author: last });
  if (bare.includes(":")) {
    const head = bare.split(":")[0].trim();
    out.push(a ? { title: head, author: a } : { title: head });
  }
  if (out.length === 0) out.push({ title: bare });
  const attempts: Attempt[] = out.map((params) => ({ params }));
  if (last) attempts.push({ params: { q: `${bare} ${a}` }, surname: last.toLowerCase() });
  return attempts;
}

type Waiter = (url: string | null) => void;
type Book = { key: string; title: string; author: string };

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
    if (!timer) timer = setTimeout(flush, FLUSH_MS);
  });
}

function settle(key: string, url: string | null) {
  known.set(key, url);
  const w = waiting.get(key);
  waiting.delete(key);
  w?.waiters.forEach((fn) => fn(url));
  watchers.get(key)?.forEach((fn) => fn(url));
  watchers.delete(key);
}

/* Passive listeners: told when a cover becomes known, without asking for it.
   The cover tint uses this, so only a cover actually on screen (BookCover's
   lazy request) costs a lookup — the tint never queues one of its own. */
const watchers = new Map<string, Set<Waiter>>();

/** Call `fn` once this book's cover is known (immediately if it already is).
 *  Never starts a lookup. Returns an unsubscribe. */
export function watchCover(title: string, author: string, fn: Waiter): () => void {
  const key = coverKey(title, author);
  if (known.has(key)) {
    fn(known.get(key) ?? null);
    return () => {};
  }
  let set = watchers.get(key);
  if (!set) watchers.set(key, (set = new Set()));
  set.add(fn);
  return () => { set!.delete(fn); };
}

/** Lowercased, accent-free, punctuation-free — for comparing titles. */
function normTitle(s: string): string {
  return (s ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const NUM_WORDS = ("zero one two three four five six seven eight nine ten eleven twelve " +
  "thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty").split(" ");
const ARTICLES = new Set(["the", "a", "an"]);

/** Loose form of the part of a title before any colon / bracket — mirrors
 *  book_covers._title_head: normalized, a leading article dropped, small
 *  numbers spelled out ("Station 11" ≡ "Station Eleven"). */
function titleHead(t: string): string {
  let words = normTitle((t ?? "").replace(/\s*\(.*?\)\s*/g, " ").split(":")[0]).split(" ").filter(Boolean);
  words = words.map((w) => (/^\d+$/.test(w) && Number(w) < NUM_WORDS.length ? NUM_WORDS[Number(w)] : w));
  if (words.length > 1 && ARTICLES.has(words[0])) words = words.slice(1);
  return words.join(" ");
}

/** Does a search result / store listing ("The Way of Edan: The Edan Trilogy,
 *  Book One (Unabridged)") name THIS book? Mirrors book_covers.same_title. The
 *  loose heads must match — a shared author alone isn't enough (that's how
 *  Deadhouse Gates got Memories of Ice's cover, and "A Succession of Bad Days"
 *  the wrong Saunders). A listing that leads with a series name
 *  ("Malazan Book of the Fallen: Deadhouse Gates") also matches after its colon. */
export function sameTitle(listing: string, title: string): boolean {
  const b = titleHead(title);
  if (!b) return false;
  if (titleHead(listing) === b) return true;
  const i = (listing ?? "").indexOf(":");
  return i >= 0 && titleHead(listing.slice(i + 1)) === b;
}

type OlDoc = { cover_i?: number; title?: string; author_name?: string[] };

/** The first Open Library result that is THIS book and has a cover: a positive
 *  cover id, the same title, and (for the loose free-text search) the author's
 *  surname. Exported for tests. */
export function pickOpenLibraryCover(docs: OlDoc[], title: string, surname?: string): number | null {
  const hit = docs.find(
    (d) =>
      Number.isInteger(d.cover_i) &&
      d.cover_i! > 0 &&
      sameTitle(d.title ?? "", title) &&
      (!surname || (d.author_name ?? []).some((n) => n.toLowerCase().includes(surname))),
  );
  return hit ? hit.cover_i! : null;
}

/** Turn Apple's 100px artwork URL into the 400×600 bounding-box size. */
export function appleArtwork(url100: string): string | null {
  const m = /^(https:\/\/is\d-ssl\.mzstatic\.com\/image\/thumb\/[A-Za-z0-9._/-]+)\/\d+x\d+bb\.(?:jpg|png)$/.exec(url100);
  return m ? `${m[1]}/400x600bb.jpg` : null;
}

/** One Apple Books / audiobook search. A URL, "" (answered, no match), or null
 *  (refused or unreachable — e.g. its per-visitor rate limit). */
async function appleLookUp(title: string, author: string, media: "ebook" | "audiobook"): Promise<string | null> {
  const surname = (author ?? "").trim().split(/\s+/).pop()?.toLowerCase() ?? "";
  if (!surname) return "";
  const q = new URLSearchParams({ term: `${title} ${author}`, media, limit: "8" });
  try {
    const res = await fetch(`https://itunes.apple.com/search?${q}`, { signal: AbortSignal.timeout(OL_TIMEOUT_MS) });
    if (!res.ok) return null;
    const results: { trackName?: string; collectionName?: string; artistName?: string; artworkUrl100?: string }[] =
      (await res.json()).results ?? [];
    for (const r of results) {
      const name = r.trackName ?? r.collectionName ?? "";
      if (!(r.artistName ?? "").toLowerCase().includes(surname)) continue;
      if (!sameTitle(name, title)) continue;
      const art = r.artworkUrl100 && appleArtwork(r.artworkUrl100);
      if (art) return art;
    }
    return "";
  } catch {
    return null;
  }
}

/** One book: Open Library first, then Apple Books, then Apple audiobooks.
 *  A cover URL, "" (every source answered and none has it), or null (a source
 *  couldn't be asked — so the answer isn't final and isn't reported). */
async function lookUp(title: string, author: string): Promise<string | null> {
  const ol = await openLibraryLookUp(title, author);
  if (ol) return ol;
  let final = ol === "";
  for (const media of ["ebook", "audiobook"] as const) {
    const a = await appleLookUp(title, author, media);
    if (a) return a;
    if (a === null) final = false;
  }
  return final ? "" : null;
}

/** One book on Open Library: a cover URL, "" (searched, none), or null (unreachable). */
async function openLibraryLookUp(title: string, author: string): Promise<string | null> {
  let reached = false;
  for (const { params, surname } of searchAttempts(title, author)) {
    const q = new URLSearchParams({ ...params, fields: "cover_i,title,author_name", limit: "5" });
    try {
      const res = await fetch(`https://openlibrary.org/search.json?${q}`, {
        signal: AbortSignal.timeout(OL_TIMEOUT_MS),
      });
      if (!res.ok) continue;
      reached = true;
      const docs: OlDoc[] = (await res.json()).docs ?? [];
      const id = pickOpenLibraryCover(docs, title, surname);
      if (id) return `https://covers.openlibrary.org/b/id/${id}-M.jpg`;
    } catch {
      /* timeout / network — try the next form, else report unreachable */
    }
  }
  return reached ? "" : null;
}

const olQueue: Book[] = [];
let olActive = 0;
let toReport: { title: string; author: string; url: string; v: number }[] = [];
let reportTimer: ReturnType<typeof setTimeout> | null = null;

function queueReport(item: { title: string; author: string; url: string; v: number }) {
  toReport.push(item);
  if (toReport.length >= BATCH) sendReports();
  else if (!reportTimer) reportTimer = setTimeout(sendReports, 1500);
}

function sendReports() {
  if (reportTimer) clearTimeout(reportTimer);
  reportTimer = null;
  const items = toReport;
  toReport = [];
  void reportCovers(items);
}

function pumpOpenLibrary() {
  while (olActive < OL_CONCURRENCY && olQueue.length) {
    // Newest first: the latest requests are the covers the reader has just
    // scrolled to, so they jump ahead of ones queued for rows long gone by.
    const b = olQueue.pop()!;
    olActive++;
    lookUp(b.title, b.author)
      .then((url) => {
        settle(b.key, url || null);
        if (url !== null) queueReport({ title: b.title, author: b.author, url, v: SEARCH_VERSION });
      })
      .finally(() => {
        olActive--;
        pumpOpenLibrary();
      });
  }
}

async function flush() {
  timer = null;
  const batch = [...waiting.entries()].slice(0, BATCH);
  if (waiting.size > BATCH) timer = setTimeout(flush, FLUSH_MS);
  const books: Book[] = batch.map(([key, { title, author }]) => ({ key, title, author }));
  let pending: Set<string>;
  try {
    const res = await fetch(`${API}/api/covers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ books: books.map(({ title, author }) => ({ title, author })) }),
    });
    if (!res.ok) throw new Error(String(res.status));
    const data: { covers?: Record<string, string | null>; pending?: string[] } = await res.json();
    pending = new Set(data.pending ?? []);
    for (const b of books) {
      if (!pending.has(b.key)) settle(b.key, data.covers?.[b.key] ?? null);
    }
  } catch {
    // Cache unreachable: look everything up directly; nothing is lost.
    pending = new Set(books.map((b) => b.key));
  }
  // Guard against a batch re-entering the queue while its lookups are in flight.
  for (const b of books) {
    if (pending.has(b.key) && !olQueue.some((q) => q.key === b.key)) olQueue.push(b);
  }
  pumpOpenLibrary();
}
