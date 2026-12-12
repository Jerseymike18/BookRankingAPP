import { fetchBooks, fetchNonfictionReadQueue, fetchReadQueue, fetchSeries, fetchSeriesTiers } from "@/lib/api";
import type { Book } from "@/lib/types";
import type { ToReadVolumes } from "@/components/views/SeriesView";
import { getServerAccessToken } from "@/lib/supabase/server";
import { parseTypeScope } from "@/lib/scope";
import { openingShelf } from "@/lib/shelf.server";
import SeriesView from "@/components/views/SeriesView";

export const dynamic = "force-dynamic";

// The canonical Series route. In-page Fiction / Nonfiction toggle (no "All" —
// Adjusted WA is per-track). Old `/fiction/series` + `/nonfiction/series`
// redirect here with ?type=.
export default async function SeriesPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string }>;
}) {
  const token = await getServerAccessToken();
  const { type } = await searchParams;
  const [fSeries, fTiers, nSeries, nTiers, fBooks, nBooks, fRecs, nRecs] = await Promise.all([
    fetchSeries("fiction", token),
    fetchSeriesTiers("fiction", token),
    fetchSeries("nonfiction", token),
    fetchSeriesTiers("nonfiction", token),
    // Only for the covers: each series' volumes, in series order.
    fetchBooks("fiction", token).catch(() => ({ books: [] as Book[] })),
    fetchBooks("nonfiction", token).catch(() => ({ books: [] as Book[] })),
    // The unread volumes on the shelf: books of the series on your To-Read list.
    fetchReadQueue(token, false).then((r) => r.recommendations).catch(() => []),
    fetchNonfictionReadQueue(token).then((r) => r.recommendations).catch(() => []),
  ]);
  return (
    <SeriesView
      fiction={{
        seriesData: fSeries, tiersData: fTiers, volumes: volumesBySeries(fBooks.books),
        toRead: toReadBySeries(fRecs, fBooks.books),
      }}
      nonfiction={{
        seriesData: nSeries, tiersData: nTiers, volumes: volumesBySeries(nBooks.books),
        toRead: toReadBySeries(nRecs, nBooks.books),
      }}
      initialType={parseTypeScope(type, await openingShelf(fBooks.books.length, nBooks.books.length), false)}
    />
  );
}

/** series name → its read volumes in series order (unnumbered last): title +
 *  author for the covers, and each volume's WA so the series can lead with its
 *  best book. */
function volumesBySeries(books: Book[]): Record<
  string,
  {
    title: string; author: string; wa: number; series_number: number | null;
    category_avgs: Book["category_avgs"]; components: Book["components"];
  }[]
> {
  const out: Record<string, (Book)[]> = {};
  for (const b of books) if (b.series) (out[b.series] ??= []).push(b);
  return Object.fromEntries(
    Object.entries(out).map(([name, vols]) => [
      name,
      vols
        .sort((a, b) => (a.series_number ?? 1e9) - (b.series_number ?? 1e9))
        .map((v) => ({
          title: v.title, author: v.author, wa: v.wa, series_number: v.series_number,
          // For the sort picker's per-series averages (SeriesView).
          category_avgs: v.category_avgs, components: v.components,
        })),
    ]),
  );
}

/** series name → the volumes still on your To-Read list (not yet read), with
 *  their predicted WA as served. Grouping only — no number is computed. */
function toReadBySeries(
  recs: { title: string; author: string; series: string; series_number: number | null; wa: number | null }[],
  read: Book[],
): ToReadVolumes {
  const readTitles = new Set(read.map((b) => b.title.trim().toLowerCase()));
  const out: ToReadVolumes = {};
  for (const r of recs) {
    if (!r.series || readTitles.has(r.title.trim().toLowerCase())) continue;
    (out[r.series] ??= []).push({ title: r.title, author: r.author, series_number: r.series_number, wa: r.wa });
  }
  return out;
}
