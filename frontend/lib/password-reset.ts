/* ── Forgotten-password helpers (app/login → email → app/reset-password) ──────
 *
 * The reset email links to /reset-password#token_hash=<one-time token>. Two
 * choices there are deliberate:
 *   - the token rides in the URL FRAGMENT, like the guest link's, so it never
 *     reaches our server or a log;
 *   - it is spent when the reader presses "Save password", never on page load,
 *     so a mail scanner that opens the link can't use it up first.
 *
 * The link itself is written in Supabase's "Reset password" email template — see
 * docs/engineering-notes.md, "Password reset". */

/** Supabase's own floor; a stricter project setting answers `weak_password`. */
export const MIN_PASSWORD = 6;

/** The one-time token in a reset link's fragment, or null when there isn't one. */
export function resetToken(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/, "")).get("token_hash")?.trim();
  return token && /^[\w-]+$/.test(token) ? token : null;
}

/** The parts of a Supabase AuthError these messages depend on. */
export type AuthFailure = { code?: string; status?: number; message?: string };

const OFFLINE = "Couldn’t reach the server. Check your connection and try again.";

/** Why the reset email wasn't sent. An unknown email address is NOT a failure:
 *  Supabase answers it like any other, so this page can't reveal who has an
 *  account. */
export function requestError(e: AuthFailure): string {
  if (e.code === "over_email_send_rate_limit" || e.status === 429) {
    return "Wait a minute before asking for another link.";
  }
  if (e.code === "email_address_invalid" || e.code === "validation_failed") {
    return "That doesn’t look like a valid email address.";
  }
  if (!e.status) return OFFLINE;
  return "Couldn’t send the email. Try again later, or ask whoever invited you.";
}

/** True when the link itself is dead (used, expired or mangled), so the only way
 *  on is a new one — as opposed to a failure worth retrying. */
export function isDeadLink(e: AuthFailure): boolean {
  return e.status !== undefined && e.status >= 400 && e.status < 500 && e.status !== 429;
}

/** Why the new password wasn't saved. */
export function passwordError(e: AuthFailure): string {
  if (e.code === "same_password") return "That’s your current password. Choose a different one.";
  if (e.code === "weak_password") return e.message || "Choose a stronger password.";
  if (e.status === 429) return "Too many tries. Wait a minute and try again.";
  if (!e.status) return OFFLINE;
  return "Couldn’t save the password. Try again.";
}
