import { fetchBooks, fetchValidGenres } from "@/lib/api";
import { getServerAccessToken } from "@/lib/supabase/server";
import { openingShelf } from "@/lib/shelf.server";
import AddBookClient from "./AddBookClient";
import ComingSoon from "@/components/ComingSoon";
import { READONLY } from "@/lib/readonly";

export const dynamic = "force-dynamic";

export default async function AddBookPage() {
  const token = await getServerAccessToken();
  // Adding a book writes to the database — not available on a read-only deploy.
  if (READONLY) {
    return <ComingSoon title="Add a Book" subtitle="Not available on the read-only public site." />;
  }
  const [data, nonfiction, genres] = await Promise.all([
    fetchBooks("fiction", token),
    fetchBooks("nonfiction", token),
    fetchValidGenres("fiction", token),
  ]);
  // The Goodreads-import nudge is for a reader who hasn't ranked anything yet.
  const hasRanked = data.books.length + nonfiction.books.length > 0;
  return (
    <AddBookClient
        categoryOrder={data.category_order}
        validGenres={genres}
        showImportHint={!hasRanked}
        initialKind={await openingShelf(data.books.length, nonfiction.books.length)}
        shelfCounts={{ fiction: data.books.length, nonfiction: nonfiction.books.length }}
      />
  );
}
