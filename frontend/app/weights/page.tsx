import { fetchWeights, readCount } from "@/lib/api";
import { openingShelf } from "@/lib/shelf.server";
import { getServerAccessToken } from "@/lib/supabase/server";
import WeightsPageClient from "./WeightsPageClient";
import ComingSoon from "@/components/ComingSoon";
import { READONLY } from "@/lib/readonly";

export const dynamic = "force-dynamic";

export default async function WeightsPage() {
  // Editing weights writes per-user overrides — not available on the read-only
  // public snapshot (which has no backend and no per-user identity).
  if (READONLY) {
    return (
      <ComingSoon
        title="Genre Weights"
        subtitle="Not available on the read-only public site."
      />
    );
  }
  const token = await getServerAccessToken();
  const [fiction, nonfiction, fRead, nRead] = await Promise.all([
    fetchWeights("fiction", token),
    fetchWeights("nonfiction", token),
    readCount("fiction", token),
    readCount("nonfiction", token),
  ]);
  return <WeightsPageClient fiction={fiction} nonfiction={nonfiction} initialKind={await openingShelf(fRead, nRead)} />;
}
