import { fetchBooks, fetchTimeline } from "@/lib/api";
import ChartReveal from "@/components/ChartReveal";
import type { Book } from "@/lib/types";
import type { YearBook } from "@/components/views/TimelineView";
import { getServerAccessToken } from "@/lib/supabase/server";
import { parseTypeScope } from "@/lib/scope";
import { openingShelf } from "@/lib/shelf.server";
import TimelineView from "@/components/views/TimelineView";

export const dynamic = "force-dynamic";

// The canonical Timeline route. In-page Fiction / Nonfiction toggle (no "All" —
// per-track category schema + WA scale). Old `/fiction/timeline` +
// `/nonfiction/timeline` redirect here with ?type=.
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
        fiction={fiction}
        nonfiction={nonfiction}
        booksByYear={{ fiction: byYear(fBooks.books), nonfiction: byYear(nBooks.books) }}
        initialType={parseTypeScope(type, await openingShelf(fBooks.books.length, nBooks.books.length), false)}
      />
    </ChartReveal>
  );
}

/** year read → that year's books, best (highest WA) first. Sorting only. */
function byYear(books: Book[]): Record<number, YearBook[]> {
  const out: Record<number, YearBook[]> = {};
  for (const b of books) {
    if (b.year_read == null) continue;
    (out[b.year_read] ??= []).push({ title: b.title, author: b.author, wa: b.wa });
  }
  for (const list of Object.values(out)) list.sort((a, b) => b.wa - a.wa);
  return out;
}
