import { parseTypeScope, type TypeScope } from "@/lib/scope";

/** A Rankings filter: the track, and optionally a year read and a fiction
 *  genre (a genre only ever comes with the fiction track). Stats' year chart,
 *  monthly strip and all-time leaders open /rankings with one. */
export type RankingsFilter = { kind: TypeScope; year: number | null; genre?: string | null };

/** The /rankings URL for a filter; the bare path when nothing is filtered. */
export function rankingsHref({ kind, year, genre }: RankingsFilter): string {
  const q = new URLSearchParams();
  if (kind !== "all") q.set("type", kind);
  if (year != null) q.set("year", String(year));
  if (genre && kind === "fiction") q.set("genre", genre);
  const s = q.toString();
  return s ? `/rankings?${s}` : "/rankings";
}

type Param = string | string[] | undefined;
const one = (v: Param) => (Array.isArray(v) ? v[0] : v);

/** Read /rankings' query back into a filter. Anything malformed is dropped:
 *  a year must be four digits in 1900–2100, a genre needs the fiction track. */
export function parseRankingsFilter(p: { type?: Param; year?: Param; genre?: Param }): RankingsFilter {
  const kind = parseTypeScope(p.type, "all", true);
  const y = one(p.year) ?? "";
  const year = /^\d{4}$/.test(y) && +y >= 1900 && +y <= 2100 ? +y : null;
  const g = one(p.genre)?.trim();
  return { kind, year, genre: kind === "fiction" && g ? g.slice(0, 80) : null };
}

/** True when the filter narrows the list beyond a track (a year or a genre). */
export function isNarrowed(f: RankingsFilter): boolean {
  return f.year != null || !!f.genre;
}

/** "Fantasy · 2025", "Nonfiction", "All books · 2024". */
export function filterLabel(f: RankingsFilter): string {
  const what = f.genre ? f.genre : f.kind === "fiction" ? "Fiction" : f.kind === "nonfiction" ? "Nonfiction" : "All books";
  return [what, f.year != null ? String(f.year) : null].filter(Boolean).join(" · ");
}
