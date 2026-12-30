"use client";

import { useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { requestError } from "@/lib/password-reset";
import { AuthError, AuthField, AuthSubmit } from "@/components/AuthCard";

/** "Email me a reset link". Shown on /login, and on /reset-password when the link
 *  that opened it no longer works. */
export function ResetRequest({ initialEmail = "" }: { initialEmail?: string }) {
  const [email, setEmail] = useState(initialEmail);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const address = email.trim();
    const { error: failure } = await createSupabaseBrowserClient().auth.resetPasswordForEmail(address);
    setBusy(false);
    if (failure) setError(requestError(failure));
    else setSentTo(address);
  }

  if (sentTo) {
    // Deliberately "if": the answer is the same for an address with no account.
    return (
      <p role="status" className="text-sm" style={{ color: "var(--color-ink)" }}>
        If {sentTo} has an account, a reset link is on its way. Check your spam folder if it
        doesn’t arrive in a few minutes.
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <AuthField label="Email" type="email" autoComplete="email" value={email} onValue={setEmail} />
      {error && <AuthError>{error}</AuthError>}
      <AuthSubmit disabled={busy || !email.trim()}>{busy ? "Sending…" : "Email me a reset link"}</AuthSubmit>
    </form>
  );
}
