import { fetchBooks, fetchStats, fetchTiers } from "@/lib/api";
import { loadFictionTiers } from "@/lib/tiers-load";
import { getServerAccessToken } from "@/lib/supabase/server";
import { parseTypeScope } from "@/lib/scope";
import StatsBrowser from "./StatsBrowser";
import ChartReveal from "@/components/ChartReveal";

export const dynamic = "force-dynamic";

// The merged Stats + Rankings page: the month-by-month strip and the
// books-per-year chart, which filters the Fiction / Nonfiction / All rankings
// beneath it. The Reading panel and the year at a glance that used to lead it
// are the home screen now (app/page.tsx). The headline tiles and tier summary live on
// /profile (StatsClient section="summary"); this page renders only the chart
// (section="years"), so the leaderboard isn't rendered twice. The former
// /rankings route redirects here (see next.config.ts), seeding the ranking
// table's type toggle via ?type=; #rankings jumps straight to the tables.
export default async function StatsPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string }>;
}) {
  const token = await getServerAccessToken();
  const { type } = await searchParams;
  // Tiers ride along so the rankings band each book exactly as the Tier List does.
  const [fiction, nonfiction, stats, fictionTiers, nonfictionTiers] = await Promise.all([
    fetchBooks("fiction", token),
    fetchBooks("nonfiction", token),
    fetchStats(token),
    loadFictionTiers(token),
    fetchTiers(undefined, "nonfiction", token),
  ]);
  const today = new Date();
  const period = { year: today.getUTCFullYear(), month: today.getUTCMonth() + 1 };
  return (
    <div>
      <div className="mb-6 flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-widest uppercase" style={{ color: "var(--color-muted)" }}>
            {today.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}
          </p>
          <h1 className="font-display text-3xl font-bold leading-tight mt-1">Stats</h1>
          {stats.totals.total_books > 0 && (
            <p className="mt-1 text-sm text-(--color-muted)">
              {stats.totals.total_books.toLocaleString("en-US")} {stats.totals.total_books === 1 ? "book" : "books"} in your ledger
            </p>
          )}
        </div>
        {stats.totals.total_books > 0 && (
          <a href="#rankings" className="ml-auto shrink-0 text-sm font-semibold text-(--color-sage)">Rankings ↓</a>
        )}
      </div>
      {/* The year chart leads; tapping a bar, year or track filters the
          Rankings below it (StatsBrowser). */}
      <ChartReveal>
        <StatsBrowser
          period={period}
          stats={stats}
          fiction={fiction}
          nonfiction={nonfiction}
          combined={stats.combined_ranking}
          tiers={{ fiction: fictionTiers, nonfiction: { allData: nonfictionTiers } }}
          initialType={parseTypeScope(type, "all", true)}
        />
      </ChartReveal>
    </div>
  );
}
