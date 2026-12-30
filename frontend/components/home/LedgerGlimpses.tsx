import { fetchReadQueue, fetchSeries, fetchTrackRecord } from "@/lib/api";
import {
  accuracyOf, readingPicks, latestYear, seriesInHand, seriesToContinue, titlesToSkip, topSeries, topRanked,
} from "@/lib/home-glimpses";
import type { Book, CombinedStatsResponse, ReadingStatusResponse } from "@/lib/types";
import type { ServerToken } from "@/lib/api/http";
import GlimpseCards from "./GlimpseCards";

/**
 * The home screen's "Across your ledger" section, rendered on the server and
 * streamed in under the Reading panel (app/page.tsx wraps it in Suspense). It
 * reads the To-Read list, the series ranking and the Track Record, picks one
 * figure from each (lib/home-glimpses) and hands the client only those. Each
 * fetch is optional: a card whose source fails or is empty simply isn't drawn.
 */
export default async function LedgerGlimpses({
  token,
  stats,
  fiction,
  statuses,
}: {
  token?: ServerToken;
  stats: CombinedStatsResponse;
  fiction: Book[];
  statuses: (ReadingStatusResponse | null)[];
}) {
  const [queue, series, record] = await Promise.all([
    fetchReadQueue(token).catch(() => null),
    fetchSeries("fiction", token).catch(() => null),
    fetchTrackRecord(token).catch(() => null),
  ]);
  const skip = titlesToSkip(fiction, ...statuses);
  const active = seriesInHand(...statuses);
  const recs = queue?.recommendations ?? [];
  return (
    <GlimpseCards
      top={topRanked(stats.combined_ranking, 3)}
      year={latestYear(stats)}
      picks={readingPicks(recs, skip, active, fiction)}
      topSeries={topSeries(series?.series ?? [])}
      accuracy={accuracyOf(record)}
      continueRows={seriesToContinue(fiction, recs, skip, active)}
    />
  );
}
