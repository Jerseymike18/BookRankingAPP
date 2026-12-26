import { fetchWeights } from "@/lib/api";
import { getServerAccessToken } from "@/lib/supabase/server";
import WelcomeClient from "./WelcomeClient";
import ComingSoon from "@/components/ComingSoon";
import { READONLY } from "@/lib/readonly";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Welcome — The Reading Ledger",
  description:
    "Rate a few books you know and see your first prediction.",
};

export default async function WelcomePage() {
  // Setup saves ratings and preferences to an account, which the read-only public
  // snapshot doesn't have. (Matches how /weights guards itself.)
  if (READONLY) {
    return (
      <ComingSoon
        title="Welcome"
        subtitle="The guided setup is part of the full app."
      />
    );
  }

  // The reader's fiction genres. Doesn't build an engine, so a 0-book account is fine.
  return <WelcomeClient weights={await fetchWeights("fiction", await getServerAccessToken())} />;
}
