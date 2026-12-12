import { fetchBooks } from "@/lib/api";
import { getServerAccessToken } from "@/lib/supabase/server";
import { openingShelf } from "@/lib/shelf.server";
import PredictClient from "@/app/predict/PredictClient";
import BottomSheet from "@/components/BottomSheet";
import { READONLY } from "@/lib/readonly";

export const dynamic = "force-dynamic";

// Intercepts a soft navigation to /predict (the floating Predict button, and
// every "Predict a book" link) and renders the same Predict flow in a sheet
// over the current page. A direct visit or a reload of /predict still gets the
// full page (app/predict/page.tsx). Runs live in the root job provider, so
// closing the sheet mid-run doesn't lose the prediction.
export default async function PredictSheet() {
  if (READONLY) return null;
  const token = await getServerAccessToken();
  const [data, nfData] = await Promise.all([
    fetchBooks("fiction", token),
    fetchBooks("nonfiction", token),
  ]);
  return (
    <BottomSheet label="Predict a book">
      <PredictClient
        categoryOrder={data.category_order}
        nonfictionCategoryOrder={nfData.category_order}
        library={data.books.map((b) => ({ title: b.title, author: b.author, wa: b.wa }))}
        initialKind={await openingShelf(data.books.length, nfData.books.length)}
        shelfCounts={{ fiction: data.books.length, nonfiction: nfData.books.length }}
      />
    </BottomSheet>
  );
}
