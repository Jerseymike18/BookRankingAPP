import AddBookForm, { type SeedParams } from "@/app/add-book/AddBookForm";
import BottomSheet from "@/components/BottomSheet";
import { READONLY } from "@/lib/readonly";

export const dynamic = "force-dynamic";

// Intercepts a soft navigation to /add-book (the floating "+") and renders the
// same Add-a-Book form in a sheet over the current page. A direct visit or a
// reload of /add-book still gets the full page (app/add-book/page.tsx).
export default function AddBookSheet({ searchParams }: { searchParams: Promise<SeedParams> }) {
  if (READONLY) return null;
  return (
    <BottomSheet label="Add a book">
      <AddBookForm searchParams={searchParams} />
    </BottomSheet>
  );
}
