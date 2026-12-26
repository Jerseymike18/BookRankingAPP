"use client";

import { useState } from "react";
import type {
  BooksResponse,
  TiersResponse,
  CombinedStatsResponse,
  CombinedRankRow,
  ReadQueueResponse,
  NonfictionReadQueueResponse,
  PublicProfile,
} from "@/lib/types";
import { ReadOnlyProvider } from "@/lib/readonly-context";
import RankingsView from "@/components/views/RankingsView";
import TierListView from "@/components/views/TierListView";
import StatsClient from "@/app/stats/StatsClient";
import ReadQueueTypeSwitch from "@/app/read-queue/ReadQueueTypeSwitch";
import ExportLibraryButton from "@/components/ExportLibraryButton";
import { ViewModeButtons } from "@/components/Switches";
import type { GlyphName } from "@/components/Glyph";
import Avatar from "@/components/Avatar";
import TasteMatch from "@/components/TasteMatch";
import type { RatedBook, PredictedBook } from "@/lib/taste-match";

const TABS = ["rankings", "tiers", "queue", "stats", "match"] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = {
  rankings: "Rankings",
  tiers: "Tier List",
  queue: "To-Read",
  stats: "Stats",
  match: "Match",
};
const TAB_ICON: Record<Tab, GlyphName> = { rankings: "list", tiers: "tiers", queue: "bookmark", stats: "bars", match: "check" };

export default function ProfileClient({
  header,
  fictionBooks,
  nonfictionBooks,
  combined,
  stats,
  fictionTiers,
  nonfictionTiers,
  fictionQueue,
  nonfictionQueue,
  viewer,
}: {
  header: PublicProfile;
  fictionBooks: BooksResponse;
  nonfictionBooks: BooksResponse;
  combined: CombinedRankRow[];
  stats: CombinedStatsResponse;
  fictionTiers: { allData: TiersResponse; byYear: Record<number, TiersResponse> };
  nonfictionTiers: { allData: TiersResponse };
  fictionQueue: ReadQueueResponse;
  nonfictionQueue: NonfictionReadQueueResponse;
  /** The signed-in viewer's own fiction library + To-Read predictions (null on
   *  their own profile, signed out, or with an empty library — no Match tab). */
  viewer?: { books: RatedBook[]; toRead: PredictedBook[] } | null;
}) {
  const [tab, setTab] = useState<Tab>("rankings");
  const name = header.display_name || header.handle;

  return (
    <div>
      {/* Profile header */}
      <div className="mb-6 flex items-center gap-4">
        <Avatar name={name} size="lg" />
        <div className="min-w-0">
          <h1
            className="font-display text-3xl font-bold leading-tight"
            style={{ color: "var(--color-ink)" }}
          >
            {name}
          </h1>
          <p className="mt-1 text-sm tabular-nums" style={{ color: "var(--color-muted)" }}>
            @{header.handle} · <strong style={{ color: "var(--color-ink)" }}>{header.fiction_books}</strong> fiction ·{" "}
            <strong style={{ color: "var(--color-ink)" }}>{header.nonfiction_books}</strong> nonfiction
          </p>
        </div>
      </div>

      <ViewModeButtons
        modes={TABS.filter((t) => t !== "match" || viewer).map((t) => ({ id: t, label: TAB_LABEL[t], icon: TAB_ICON[t] }))}
        value={tab}
        onChange={setTab}
        ariaLabel="Profile section"
      />

      {/* Everything below renders READ-ONLY: the reused interactive components
          (RankingsView, the read-queue clients) hide their edit/mutation UI
          because ReadOnlyProvider forces it off for this whole subtree. */}
      <ReadOnlyProvider value={true}>
        {tab === "rankings" && (
          <RankingsView
            fiction={fictionBooks}
            nonfiction={nonfictionBooks}
            combined={combined}
            tiers={{ fiction: fictionTiers, nonfiction: nonfictionTiers }}
            initialType="all"
          />
        )}
        {tab === "tiers" && (
          <TierListView fiction={fictionTiers} nonfiction={nonfictionTiers} initialType="fiction" />
        )}
        {tab === "queue" && (
          <ReadQueueTypeSwitch
            fiction={{ data: fictionQueue, initialQueue: [] }}
            nonfiction={{ data: nonfictionQueue, initialQueue: [] }}
            initialType="fiction"
          />
        )}
        {tab === "stats" && <StatsClient data={stats} />}
        {tab === "match" && viewer && (
          <TasteMatch
            handle={header.handle}
            name={name}
            mine={viewer.books}
            theirs={fictionBooks.books.map((b) => ({ title: b.title, author: b.author, wa: b.wa }))}
            myToRead={viewer.toRead}
          />
        )}
      </ReadOnlyProvider>

      {/* Below the tabs, not above them: this is a footer action on someone
          else's shelf, and a four-line explainer between the header and the
          rankings would push the actual profile off the screen. It is OUTSIDE
          the ReadOnlyProvider on purpose — that flag hides UI that would MUTATE
          the data being viewed, and building a CSV writes nothing. */}
      <div className="mt-10">
        <ExportLibraryButton handle={header.handle} />
      </div>
    </div>
  );
}
