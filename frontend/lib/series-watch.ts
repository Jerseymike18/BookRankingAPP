/**
 * SERIES WATCH — books in a series you haven't read and don't have on your
 * To-Read list, found on Open Library. The browser asks Open Library itself
 * (the CSP already allows it for covers); nothing is stored server-side, and a
 * series' answer is kept in sessionStorage for the visit.
 *
 * Open Library's series data is noisy: box sets, "Part Two" splits of one
 * book, study guides. `pickMissing` is the pure filter that drops those and
 * everything already on the reader's shelf; the result is labelled as an Open
 * Library lookup, never as fact.
 */

export type OlWork = { title?: string; first_publish_year?: number };
export type MissingBook = { title: string; year: number | null };

/** Lower-case, drop a leading article, punctuation and extra spaces. */
export function normTitle(t: string): string {
  return t
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^(the|a|an) /, "");
}

const NOISE =
  /\b(collection|box(ed)? ?set|omnibus|bundle|books? \d|volumes? \d|\d+ books|sampler|summary|study guide|companion|graphic novel|calendar|coloring|colouring|trilogy|series|special edition|illustrated edition)\b/i;

/** Open Library works → the ones the reader has neither read nor listed, newest first. */
export function pickMissing(docs: OlWork[], series: string, known: string[]): MissingBook[] {
  const knownN = known.map(normTitle).filter(Boolean);
  const seriesN = normTitle(series);
  const seen = new Set<string>();
  const out: MissingBook[] = [];
  for (const d of docs) {
    const title = (d.title ?? "").trim();
    const n = normTitle(title);
    if (!n || n === seriesN || seen.has(n)) continue;
    if (NOISE.test(title)) continue;
    // Already on the shelf — or a split edition of a book that is ("Words of
    // Radiance, Part Two"), or a subtitled form of one.
    if (knownN.some((k) => n === k || n.startsWith(k + " ") || k.startsWith(n + " "))) continue;
    seen.add(n);
    out.push({ title, year: typeof d.first_publish_year === "number" ? d.first_publish_year : null });
  }
  return out.sort((a, b) => (b.year ?? -1) - (a.year ?? -1));
}

const TIMEOUT_MS = 8000;
const CACHE_PREFIX = "series-watch:v1:";

/** The series' works on Open Library, or null when it couldn't be reached. */
export async function fetchSeriesWorks(series: string, author: string): Promise<OlWork[] | null> {
  const key = CACHE_PREFIX + series + "|" + author;
  try {
    const hit = sessionStorage.getItem(key);
    if (hit) return JSON.parse(hit) as OlWork[];
  } catch {
    /* storage unavailable — just fetch */
  }
  const q = new URLSearchParams({ q: series, author, fields: "title,first_publish_year", limit: "40" });
  try {
    const res = await fetch(`https://openlibrary.org/search.json?${q}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return null;
    const docs: OlWork[] = (await res.json()).docs ?? [];
    try {
      sessionStorage.setItem(key, JSON.stringify(docs));
    } catch {
      /* full — fine */
    }
    return docs;
  } catch {
    return null;
  }
}

/** Run `fn` over `items`, at most `limit` at a time (Open Library is a shared service). */
export async function mapLimited<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
