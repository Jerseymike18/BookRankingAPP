import "server-only";

import { cookies } from "next/headers";
import { moreReadKind, type TypeScope } from "@/lib/scope";
import { parseSetting, SHELF_COOKIE } from "@/lib/appearance";
import type { BookKind } from "@/lib/types";

/**
 * The shelf a two-way page opens on when its URL names none: the reader's
 * Default shelf (Appearance sheet, the `trl-shelf` cookie) if they chose one,
 * else whichever shelf they've read more of (moreReadKind). Server-only: every
 * caller is a force-dynamic page, so reading cookies() costs no static render.
 */
export async function openingShelf(
  fiction: number | null | undefined,
  nonfiction: number | null | undefined,
): Promise<BookKind> {
  const pref = parseSetting("shelf", (await cookies()).get(SHELF_COOKIE)?.value);
  return pref === "auto" ? moreReadKind(fiction, nonfiction) : pref;
}

/** For a page with an "All books" shelf (Timeline): the reader's Default shelf
 *  if they chose one, else All books. */
export async function openingShelfOrAll(): Promise<TypeScope> {
  const pref = parseSetting("shelf", (await cookies()).get(SHELF_COOKIE)?.value);
  return pref === "auto" ? "all" : pref;
}
