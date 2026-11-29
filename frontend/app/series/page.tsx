import { fetchBooks, fetchSeries, fetchSeriesTiers } from "@/lib/api";
import type { Book } from "@/lib/types";
import { getServerAccessToken } from "@/lib/supabase/server";
import { parseTypeScope } from "@/lib/scope";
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
  const [fSeries, fTiers, nSeries, nTiers, fBooks, nBooks] = await Promise.all([
    fetchSeries("fiction", token),
    fetchSeriesTiers("fiction", token),
    fetchSeries("nonfiction", token),
    fetchSeriesTiers("nonfiction", token),
    // Only for the covers: each series' volumes, in series order.
    fetchBooks("fiction", token).catch(() => ({ books: [] as Book[] })),
    fetchBooks("nonfiction", token).catch(() => ({ books: [] as Book[] })),
  ]);
  return (
    <SeriesView
      fiction={{ seriesData: fSeries, tiersData: fTiers, volumes: volumesBySeries(fBooks.books) }}
      nonfiction={{ seriesData: nSeries, tiersData: nTiers, volumes: volumesBySeries(nBooks.books) }}
      initialType={parseTypeScope(type, "fiction", false)}
    />
  );
}

/** series name → its read volumes in series order (unnumbered last): title +
 *  author for the covers, and each volume's WA so the series can lead with its
 *  best book. */
function volumesBySeries(books: Book[]): Record<
  string,
  { title: string; author: string; wa: number; category_avgs: Book["category_avgs"]; components: Book["components"] }[]
> {
  const out: Record<string, (Book)[]> = {};
  for (const b of books) if (b.series) (out[b.series] ??= []).push(b);
  return Object.fromEntries(
    Object.entries(out).map(([name, vols]) => [
      name,
      vols
        .sort((a, b) => (a.series_number ?? 1e9) - (b.series_number ?? 1e9))
        .map((v) => ({
          title: v.title, author: v.author, wa: v.wa,
          // For the sort picker's per-series averages (SeriesView).
          category_avgs: v.category_avgs, components: v.components,
        })),
    ]),
  );
}
