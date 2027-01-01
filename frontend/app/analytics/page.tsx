import { openingShelf } from "@/lib/shelf.server";
import ChartReveal from "@/components/ChartReveal";
import { fetchBooks } from "@/lib/api";
import { getServerAccessToken } from "@/lib/supabase/server";
import AnalyticsClient from "./AnalyticsClient";

// Fetch fresh on every load so a newly-added book shows up with no extra wiring;
// all analytics are derived client-side from this payload.
export const dynamic = "force-dynamic";

export default async function AnalyticsPage() {
  const token = await getServerAccessToken();
  const [fiction, nonfiction] = await Promise.all([fetchBooks("fiction", token), fetchBooks("nonfiction", token)]);
  return (
    <ChartReveal>
      <AnalyticsClient fiction={fiction.books} nonfiction={nonfiction.books}
        initialKind={await openingShelf(fiction.books.length, nonfiction.books.length)} />
    </ChartReveal>
  );
}
