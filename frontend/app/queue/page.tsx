import {
  fetchReadQueue,
  fetchQueue,
  fetchNonfictionReadQueue,
  fetchNonfictionQueue,
  readCount,
} from "@/lib/api";
import { getServerAccessToken } from "@/lib/supabase/server";
import { parseTypeScope } from "@/lib/scope";
import { openingShelf } from "@/lib/shelf.server";
import { READONLY } from "@/lib/readonly";
import ComingSoon from "@/components/ComingSoon";
import ReadQueueTypeSwitch from "@/app/read-queue/ReadQueueTypeSwitch";

export const dynamic = "force-dynamic";

// Up Next — the ordered reading queue (drag to reorder, add a book or a whole
// series). It was the Queue tab on /read-queue; that page is now the mood-scored
// To-Read list only. Same loaders and clients as /read-queue, `view="queue"`.
// Editing writes to the database, so the read-only showcase doesn't offer it.
export default async function QueuePage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string }>;
}) {
  if (READONLY) {
    return <ComingSoon title="Up Next" subtitle="Not available on the read-only public site." />;
  }
  const token = await getServerAccessToken();
  const { type } = await searchParams;
  const [fData, fQueue, nData, nQueue, fRead, nRead] = await Promise.all([
    fetchReadQueue(token, false), // blurbs lazy-load per expanded card
    fetchQueue(token),
    fetchNonfictionReadQueue(token),
    fetchNonfictionQueue(token),
    // Only to open on the shelf read most (when ?type= is absent).
    readCount("fiction", token),
    readCount("nonfiction", token),
  ]);
  return (
    <ReadQueueTypeSwitch
      fiction={{ data: fData, initialQueue: fQueue }}
      nonfiction={{ data: nData, initialQueue: nQueue }}
      initialType={parseTypeScope(type, await openingShelf(fRead, nRead), false)}
      view="queue"
    />
  );
}
