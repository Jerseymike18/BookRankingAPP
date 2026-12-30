/**
 * Leaving an account that no longer exists.
 *
 * Another device that was signed in still holds a token that verifies for up to an
 * hour. The proxy checks tokens locally, so it would keep sending that device from
 * /login back to a page the backend refuses. The way out is to drop the session here.
 */

import { clearAllDrafts } from "@/lib/draft-storage";
import { clearPredictJobs } from "@/lib/predict-jobs";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

/** Leave nothing of the reader's in this browser, then show the sign-in page. */
export async function leaveDeletedAccount(): Promise<void> {
  clearPredictJobs();
  clearAllDrafts();
  // This device only: the account the token belongs to is gone.
  await createSupabaseBrowserClient().auth.signOut({ scope: "local" }).catch(() => undefined);
  window.location.replace("/login?deleted=1");
}

let asking: Promise<boolean> | null = null;

/** After the backend refuses a session: true (and on its way out) when the reason is
 *  that the account was deleted. Asks Supabase, so call it only on a failure.
 *
 *  A page's requests are all refused at once, so they share one answer. Asked again
 *  after the first had signed out, Supabase would only say "no session", and the plain
 *  sign-in redirect would win over the page that explains what happened. */
export function leaveIfDeleted(): Promise<boolean> {
  asking ??= askAndLeave().then(
    (left) => {
      if (!left) asking = null;
      return left;
    },
    () => {
      asking = null;
      return false;
    },
  );
  return asking;
}

async function askAndLeave(): Promise<boolean> {
  const { error } = await createSupabaseBrowserClient().auth.getUser();
  if (error?.code !== "user_not_found") return false;
  await leaveDeletedAccount();
  return true;
}
