import { fetchBooks, fetchReadingStatus, fetchStats, fetchTiers } from "@/lib/api";
import { loadFictionTiers } from "@/lib/tiers-load";
import { getServerAccessToken } from "@/lib/supabase/server";
import { parseTypeScope } from "@/lib/scope";
import StatsBrowser from "./StatsBrowser";
import ChartReveal from "@/components/ChartReveal";
import { SearchButton } from "@/components/SearchOverlay";
import ReadingStatusPanel from "@/components/views/ReadingView";
import ReadingGoalCard from "@/components/ReadingGoal";
import type { YearTotals } from "@/lib/reading-goal";

export const dynamic = "force-dynamic";

// The merged Stats + Rankings page: the books-per-year chart on top, which
// filters the Fiction / Nonfiction / All rankings beneath it. The headline tiles and tier summary live on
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
  return (
    <div>
      <div className="mb-6 flex items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-bold leading-tight" style={{ color: "var(--color-ink)" }}>
          Stats
        </h1>
        {/* Phones have no top-bar search; desktop does (⌘K too). */}
        <SearchButton className="md:hidden" />
      </div>
      <ReadingStatusPanel fiction={fStatus} nonfiction={nStatus} />
      <ReadingGoalCard
        totalsByYear={totalsByYear(
          [...fiction.books, ...nonfiction.books],
          // The book in your hands is in the books list too; it isn't read yet.
          [fStatus?.currently_reading?.title, nStatus?.currently_reading?.title],
        )}
      />
      {/* The year chart leads; tapping a bar, year or track filters the
          Rankings below it (StatsBrowser). */}
      <ChartReveal>
        <StatsBrowser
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

/** Books and words read per calendar year, across both tracks — what the goal
 *  card counts against (a book with no word count adds to books only). The
 *  current read is left out: only finished books count. */
function totalsByYear(
  books: { title: string; year_read: number | null; words: number | null }[],
  reading: (string | undefined)[],
): Record<number, YearTotals> {
  const skip = new Set(reading.filter(Boolean));
  const out: Record<number, YearTotals> = {};
  for (const b of books) {
    if (b.year_read == null || skip.has(b.title)) continue;
    const t = (out[b.year_read] ??= { books: 0, words: 0 });
    t.books += 1;
    t.words += b.words ?? 0;
  }
  return out;
}
