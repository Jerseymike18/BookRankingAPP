"use client";

import TierPoster from "@/components/TierPoster";
import ShareLinkButton from "@/components/ShareLinkButton";
import { sharePath } from "@/lib/api";
import EmptyState from "@/components/EmptyState";
import { useReadOnly } from "@/lib/readonly-context";
import { useState, useMemo, useCallback } from "react";
import type { TiersResponse, TierBook, BookKind } from "@/lib/types";
import { TierLadder, type TierItem } from "@/components/TierLadder";
import { type TypeScope } from "@/lib/scope";
import { KindTitle, KindSwitchProvider, YearBars } from "@/components/Switches";
import { LibraryBookSheet, type SheetBook } from "@/components/BookDetailSheet";

/* ── Sub-tab bar ──────────────────────────────────────────────────────────── */

type YearTab = string; // "all" or a year read, e.g. "2023"
type YearTabDef = { id: YearTab; label: string; count?: number };

function SubTabs({
  tabs,
  active,
  onChange,
}: {
  tabs: YearTabDef[];
  active: YearTab;
  onChange: (t: YearTab) => void;
}) {
  // Year bars, oldest → newest left to right; "All" is the leading chip.
  const all = tabs.find((t) => t.id === "all");
  const years = tabs.filter((t) => t.id !== "all").map((t) => ({ ...t, count: t.count ?? 0 })).reverse();
  return (
    <YearBars
      years={years}
      value={active}
      onChange={onChange}
      all={all && { id: all.id, label: all.label, count: all.count }}
    />
  );
}

/* ── Single-track tier list ───────────────────────────────────────────────── */

function TierListSingle({
  allData,
  byYear,
  kind = "fiction",
}: {
  allData: TiersResponse;
  // One snapshot per year, keyed by year (tiers are fixed score ranges, so a
  // year's list is just that year's books). Empty (e.g. nonfiction) → no year tabs.
  byYear: Record<number, TiersResponse>;
  kind?: BookKind;
}) {
  const [yearTab, setYearTab] = useState<YearTab>("all");

  const yearTabs = useMemo<YearTabDef[]>(() => {
    const years = Object.keys(byYear)
      .map(Number)
      .sort((a, b) => b - a);
    return years.length > 1
      ? [{ id: "all", label: "All", count: allData.books.length }, ...years.map((y) => ({ id: String(y), label: String(y), count: byYear[y].books.length }))]
      : [];
  }, [byYear, allData]);

  const activeData = useMemo(() => {
    if (yearTab === "all") return allData;
    return byYear[Number(yearTab)] ?? allData;
  }, [yearTab, allData, byYear]);

  const { books, tier_order } = activeData;
  const [open, setOpen] = useState<SheetBook | null>(null);
  // On a public profile the actions would act on the VIEWER's account.
  const ro = useReadOnly();
  const bookByTitle = useMemo(() => new Map(books.map((b) => [b.title, b])), [books]);
  const openItem = useCallback(
    (item: TierItem, fill: string) => {
      const b = bookByTitle.get(item.label);
      if (!b) return;
      // Everything from the tier payload itself (components included), so the
      // sheet never looks the book up — this view also renders public profiles.
      setOpen({
        kind, title: b.title, author: b.author, wa: b.wa, rank: b.rank, genre: b.genre,
        series: b.series, series_number: b.series_number, words: b.words, year_read: b.year_read,
        components: b.components, tier: b.tier, tierFill: fill,
      });
    },
    [bookByTitle, kind],
  );

  const itemsByTier = useMemo(() => {
    // Defined inside the memo, not in the render body: out there it was a new
    // function every render that the dep list didn't (and couldn't usefully)
    // name. It depends on nothing but `kind`, which IS a dependency below.
    const score = (b: TierBook) => (kind === "nonfiction" ? (b.total_average ?? 0) : b.wa);
    const scoreLabel = kind === "nonfiction" ? "Total Avg" : "WA";
    const map: Record<string, TierItem[]> = {};
    // Sort each tier by the primary score descending (best first, left to right)
    for (const t of tier_order) {
      const tierBooks = books
        .filter((b: TierBook) => b.tier === t)
        .sort((a: TierBook, b: TierBook) => score(b) - score(a));
      map[t] = tierBooks.map((b: TierBook) => ({
        label: b.title,
        author: b.author,
        genre: b.genre,
        series: b.series || undefined,
        seriesNumber: b.series_number,
        words: b.words,
        yearRead: b.year_read,
        rank: b.rank,
        score: score(b),
        scoreLabel,
        tier: b.tier,
      }));
    }
    return map;
  }, [books, tier_order, kind]);

  const handleYearTab = useCallback((t: YearTab) => setYearTab(t), []);

  return (
    <div>
      <div className="mb-6">
        <KindTitle
          className="font-display text-3xl font-bold leading-tight"
          style={{ color: "var(--color-ink)" }}
        >
          Tier List
        </KindTitle>
        <div className="flex flex-wrap items-center gap-x-4">
          <ShareLinkButton path={(h) => sharePath.tiers(h, kind)} title="My tier list" label="Share tier list" />
          {books.length > 0 && <TierPoster tiers={tier_order} items={itemsByTier} shelf={kind === "fiction" ? "Fiction" : "Nonfiction"} year={yearTab} />}
        </div>
      </div>

      {yearTabs.length > 0 && (
        <SubTabs tabs={yearTabs} active={yearTab} onChange={handleYearTab} />
      )}

      {books.length === 0 ? (
        <EmptyState
          title={ro ? "No books here yet" : "Your tier list is empty"}
          body="Every rated book lands in a tier, from S+ down to F, as soon as it's saved."
          action={ro ? undefined : { label: "Add a book", href: "/add-book" }}
          secondary={ro ? undefined : { label: "Import from Goodreads", href: "/import" }}
        />
      ) : (
        <TierLadder tierOrder={tier_order} itemsByTier={itemsByTier} covers onOpen={openItem} />
      )}
      {open && <LibraryBookSheet book={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/* ── TierList view (wrapper) ──────────────────────────────────────────────
   Fiction / Nonfiction toggle only — no "All". Tier bands are computed within
   a single track (fiction banded by WA against the fixed cutoffs, nonfiction
   by Total Average), so a merged S–F ladder has no single well-defined basis.
   Default is Fiction (seeded from ?type= on a redirect). */

export default function TierListView({
  fiction,
  nonfiction,
  initialType = "fiction",
}: {
  fiction: { allData: TiersResponse; byYear: Record<number, TiersResponse> };
  nonfiction: { allData: TiersResponse };
  initialType?: TypeScope;
}) {
  const [type, setType] = useState<TypeScope>(initialType === "nonfiction" ? "nonfiction" : "fiction");
  const isNon = type === "nonfiction";
  return (
    <div>
      <KindSwitchProvider
        value={isNon ? "nonfiction" : "fiction"}
        onChange={setType}
        counts={{ fiction: fiction.allData.books.length, nonfiction: nonfiction.allData.books.length }}
      >
        {isNon ? (
          <TierListSingle allData={nonfiction.allData} byYear={{}} kind="nonfiction" />
        ) : (
          <TierListSingle allData={fiction.allData} byYear={fiction.byYear} kind="fiction" />
        )}
      </KindSwitchProvider>
    </div>
  );
}
