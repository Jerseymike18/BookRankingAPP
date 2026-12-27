"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import EmptyState from "@/components/EmptyState";
import Glyph from "@/components/Glyph";
import RankingsView, { type RankingsTiers } from "@/components/views/RankingsView";
import { useFillPages } from "@/lib/use-fill-pages";
import { useReadOnly } from "@/lib/readonly-context";
import { filterLabel, isNarrowed, rankingsHref, type RankingsFilter } from "@/lib/rankings-link";
import type { BooksResponse, CombinedRankRow } from "@/lib/types";

/**
 * The /rankings page body. With no year or genre in the URL it is the full
 * RankingsView (its own title switch, filters and podium). Opened from Stats
 * with a year or genre, the list is narrowed to it and the filter shows as a
 * chip beside the title; clearing it gives the full view on the same track.
 */
export default function RankingsBrowser({
  filter: linked,
  fiction,
  nonfiction,
  combined,
  tiers,
}: {
  filter: RankingsFilter;
  fiction: BooksResponse;
  nonfiction: BooksResponse;
  combined: CombinedRankRow[];
  tiers: RankingsTiers;
}) {
  useFillPages();
  const readOnly = useReadOnly();
  const router = useRouter();
  // A new filter from the address (the nav tab, a Stats link) starts afresh. Clearing
  // shows at once, so when its own address arrives a moment later nothing restarts.
  const [filter, setFilter] = useState(linked);
  const [address, setAddress] = useState(rankingsHref(linked));
  if (rankingsHref(linked) !== address) {
    setAddress(rankingsHref(linked));
    if (rankingsHref(linked) !== rankingsHref(filter)) setFilter(linked);
  }

  if (fiction.books.length === 0 && nonfiction.books.length === 0) {
    return (
      <div>
        <h1 className="font-display text-3xl font-bold leading-tight mb-6">Rankings</h1>
        <EmptyState
          title="Your library is empty"
          body={readOnly ? "No books have been rated yet." : "Rate a book you've read and it lands here — ranked, tiered and counted. Bring in your Goodreads or StoryGraph history to start with everything at once."}
          action={readOnly ? undefined : { label: "Add a book", href: "/add-book" }}
          secondary={readOnly ? undefined : { label: "Import your library", href: "/import" }}
        />
      </div>
    );
  }

  const views = { fiction, nonfiction, combined, tiers };
  const key = rankingsHref(filter);
  if (!isNarrowed(filter)) return <RankingsView key={key} {...views} initialType={filter.kind} />;

  const label = filterLabel(filter);
  const clear = () => {
    // Keep the track; drop the year and genre from the address too. Through the router:
    // after history.replaceState, closing Predict over this page reloads it.
    const all = { kind: filter.kind, year: null };
    setFilter(all);
    router.replace(rankingsHref(all), { scroll: false });
  };
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-bold leading-tight" style={{ color: "var(--color-ink)" }}>Rankings</h1>
        <button
          type="button"
          onClick={clear}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-sm font-semibold"
          style={{ background: "var(--color-sage-light)", color: "var(--color-sage)" }}
          aria-label={`Showing ${label} — clear`}
        >
          {label}
          <Glyph name="close" size={12} strokeWidth={2.5} />
        </button>
      </div>
      <RankingsView key={key} {...views} embedded selection={filter} />
    </div>
  );
}
