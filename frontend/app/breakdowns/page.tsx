import { fetchBooks, fetchTiers } from "@/lib/api";
import { getServerAccessToken } from "@/lib/supabase/server";
import { loadFictionTiers } from "@/lib/tiers-load";
import { parseTypeScope } from "@/lib/scope";
import { openingShelf } from "@/lib/shelf.server";
import BreakdownsClient from "./BreakdownsClient";

export const dynamic = "force-dynamic";

// Leaderboards (Explore, existing /breakdowns URL): genre leaderboards, category champions and rank when
// read vs. today. In-page Fiction / Nonfiction toggle, seeded by ?type= or the
// reader's Default shelf. Tiers ride along only to colour each book's badge.
export default async function BreakdownsPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string }>;
}) {
  const token = await getServerAccessToken();
  const { type } = await searchParams;
  const [fiction, nonfiction, fictionTiers, nonfictionTiers] = await Promise.all([
    fetchBooks("fiction", token),
    fetchBooks("nonfiction", token),
    loadFictionTiers(token),
    fetchTiers(undefined, "nonfiction", token),
  ]);
  const initialKind = parseTypeScope(type, await openingShelf(fiction.books.length, nonfiction.books.length), false);
  return (
    <BreakdownsClient
      fiction={fiction}
      nonfiction={nonfiction}
      tiers={{ fiction: fictionTiers, nonfiction: { allData: nonfictionTiers } }}
      initialKind={initialKind === "nonfiction" ? "nonfiction" : "fiction"}
    />
  );
}
