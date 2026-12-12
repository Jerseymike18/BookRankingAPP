import { fetchBooks } from "@/lib/api";
import { getServerAccessToken } from "@/lib/supabase/server";
import PredictClient from "./PredictClient";
import { openingShelf } from "@/lib/shelf.server";
import ComingSoon from "@/components/ComingSoon";
import { READONLY } from "@/lib/readonly";

export const dynamic = "force-dynamic";

export default async function PredictPage() {
  const token = await getServerAccessToken();
  // Predict spends Anthropic tokens and writes recommendations — not available
  // on a read-only public deploy.
  if (READONLY) {
    return <ComingSoon title="Predict" subtitle="Not available on the read-only public site." />;
  }
  const [data, nfData] = await Promise.all([
    fetchBooks("fiction", token),
    fetchBooks("nonfiction", token),
  ]);
  return (
    <PredictClient
      categoryOrder={data.category_order}
      nonfictionCategoryOrder={nfData.category_order}
      // Title / author / WA only — for "where it would land" on a result card.
      library={data.books.map((b) => ({ title: b.title, author: b.author, wa: b.wa }))}
      initialKind={await openingShelf(data.books.length, nfData.books.length)}
      shelfCounts={{ fiction: data.books.length, nonfiction: nfData.books.length }}
    />
  );
}
