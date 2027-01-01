"use client";

import { usePathname, useRouter } from "next/navigation";
import { KindTitle, ViewModeButtons, YearBars } from "@/components/Switches";
import { historyHref, type HistoryView } from "@/lib/reading-history";
import type { TypeScope } from "@/lib/scope";

const MODES = [
  { id: "timeline", label: "Timeline" },
  { id: "calendar", label: "Calendar" },
  { id: "review", label: "Year Review" },
] as const;

/** One shared header and selector for the history destination, while keeping
 * the Timeline and Year Review card preference keys on their original routes. */
export default function HistoryControls({
  view, year, years, type, counts,
}: {
  view: HistoryView;
  year: number | null;
  years: { id: string; label: string; count: number }[];
  type: TypeScope;
  counts?: Record<TypeScope, number>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  function select(nextView: HistoryView, nextYear: number | null, nextType: TypeScope) {
    if (nextView === view && nextYear === year && nextType === type) return;
    const href = historyHref(nextView, nextYear, nextType);
    if (href === window.location.pathname + window.location.search) return;
    // Query-only changes use Next's native History integration, which updates
    // useSearchParams without repeating the server's library/timeline fetches.
    // A different route loads that view's data and its own card preferences.
    if (href.split("?")[0] === pathname) window.history.pushState(null, "", href);
    else router.push(href);
  }
  return (
    <div className="mb-6">
      <div className="mb-4">
        <KindTitle
          className="font-display text-3xl font-bold leading-tight"
          style={{ color: "var(--color-ink)" }}
          value={view === "review" ? "all" : type}
          options={view === "review" ? ["all"] : ["all", "fiction", "nonfiction"]}
          onChange={(next) => select(view, year, next)}
          counts={counts}
        >
          Reading History
        </KindTitle>
      </div>
      <ViewModeButtons
        modes={MODES}
        value={view}
        onChange={(next) => select(next, year, type)}
        ariaLabel="Reading history view"
        className="mb-4"
      />
      {years.length > 0 && (view === "timeline" || years.length > 1) && (
        <YearBars
          years={years}
          value={year == null ? "all" : String(year)}
          all={view === "timeline" ? { id: "all", label: "All" } : undefined}
          onChange={(next) => select(view, next === "all" ? null : Number(next), type)}
          className="mb-4"
        />
      )}
    </div>
  );
}
