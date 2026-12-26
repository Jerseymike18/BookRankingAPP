/* ── The welcome setup's draft, kept across reloads and navigations ───────────
 *
 * Setup saves as it goes: each book the moment it is rated, the preferences on the
 * way past. This module mirrors the rest, so a reader who reloads, or is bounced back
 * to /welcome by the proxy (which sends every not-yet-onboarded reader there), picks
 * up where they stopped.
 *
 * The storage itself is `lib/draft-storage`, shared with the other pages that park
 * unfinished work, so the sign-out wipe covers all of them at once. What lives here is
 * setup's own codec, pure and exported for `tests/welcome-draft.test.ts`: a bug in it
 * is invisible until a reader reloads and finds their setup gone, or a white page
 * because a stale-shaped blob reached a `.map`.
 */

import { DRAFT_KEYS, draftStore } from "./draft-storage";

/** A mix is what makes a few ratings useful: favourites alone say little about how a
 *  reader scores. Two extra books are welcome after these. */
export const BOOK_SLOTS = [
  { key: "loved", ask: "A book you loved" },
  { key: "okay", ask: "A book that was just okay" },
  { key: "letdown", ask: "A book that let you down" },
  { key: "extra1", ask: "Another book" },
  { key: "extra2", ask: "One more book" },
] as const;
export const ASKED_BOOKS = 3;

export type BookDraft = {
  title: string;
  author: string;
  genre: string;
  words: number | null;
  /** component → typed score, as typed. */
  scores: Record<string, string>;
};
/** A book setup has already saved to the library. */
export type RatedBook = { title: string; author: string; wa: number | null };

export type WelcomeDraft = {
  step: number;
  lengthPref: number;
  favAuthors: string[];
  favGenres: string[];
  /** Saved books, one per slot in order. */
  rated: RatedBook[];
  /** The book being rated, or null while choosing one. */
  book: BookDraft | null;
  /** The preferences are on the server. */
  prefsSaved: boolean;
};

export const EMPTY_WELCOME: WelcomeDraft = {
  step: 0, lengthPref: 0, favAuthors: [], favGenres: [], rated: [], book: null, prefsSaved: false,
};

/* ── Preferences ────────────────────────────────────────────────────────── */

const cleanList = (v: string[]) => v.map((s) => s.trim()).filter(Boolean);

/** What the preferences write to the account. Only what was answered, so a reader who
 *  opens setup again and skips a question keeps their earlier answer; once setup has
 *  saved them, all of it, so an answer can also be taken back. */
export function prefsPayload(d: Pick<WelcomeDraft, "lengthPref" | "favAuthors" | "favGenres" | "prefsSaved">) {
  const out: { word_count_pref?: number; fav_authors?: string[]; fav_genres?: string[] } = {};
  const authors = cleanList(d.favAuthors);
  const genres = cleanList(d.favGenres);
  if (d.prefsSaved || d.lengthPref !== 0) out.word_count_pref = d.lengthPref;
  if (d.prefsSaved || authors.length) out.fav_authors = authors;
  if (d.prefsSaved || genres.length) out.fav_genres = genres;
  return out;
}

/* ── Codec ──────────────────────────────────────────────────────────────── */

const MAX_LIST = 20; // generous cap on the lists; keeps a blob bounded

const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

const strList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === "string").slice(0, MAX_LIST) : [];

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

function bookOf(v: unknown): BookDraft | null {
  const o = obj(v);
  if (!o || !str(o.title).trim()) return null;
  return {
    title: str(o.title), author: str(o.author), genre: str(o.genre), words: num(o.words),
    scores: Object.fromEntries(Object.entries(obj(o.scores) ?? {})
      .filter((e): e is [string, string] => typeof e[1] === "string")),
  };
}

function ratedOf(v: unknown): RatedBook[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x) => {
    const o = obj(x);
    return o && str(o.title).trim() ? [{ title: str(o.title), author: str(o.author), wa: num(o.wa) }] : [];
  }).slice(0, BOOK_SLOTS.length);
}

/** Parse a stored draft, or null if it is unusable. Every field is shape-checked rather
 *  than trusted: setup renders straight off these. `stepCount` bounds the restored
 *  screen, so a draft can't land on one that no longer exists. */
export function fromWelcomeDraft(raw: string, stepCount: number): WelcomeDraft | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const s = obj(parsed);
  if (!s) return null;
  return {
    step: Math.min(Math.max(0, Math.floor(num(s.step) ?? 0)), Math.max(0, stepCount - 1)),
    lengthPref: num(s.lengthPref) ?? 0,
    favAuthors: strList(s.favAuthors),
    favGenres: strList(s.favGenres),
    rated: ratedOf(s.rated),
    book: bookOf(s.book),
    prefsSaved: s.prefsSaved === true,
  };
}

/** Nothing in this draft is worth restoring, or announcing as resumed work. */
export function isEmptyDraft(d: WelcomeDraft): boolean {
  return d.step === 0 && d.lengthPref === 0 && !cleanList(d.favAuthors).length && !cleanList(d.favGenres).length
    && !d.rated.length && !d.book && !d.prefsSaved;
}

/* ── Storage ────────────────────────────────────────────────────────────── */

const store = draftStore(DRAFT_KEYS.welcome);

/** Called when setup completes: everything is on the server by then, and a leftover
 *  draft would offer to resume a finished setup. */
export const clearWelcomeDraft = () => store.clear();

/** `stepCount` comes from the page's own STEPS, so the clamp can't drift from it. */
export function readWelcomeDraft(stepCount: number): WelcomeDraft | null {
  const raw = store.read();
  return raw ? fromWelcomeDraft(raw, stepCount) : null;
}

export const writeWelcomeDraft = (d: WelcomeDraft): void => store.write(d);
