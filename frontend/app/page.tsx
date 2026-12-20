import ReadingNook from "@/components/ReadingNook";
import Link from "next/link";
import { Suspense } from "react";
import { OptionalCard } from "@/components/PageCards";
import EmptyState from "@/components/EmptyState";
import LedgerGlimpses from "@/components/home/LedgerGlimpses";
import { Skeleton, SkeletonStatCards } from "@/components/Skeleton";
import ReadingStatusPanel from "@/components/views/ReadingView";
import WrappedBanner from "@/components/WrappedBanner";
import { fetchBooks, fetchReadingStatus, fetchStats } from "@/lib/api";
import { READONLY } from "@/lib/readonly";
import { readYears } from "@/lib/reads";
import { getServerAccessToken } from "@/lib/supabase/server";
import { bestOfYear } from "@/lib/year-glance";
import type { Book } from "@/lib/types";

export const dynamic = "force-dynamic";

// The home screen: the Wrapped banner (in season), the Reading panel — a
// forest featured card for the current read or Up Next, with a side column of
// last read, next and the year's best — and "Across your ledger", one real
// figure from each part of the site (components/home/LedgerGlimpses), streamed
// in after the panel so the top of the page never waits on it.
export default async function Home() {
  const token = await getServerAccessToken();
  // The reading status is optional, so a failure there never takes the page down.
  const status = (kind: "fiction" | "nonfiction") => fetchReadingStatus(kind, token).catch(() => null);
  const [fiction, nonfiction, stats, fStatus, nStatus] = await Promise.all([
    fetchBooks("fiction", token),
    fetchBooks("nonfiction", token),
    fetchStats(token),
    status("fiction"),
    status("nonfiction"),
  ]);
  // The latest year read's best book on each track, for the gold side card
  // beside the featured one (it shows while nothing is on the go).
  const latest = stats.per_year.reduce((m, r) => Math.max(m, r.year), 0);
  const today = new Date();
  const bestLabel = latest === today.getUTCFullYear() ? "Best this year" : `Best of ${latest}`;
  const yearBest = (books: Book[]) => {
    const book = latest ? bestOfYear(books, latest) : null;
    return book && { label: bestLabel, book, total: books.length };
  };
  const total = stats.totals.total_books;
  return (
    <div>
      <header className="library-welcome">
        <div>
          <p className="detail-kicker">
            {today.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}
          </p>
          <h1 className="font-display font-bold leading-tight">Your library</h1>
          <p className="text-sm text-(--color-muted)">
            {total ? <>{total.toLocaleString("en-US")} {total === 1 ? "book" : "books"} on your shelves</> : "A place for the books you love."}
          </p>
        </div>
        <ReadingNook />
      </header>
      {total === 0 && (
        <EmptyState
          title="Which book comes to mind first?"
          body={READONLY ? "No books have been rated yet." : "Start with a favorite, a recent read, or even a book that surprised you. You can also bring your reading history over from Goodreads."}
          action={READONLY ? undefined : { label: "Add a book", href: "/add-book" }}
          secondary={READONLY ? undefined : { label: "Import from Goodreads", href: "/import" }}
        />
      )}
      {!READONLY && total < 3 && (
        <OptionalCard id="start">
          <section aria-label="Getting started" className="rounded-2xl p-5 mb-6 bg-(--color-surface) shadow-(--shadow-card)">
            <h2 className="section-title">{total ? "Explore your first ratings" : "Get to know your ledger"}</h2>
            <ul className="mt-3 space-y-3 text-sm">
              <li><Link className="underline" href="/welcome">Take the tour</Link> and choose which qualities matter most to you.</li>
              {total > 0 && <li><Link className="underline" href="/rankings">See your rankings</Link> or <Link className="underline" href="/add-book">rate another book</Link> to compare them.</li>}
              <li><Link className="underline" href="/read-queue">Browse To-Read</Link> to plan what comes next.</li>
              <li><Link className="underline" href="/timeline">Open Timeline</Link> to see finishes by month. Include a finish month when rating a book.</li>
            </ul>
          </section>
        </OptionalCard>
      )}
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
      {total > 0 && (
        <Suspense fallback={<GlimpsesLoading />}>
          <LedgerGlimpses token={token} stats={stats} fiction={fiction.books} statuses={[fStatus, nStatus]} />
        </Suspense>
      )}
    </div>
  );
}

/** The shape of "Across your ledger" while it streams in. */
function GlimpsesLoading() {
  const card = { background: "var(--color-surface)", boxShadow: "var(--shadow-card)" } as const;
  return (
    <div aria-hidden className="mb-8">
      <Skeleton h="1rem" w="9rem" className="mb-3" />
      <div className="rounded-2xl p-4 mb-3 flex flex-col gap-3" style={card}>
        <Skeleton h="0.6rem" w="6rem" />
        <Skeleton h="2.25rem" />
        <Skeleton h="2.25rem" />
        <Skeleton h="2.25rem" />
      </div>
      <SkeletonStatCards />
    </div>
  );
}
