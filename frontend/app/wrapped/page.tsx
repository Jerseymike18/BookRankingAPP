import { fetchBooks, fetchTimeline } from "@/lib/api";
import type { Book } from "@/lib/types";
import { getServerAccessToken } from "@/lib/supabase/server";
import { loadFictionTiers } from "@/lib/tiers-load";
import WrappedClient from "./WrappedClient";

export const dynamic = "force-dynamic";

// Reading Wrapped — a year of reading as a run of cards. A finished year is
// always open; the current year opens on December 31 (the reader's clock, so
// the lock is decided client-side). Built from data the app already serves:
// both libraries, the fiction tiers per year and the fiction timeline's yearly
// rows. The delta log (predictions card) and DNFs load client-side.
export default async function WrappedPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const { year } = await searchParams;
  const token = await getServerAccessToken();
  const [fiction, nonfiction, tiers, timeline] = await Promise.all([
    fetchBooks("fiction", token),
    fetchBooks("nonfiction", token).catch(() => ({ books: [] as Book[] })),
    loadFictionTiers(token),
    fetchTimeline("fiction", token),
  ]);
  const tierTitles: Record<number, Record<string, string>> = {};
  for (const [y, data] of Object.entries(tiers.byYear)) {
    tierTitles[Number(y)] = Object.fromEntries(data.books.map((b) => [b.title, b.tier]));
  }
  return (
    <WrappedClient
      library={[
        ...fiction.books.map((book) => ({ kind: "fiction" as const, book })),
        ...nonfiction.books.map((book) => ({ kind: "nonfiction" as const, book })),
      ]}
      tierTitles={tierTitles}
      timelineRows={timeline.rows}
      initialYear={year && /^\d{4}$/.test(year) ? Number(year) : undefined}
    />
  );
}
