import { fetchBooks, fetchStats, fetchTiers } from "@/lib/api";
import { loadFictionTiers } from "@/lib/tiers-load";
import { getServerAccessToken } from "@/lib/supabase/server";
import { parseRankingsFilter, rankingsHref } from "@/lib/rankings-link";
import RankingsBrowser from "./RankingsBrowser";

export const dynamic = "force-dynamic";

// Rankings: every rated book, best first, with its own Fiction / Nonfiction /
// All switch, genre and search filters and the top-three podium. Stats links
// here with ?type=, ?year= and ?genre= (lib/rankings-link) from its year chart,
// monthly strip and all-time leaders; a year or genre shows as a clearable chip.
export default async function RankingsPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; year?: string; genre?: string }>;
}) {
  const token = await getServerAccessToken();
  const filter = parseRankingsFilter(await searchParams);
  // Tiers ride along so the rankings band each book exactly as the Tier List
  // does; the combined leaderboard (All) comes with /api/stats.
  const [fiction, nonfiction, stats, fictionTiers, nonfictionTiers] = await Promise.all([
    fetchBooks("fiction", token),
    fetchBooks("nonfiction", token),
    fetchStats(token),
    loadFictionTiers(token),
    fetchTiers(undefined, "nonfiction", token),
  ]);
  return (
    <RankingsBrowser
      // A new filter from the URL (the nav tab, a Stats link) starts afresh.
      key={rankingsHref(filter)}
      filter={filter}
      fiction={fiction}
      nonfiction={nonfiction}
      combined={stats.combined_ranking}
      tiers={{ fiction: fictionTiers, nonfiction: { allData: nonfictionTiers } }}
    />
  );
}
