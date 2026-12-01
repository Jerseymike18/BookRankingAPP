import { notFound } from "next/navigation";
import { getServerAccessToken } from "@/lib/supabase/server";
import {
  fetchUserProfile,
  fetchUserBooks,
  fetchUserTiers,
  fetchUserReadQueue,
  fetchUserNonfictionReadQueue,
  fetchUserStats,
  fetchMyProfile,
  fetchBooks,
  fetchReadQueue,
  PROFILE_NOT_FOUND,
} from "@/lib/api";
import type { TiersResponse } from "@/lib/types";
import ProfileClient from "./ProfileClient";

export const dynamic = "force-dynamic";

// A public profile: another user's rankings, tier list, to-read queue and stats,
// rendered read-only (edit/mutation UI is forced off via ReadOnlyProvider). Data
// is the target's own, computed on the target's own weights — the same shapes the
// owner's own pages use, so the exact same view components render it. A private or
// missing handle 404s (the resolver never confirms a private handle exists).
export default async function ProfilePage({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const token = await getServerAccessToken();
  // The fetches (and their 404 handling) live in loadProfile so the JSX below is
  // built OUTSIDE that try. A try around the element did not catch what it looked
  // like it caught — React renders the component long after this frame returns —
  // while it did stand ready to swallow anything thrown constructing it.
  const [data, me] = await Promise.all([loadProfile(handle, token), loadViewer(token)]);
  // Your own profile has nothing to match against.
  const viewer = me && me.handle !== data.header.handle ? me : null;
  return (
    <ProfileClient
      header={data.header}
      fictionBooks={data.fictionBooks}
      nonfictionBooks={data.nonfictionBooks}
      combined={data.stats.combined_ranking}
      stats={data.stats}
      fictionTiers={{ allData: data.fictionTiersAll, byYear: data.byYear }}
      nonfictionTiers={{ allData: data.nonfictionTiersAll }}
      fictionQueue={data.fictionQueue}
      nonfictionQueue={data.nonfictionQueue}
      viewer={viewer && { books: viewer.books, toRead: viewer.toRead }}
    />
  );
}

/** The VIEWER's own fiction library and To-Read predictions, for the Match tab —
 *  read through their own tenant-scoped routes with their own token, exactly as
 *  their own pages read them. Optional: any failure (signed out, no library)
 *  just leaves the tab off. */
async function loadViewer(token: Awaited<ReturnType<typeof getServerAccessToken>>) {
  if (!token) return null;
  try {
    const [profile, books, queue] = await Promise.all([
      fetchMyProfile(token).catch(() => null),
      fetchBooks("fiction", token),
      fetchReadQueue(token, false),
    ]);
    if (books.books.length === 0) return null;
    return {
      handle: profile?.handle ?? null,
      books: books.books.map((b) => ({ title: b.title, author: b.author, wa: b.wa })),
      toRead: queue.recommendations.map((r) => ({ title: r.title, author: r.author, wa: r.wa })),
    };
  } catch {
    return null;
  }
}

/** Everything the page renders, or a 404 for a handle that is missing OR private
 *  (the resolver never confirms a private handle exists — that is the whole point
 *  of the one deliberate cross-tenant read in this app). */
async function loadProfile(handle: string, token: Awaited<ReturnType<typeof getServerAccessToken>>) {
  try {
    const [
      header,
      fictionBooks,
      nonfictionBooks,
      stats,
      fictionTiersAll,
      nonfictionTiersAll,
      fictionQueue,
      nonfictionQueue,
    ] = await Promise.all([
      fetchUserProfile(handle, token),
      fetchUserBooks(handle, "fiction", token),
      fetchUserBooks(handle, "nonfiction", token),
      fetchUserStats(handle, token),
      fetchUserTiers(handle, "fiction", undefined, token),
      fetchUserTiers(handle, "nonfiction", undefined, token),
      fetchUserReadQueue(handle, token),
      fetchUserNonfictionReadQueue(handle, token),
    ]);

    // Fiction tier bands are computed within each year's cohort, so fetch one
    // snapshot per year the reader actually has (mirrors the owner's tier page).
    const years = [
      ...new Set(
        fictionTiersAll.books.map((b) => b.year_read).filter((y): y is number => y != null),
      ),
    ].sort((a, b) => b - a);
    const perYear = await Promise.all(
      years.map((y) => fetchUserTiers(handle, "fiction", y, token)),
    );
    const byYear: Record<number, TiersResponse> = {};
    years.forEach((y, i) => {
      byYear[y] = perYear[i];
    });

    return {
      header,
      fictionBooks,
      nonfictionBooks,
      stats,
      fictionTiersAll,
      nonfictionTiersAll,
      fictionQueue,
      nonfictionQueue,
      byYear,
    };
  } catch (e) {
    if (e instanceof Error && e.message === PROFILE_NOT_FOUND) notFound();
    throw e;
  }
}
