import { fetchBooks } from "@/lib/api";
import { getServerAccessToken } from "@/lib/supabase/server";
import ReadingDatesClient from "./ReadingDatesClient";

export const dynamic = "force-dynamic";

// Reading Dates (Reading): fill in the exact start and finish days of books
// already in the library, a year at a time. New reads are dated automatically;
// these days feed "Read in n days" and the Reading pace stats.
export default async function ReadingDatesPage() {
  const token = await getServerAccessToken();
  const [fiction, nonfiction] = await Promise.all([fetchBooks("fiction", token), fetchBooks("nonfiction", token)]);
  return <ReadingDatesClient fiction={fiction.books} nonfiction={nonfiction.books} />;
}
