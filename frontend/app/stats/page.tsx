import { fetchBooks, fetchStats } from "@/lib/api";
import { getServerAccessToken } from "@/lib/supabase/server";
import { parseTypeScope } from "@/lib/scope";
import StatsBrowser from "./StatsBrowser";
import ChartReveal from "@/components/ChartReveal";

export const dynamic = "force-dynamic";

// Stats: the latest year at a glance, the month-by-month strip, the
// books-per-year chart and the all-time leaders. Each links to /rankings,
// filtered to what it shows (lib/rankings-link). The Reading panel is the home
// screen (app/page.tsx). The headline tiles and tier summary live on
// /profile (StatsClient section="summary"); this page renders only the chart
// (section="years"). ?type= seeds the chart's starting track.
export default async function StatsPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string }>;
}) {
  const token = await getServerAccessToken();
  const { type } = await searchParams;
  const [fiction, nonfiction, stats] = await Promise.all([
    fetchBooks("fiction", token),
    fetchBooks("nonfiction", token),
    fetchStats(token),
  ]);
  const today = new Date();
  const period = { year: today.getUTCFullYear(), month: today.getUTCMonth() + 1 };
  return (
    <div>
      <div className="mb-6">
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
      </div>
      {/* The year at a glance leads; tapping a bar, year or track of the year
          chart sets its summary and its Rankings link (StatsBrowser). */}
      <ChartReveal>
        <StatsBrowser
          period={period}
          stats={stats}
          fiction={fiction}
          nonfiction={nonfiction}
          combined={stats.combined_ranking}
          initialType={parseTypeScope(type, "all", true)}
        />
      </ChartReveal>
    </div>
  );
}
