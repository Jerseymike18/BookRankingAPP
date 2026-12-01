"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { claimGuest } from "@/lib/api";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

/**
 * Opens a guest link: reads the token from the URL fragment, asks the backend for
 * a fresh guest account, signs in with the generated credentials (never shown),
 * and goes to the owner's library. Someone already signed in keeps their own
 * account — the link doesn't sign them out.
 */
export default function GuestClient() {
  const [state, setState] = useState<{ phase: "working" | "signed-in" | "error"; message?: string }>({
    phase: "working",
  });

  useEffect(() => {
    let live = true;
    (async () => {
      const token = window.location.hash.replace(/^#/, "").trim();
      // Drop the token from the address bar and history straight away.
      window.history.replaceState(null, "", "/guest");
      const supabase = createSupabaseBrowserClient();
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        if (live) setState({ phase: "signed-in" });
        return;
      }
      if (!token) {
        if (live) setState({ phase: "error", message: "This link is missing its key. Ask for the link again." });
        return;
      }
      try {
        const g = await claimGuest(token);
        const { error } = await supabase.auth.signInWithPassword({ email: g.email, password: g.password });
        if (error) throw new Error(error.message);
        // A full navigation, so the server render picks up the new session cookie.
        window.location.replace(g.owner_handle ? `/u/${encodeURIComponent(g.owner_handle)}` : "/");
      } catch (e) {
        if (live) setState({ phase: "error", message: e instanceof Error ? e.message : "Couldn’t open the guest link." });
      }
    })();
    return () => { live = false; };
  }, []);

  return (
    <div className="max-w-md mx-auto mt-16 rounded-xl p-6 text-center" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}>
      <h1 className="font-display text-2xl font-bold" style={{ color: "var(--color-ink)" }}>
        {state.phase === "working" ? "Letting you in…" : state.phase === "signed-in" ? "You’re already signed in" : "Couldn’t open this link"}
      </h1>
      <p className="mt-2 text-sm" style={{ color: "var(--color-muted)" }}>
        {state.phase === "working"
          ? "Setting up a guest account for you."
          : state.phase === "signed-in"
            ? "You’re using your own account, so the guest link isn’t needed."
            : state.message}
      </p>
      {state.phase !== "working" && (
        <Link href="/" className="inline-block mt-4 text-sm underline" style={{ color: "var(--color-sage)" }}>
          Go to the app
        </Link>
      )}
    </div>
  );
}
