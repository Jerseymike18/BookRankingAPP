"use client";

/**
 * GUEST LINK (owner only, on My Profile). Make a private link that lets anyone you
 * send it to in without a password: each visitor gets their own guest account and
 * can browse your library read-only. Renders nothing for anyone but the owner, and
 * nowhere but the hosted app (the backend route 404s otherwise).
 */

import { useEffect, useState } from "react";
import { createGuestLink, deleteGuestLink, fetchGuestLink, type GuestLinkState } from "@/lib/api";

export default function GuestLinkSettings() {
  const [state, setState] = useState<GuestLinkState | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchGuestLink().then(setState).catch(() => setState(null));
  }, []);

  if (!state) return null;

  async function make() {
    if (state?.enabled && !window.confirm("Replace the guest link? The old one will stop working.")) return;
    setBusy(true);
    setError(null);
    try {
      const r = await createGuestLink();
      setLink(`${window.location.origin}/guest#${r.token}`);
      setCopied(false);
      setState((s) => (s ? { ...s, enabled: true, created_at: Date.now() / 1000, owner_handle: r.owner_handle } : s));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t make a link.");
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    if (!window.confirm("Turn the guest link off? Anyone who opens it after this is turned away. Guest accounts already made keep working.")) return;
    setBusy(true);
    setError(null);
    try {
      await deleteGuestLink();
      setLink(null);
      setState((s) => (s ? { ...s, enabled: false, created_at: null } : s));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t turn it off.");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const btn = "px-3 py-1.5 rounded-lg text-sm font-medium";
  const made = state.created_at ? new Date(state.created_at * 1000).toLocaleDateString() : null;

  return (
    <div className="mt-10">
      <h2 className="section-title mb-1" style={{ color: "var(--color-ink)" }}>Guest link</h2>
      <p className="mb-3 text-sm" style={{ color: "var(--color-muted)" }}>
        A private link that lets people in without a password. Each person who opens it gets their own
        guest account to use the app, and can browse your library — but can’t change it. Only send it to
        people you trust: anyone holding the link can get in.
      </p>
      {!state.owner_handle && (
        <p className="mb-3 text-sm" style={{ color: "var(--color-warning)" }}>
          Claim a handle above first — guests land on your library at /u/&lt;handle&gt; (it can stay private).
        </p>
      )}

      {link && (
        <div className="mb-3 rounded-lg p-3" style={{ background: "var(--color-surface-2)" }}>
          <p className="text-xs mb-1" style={{ color: "var(--color-muted)" }}>
            Copy it now — for safety it can’t be shown again. Make a new one if you lose it.
          </p>
          <div className="flex items-center gap-2">
            <input readOnly value={link} onFocus={(e) => e.target.select()}
              className="flex-1 min-w-0 rounded-lg px-3 py-2 text-xs"
              style={{ background: "var(--color-surface)", color: "var(--color-ink)", border: "1px solid var(--color-rule)" }} />
            <button type="button" onClick={copy} className={btn}
              style={{ background: "var(--color-action)", color: "var(--color-on-accent)" }}>
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={make} disabled={busy} className={btn}
          style={{ background: state.enabled ? "var(--color-surface-2)" : "var(--color-sage)",
                   color: state.enabled ? "var(--color-ink)" : "var(--color-on-accent)", opacity: busy ? 0.6 : 1 }}>
          {state.enabled ? "Replace link" : "Make a guest link"}
        </button>
        {state.enabled && (
          <button type="button" onClick={turnOff} disabled={busy} className="btn-quiet text-sm px-2 py-1.5 rounded-lg"
            style={{ color: "var(--color-danger)" }}>
            Turn off
          </button>
        )}
        <span className="text-xs" style={{ color: "var(--color-faint)" }}>
          {state.enabled ? `On${made ? ` · made ${made}` : ""}` : "Off"}
        </span>
      </div>
      {error && <p className="mt-2 text-sm" style={{ color: "var(--color-warning)" }}>{error}</p>}
    </div>
  );
}
