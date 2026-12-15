/** Signed-out share links (public profiles only). Part of lib/api — import
 *  from "@/lib/api". Called server-side with NO token: the routes need none. */
import type { BookKind } from "../types";
import { API, apiFetch } from "./http";

export interface ShareRow {
  kind: BookKind;
  title: string;
  author: string;
  genre: string;
  series: string;
  series_number: number | null;
  words: number | null;
  pages?: number | null;
  year_read: number | null;
  years: number[];
  score: number | null;
  rank: number | null;
  tier: string | null;
  reading_days: number | null;
}
export interface ShareProfile { handle: string; display_name: string | null }

export const SHARE_NOT_FOUND = "share-not-found";

async function shareGet<T>(path: string): Promise<T> {
  const res = await apiFetch(`${API}/api/share/${path}`, { cache: "no-store" });
  if (res.status === 404) throw new Error(SHARE_NOT_FOUND);
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}
const h = (handle: string) => encodeURIComponent(handle);

export const fetchShareBook = (handle: string, kind: BookKind, title: string) =>
  shareGet<{ profile: ShareProfile; book: ShareRow; total: number }>(
    `${h(handle)}/book?${new URLSearchParams({ kind, title })}`);
export const fetchShareYear = (handle: string, year: number) =>
  shareGet<{ profile: ShareProfile; year: number; books: ShareRow[] }>(`${h(handle)}/year/${year}`);
export const fetchShareTop = (handle: string, kind: BookKind) =>
  shareGet<{ profile: ShareProfile; kind: BookKind; books: ShareRow[]; total: number }>(
    `${h(handle)}/top?${new URLSearchParams({ kind })}`);
export const fetchShareTiers = (handle: string, kind: BookKind) =>
  shareGet<{ profile: ShareProfile; kind: BookKind; tier_order: string[]; books: ShareRow[] }>(
    `${h(handle)}/tiers?${new URLSearchParams({ kind })}`);

/** The app-relative path of a share page (the Share button builds the URL). */
export const sharePath = {
  book: (handle: string, kind: BookKind, title: string) =>
    `/share/${h(handle)}/book?${new URLSearchParams({ kind, title })}`,
  year: (handle: string, year: number) => `/share/${h(handle)}/year/${year}`,
  top: (handle: string, kind: BookKind) => `/share/${h(handle)}/top?${new URLSearchParams({ kind })}`,
  tiers: (handle: string, kind: BookKind) => `/share/${h(handle)}/tiers?${new URLSearchParams({ kind })}`,
};
