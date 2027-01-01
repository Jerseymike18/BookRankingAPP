import { fetchBooks, fetchTimeline } from "@/lib/api";
import type { Book } from "@/lib/types";
import { getServerAccessToken } from "@/lib/supabase/server";
import { loadFictionTiers } from "@/lib/tiers-load";
import ChartReveal from "@/components/ChartReveal";
import YearInReviewClient from "./YearInReviewClient";
import { openingShelfOrAll } from "@/lib/shelf.server";

export const dynamic = "force-dynamic";

// Year in Review — one scrolling page per reading year, built from data the app
// already serves: both libraries, the fiction tiers per year, and the fiction
// timeline's months. The delta log (prediction section) loads client-side.
export default async function YearInReviewPage() {
  const token = await getServerAccessToken();
  const [fiction, nonfiction, tiers, timeline] = await Promise.all([
    fetchBooks("fiction", token),
    fetchBooks("nonfiction", token).catch(() => ({ books: [] as Book[] })),
    loadFictionTiers(token),
    fetchTimeline("fiction", token),
  ]);
  return (
    <ChartReveal>
      <YearInReviewClient
        library={[
          ...fiction.books.map((book) => ({ kind: "fiction" as const, book })),
          ...nonfiction.books.map((book) => ({ kind: "nonfiction" as const, book })),
        ]}
        tiersByYear={tiers.byYear}
        timeline={timeline}
        initialType={await openingShelfOrAll()}
      />
    </ChartReveal>
  );
}
