import { OptionalCard } from "@/components/PageCards";
import { fetchBooks, fetchReadingStatus, fetchStats, fetchTiers } from "@/lib/api";
import { loadFictionTiers } from "@/lib/tiers-load";
import { getServerAccessToken } from "@/lib/supabase/server";
import { parseTypeScope } from "@/lib/scope";
import StatsBrowser from "./StatsBrowser";
import ChartReveal from "@/components/ChartReveal";
import { SearchButton } from "@/components/SearchOverlay";
import ReadingStatusPanel from "@/components/views/ReadingView";
import WrappedBanner from "@/components/WrappedBanner";
import { readYears } from "@/lib/reads";
import { bestOfYear } from "@/lib/year-glance";
import type { Book } from "@/lib/types";

export const dynamic = "force-dynamic";

// The merged Stats + Rankings page: the Reading panel on top (a forest featured
// card for the current read or Up Next, with a side column), the year at a
// glance, then the books-per-year chart, which filters the Fiction /
// Nonfiction / All rankings beneath it. The headline tiles and tier summary live on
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
  // The reading status feeds the Reading panel on top (the former /reading
  // page); it is optional, so a failure there never takes the page down.
  const status = (kind: "fiction" | "nonfiction") => fetchReadingStatus(kind, token).catch(() => null);
  const [fiction, nonfiction, stats, fictionTiers, nonfictionTiers, fStatus, nStatus] = await Promise.all([
    fetchBooks("fiction", token),
    fetchBooks("nonfiction", token),
    fetchStats(token),
    loadFictionTiers(token),
    fetchTiers(undefined, "nonfiction", token),
    status("fiction"),
    status("nonfiction"),
  ]);
  // The latest year read's best book on each track, for the gold side card
  // beside the featured one (it shows while nothing is on the go).
  const latest = stats.per_year.reduce((m, r) => Math.max(m, r.year), 0);
  const today = new Date();
  const period = { year: today.getUTCFullYear(), month: today.getUTCMonth() + 1 };
  const bestLabel = latest === period.year ? "Best this year" : `Best of ${latest}`;
  const yearBest = (books: Book[]) => {
    const book = latest ? bestOfYear(books, latest) : null;
    return book && { label: bestLabel, book, total: books.length };
  };
  return (
    <div>
      <div className="mb-6 flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold tracking-widest uppercase" style={{ color: "var(--color-muted)" }}>
            <span className="md:hidden">The Reading Ledger · </span>{today.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}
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
        {/* Phones have no top-bar search; desktop does (⌘K too). */}
        <SearchButton className="md:hidden" />
      </div>
      <OptionalCard id="wrap">
        <WrappedBanner
          years={[...new Set([...fiction.books, ...nonfiction.books].flatMap((b) => readYears(b)))]}
        />
      </OptionalCard>
      <ReadingStatusPanel
        fiction={fStatus}
        nonfiction={nStatus}
        best={{ fiction: yearBest(fiction.books), nonfiction: yearBest(nonfiction.books) }}
      />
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
