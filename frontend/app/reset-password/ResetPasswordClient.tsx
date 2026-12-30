"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { clearAllDrafts } from "@/lib/draft-storage";
import { clearPredictJobs } from "@/lib/predict-jobs";
import { MIN_PASSWORD, isDeadLink, passwordError, resetToken } from "@/lib/password-reset";
import { AuthCard, AuthError, AuthField, AuthSubmit } from "@/components/AuthCard";
import { ResetRequest } from "@/components/ResetRequest";

function onHashChange(notify: () => void) {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
}

export default function ResetPasswordClient() {
  // null on the server, which never sees a fragment.
  const hash = useSyncExternalStore(onHashChange, () => window.location.hash, () => null);
  const token = hash === null ? null : resetToken(hash);

  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The link whose token has been spent: a retry (a weak password, say) must not
  // spend it again. And the link that turned out to be dead. Both name the token,
  // so opening a newer link in the same tab starts afresh.
  const [accepted, setAccepted] = useState<string | null>(null);
  const [dead, setDead] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    if (password !== again) {
      setError("Those passwords don’t match.");
      return;
    }
    setError(null);
    setBusy(true);
    const { auth } = createSupabaseBrowserClient();

    if (accepted !== token) {
      const { error: linkError } = await auth.verifyOtp({ type: "recovery", token_hash: token });
      if (linkError) {
        if (isDeadLink(linkError)) setDead(token);
        else setError(passwordError(linkError));
        setBusy(false);
        return;
      }
      // This tab may have held someone else's session, and their unsaved work with it.
      clearPredictJobs();
      clearAllDrafts();
      setAccepted(token);
    }

    const { error: saveError } = await auth.updateUser({ password });
    if (saveError) {
      setError(passwordError(saveError));
      setBusy(false);
      return;
    }
    // Whoever else was signed in with the old password no longer is. Best effort:
    // the new password is already saved.
    await auth.signOut({ scope: "others" }).catch(() => undefined);
    // A full load (so the server reads the new session) that also drops the spent
    // link from history.
    window.location.replace("/");
  }

  const canReset = token !== null && dead !== token;

  return (
    <AuthCard subtitle={hash === null || canReset ? "Choose a new password." : "Reset your password."}>
      {hash === null ? null : canReset ? (
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <AuthField
            label="New password"
            type="password"
            autoComplete="new-password"
            minLength={MIN_PASSWORD}
            value={password}
            onValue={setPassword}
          />
          <AuthField
            label="New password again"
            type="password"
            autoComplete="new-password"
            minLength={MIN_PASSWORD}
            value={again}
            onValue={setAgain}
          />
          {error && <AuthError>{error}</AuthError>}
          <AuthSubmit disabled={busy || !password || !again}>{busy ? "Saving…" : "Save password"}</AuthSubmit>
        </form>
      ) : (
        <>
          <p className="text-sm mb-4" style={{ color: "var(--color-ink)" }}>
            This reset link has expired or was already used. Ask for a new one.
          </p>
          <ResetRequest />
          <p className="text-xs mt-4" style={{ color: "var(--color-muted)" }}>
            <Link href="/login" className="font-medium underline" style={{ color: "var(--color-sage)" }}>
              Back to sign in
            </Link>
          </p>
        </>
      )}
    </AuthCard>
  );
}
