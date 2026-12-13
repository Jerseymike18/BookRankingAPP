import { fetchBooks, fetchValidGenres } from "@/lib/api";
import { getServerAccessToken } from "@/lib/supabase/server";
import { openingShelf } from "@/lib/shelf.server";
import AddBookClient, { type AddBookSeed } from "./AddBookClient";
import ComingSoon from "@/components/ComingSoon";
import { READONLY } from "@/lib/readonly";

export const dynamic = "force-dynamic";

type SeedParams = { kind?: string; title?: string; author?: string; genre?: string; series?: string; series_number?: string };

/** "Rank it" on Stats' current read links here with the book's details. */
function parseSeed(p: SeedParams): AddBookSeed | undefined {
  const title = p.title?.trim();
  if (!title) return undefined;
  const n = p.series_number != null ? Number(p.series_number) : NaN;
  return {
    kind: p.kind === "nonfiction" ? "nonfiction" : "fiction",
    title,
    author: p.author?.trim() ?? "",
    genre: p.genre?.trim() ?? "",
    series: p.series?.trim() ?? "",
    seriesNumber: Number.isFinite(n) ? n : null,
  };
}

export default async function AddBookPage({
  searchParams,
}: {
  searchParams: Promise<SeedParams>;
}) {
  const token = await getServerAccessToken();
  const seed = parseSeed(await searchParams);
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
        initialKind={seed?.kind ?? await openingShelf(data.books.length, nonfiction.books.length)}
        seed={seed}
        shelfCounts={{ fiction: data.books.length, nonfiction: nonfiction.books.length }}
      />
  );
}
