"use client";

import { useState, useSyncExternalStore } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { signUp } from "@/lib/api";
import { ProgressBar } from "@/components/ProgressBar";
import { AuthCard, AuthError, AuthField, AuthSubmit } from "@/components/AuthCard";
import { ResetRequest } from "@/components/ResetRequest";

/** Where to land after signing in: the path the proxy attached as ?next=, or the
 *  home page. Resolved against this origin and rejected unless it stays here — a
 *  startsWith("/") test is not enough, since a browser reads both "//evil.com" and
 *  "/\\evil.com" as protocol-relative and would follow them off-site.
 *
 *  Read at navigation time rather than mirrored into state on mount: it is never
 *  rendered, so it was never state's job, and the effect that copied it in was
 *  a cascading render for a value only one event handler reads. */
function nextDestination(): string {
  const raw = new URLSearchParams(window.location.search).get("next");
  if (!raw) return "/";
  try {
    const url = new URL(raw, window.location.origin);
    if (url.origin !== window.location.origin) return "/";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/";
  }
}

/** True when the reader has just deleted their account (app/profile/DeleteAccount). */
const wasDeleted = () => new URLSearchParams(window.location.search).has("deleted");
const never = () => () => {};

type Mode = "signin" | "signup" | "forgot";

export default function LoginPage() {
  const deleted = useSyncExternalStore(never, wasDeleted, () => false);
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function signInAndGo(): Promise<void> {
    const supabase = createSupabaseBrowserClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (signInError) {
      setError(signInError.message);
      setBusy(false);
      return;
    }
    // Hard navigation (not router.push): forces the proxy to re-run and the SSR
    // render of the destination to read the freshly-set session cookie.
    window.location.assign(nextDestination());
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "signup") {
        // Invite-gated account creation happens server-side; then sign in. Email
        // confirmation is off, so the new account is usable immediately.
        await signUp(email.trim(), password, inviteCode.trim());
      }
      await signInAndGo();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setBusy(false);
    }
  }

  function switchMode(m: Mode) {
    setMode(m);
    setError(null);
  }

  const isSignup = mode === "signup";

  const link = (to: Mode, label: string) => (
    <button
      type="button"
      onClick={() => switchMode(to)}
      className="font-medium underline"
      style={{ color: "var(--color-sage)" }}
    >
      {label}
    </button>
  );

  if (mode === "forgot") {
    return (
      <AuthCard subtitle="Reset your password.">
        <ResetRequest initialEmail={email} />
        <p className="text-xs mt-4" style={{ color: "var(--color-muted)" }}>
          {link("signin", "Back to sign in")}
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard subtitle={isSignup ? "Create your ledger." : "Sign in to your ledger."}>
      {deleted && (
        <p role="status" className="text-sm mb-4" style={{ color: "var(--color-ink)" }}>
          Your account and everything in it has been deleted.
        </p>
      )}
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <AuthField label="Email" type="email" autoComplete="email" value={email} onValue={setEmail} />
        <AuthField
          label="Password"
          type="password"
          autoComplete={isSignup ? "new-password" : "current-password"}
          value={password}
          onValue={setPassword}
        />
        {isSignup && (
          <AuthField label="Invite code" type="text" autoComplete="off" value={inviteCode} onValue={setInviteCode} />
        )}

        {error && <AuthError>{error}</AuthError>}

        <AuthSubmit disabled={busy || !email.trim() || !password || (isSignup && !inviteCode.trim())}>
          {busy
            ? isSignup
              ? "Creating account…"
              : "Signing in…"
            : isSignup
              ? "Create account"
              : "Sign in"}
        </AuthSubmit>
        {busy && (
          // Sign-up validates the invite, creates the account and then
          // signs in — a multi-round-trip wait behind one button.
          <ProgressBar label={isSignup ? "Creating your account…" : "Signing you in…"} />
        )}
      </form>

      {!isSignup && (
        <p className="text-xs mt-4" style={{ color: "var(--color-muted)" }}>
          {link("forgot", "Forgot your password?")}
        </p>
      )}
      <p className={`text-xs ${isSignup ? "mt-4" : "mt-2"}`} style={{ color: "var(--color-muted)" }}>
        {isSignup ? "Already have an account?" : "Have an invite code?"}{" "}
        {link(isSignup ? "signin" : "signup", isSignup ? "Sign in" : "Create an account")}
      </p>
    </AuthCard>
  );
}
