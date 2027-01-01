import { finishes } from "@/lib/reading-calendar";
import { fetchBooks, fetchTimeline } from "@/lib/api";
import ChartReveal from "@/components/ChartReveal";
import type { Book } from "@/lib/types";
import { historyBooksByYear } from "@/lib/reading-history";
import { getServerAccessToken } from "@/lib/supabase/server";
import { parseTypeScope } from "@/lib/scope";
import { openingShelfOrAll } from "@/lib/shelf.server";
import TimelineView from "@/components/views/TimelineView";

export const dynamic = "force-dynamic";

// Reading History: Timeline and Calendar. In-page All books / Fiction / Nonfiction
// switch; All books (the default) combines both tracks, and the per-track
// category breakdowns live on the Fiction and Nonfiction shelves. Old
// `/fiction/timeline` + `/nonfiction/timeline` redirect here with ?type=.
export default async function TimelinePage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string }>;
}) {
  const token = await getServerAccessToken();
  const { type } = await searchParams;
  const [fiction, nonfiction, fBooks, nBooks] = await Promise.all([
    fetchTimeline("fiction", token),
    fetchTimeline("nonfiction", token),
    // Only for the year cards' cover strips: who was read when, best first.
    fetchBooks("fiction", token).catch(() => ({ books: [] as Book[] })),
    fetchBooks("nonfiction", token).catch(() => ({ books: [] as Book[] })),
  ]);
  return (
    <ChartReveal>
      <TimelineView
        reads={[...finishes(fBooks.books,"fiction"), ...finishes(nBooks.books,"nonfiction")]}
        fiction={fiction}
        nonfiction={nonfiction}
        booksByYear={{
          fiction: historyBooksByYear(fBooks.books, "fiction"),
          nonfiction: historyBooksByYear(nBooks.books, "nonfiction"),
          all: historyBooksByYear([...fBooks.books.map((b) => ({ ...b, kind: "fiction" as const })),
                       ...nBooks.books.map((b) => ({ ...b, kind: "nonfiction" as const }))]),
        }}
        initialType={parseTypeScope(type, await openingShelfOrAll())}
      />
    </ChartReveal>
  );
}
