"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { clearUndo, subscribeUndo, undoOffer } from "@/lib/undo";

/**
 * The "Deleted … · Undo" bar. Sits where the Predict banner does (above the
 * phone tab bar, bottom-right on desktop) and lapses on its own. Undo runs the
 * offer's action, then refreshes the page so the restored item shows.
 */
export default function UndoToast() {
  const offer = useSyncExternalStore(subscribeUndo, undoOffer, () => null);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ id: number; text: string } | null>(null);

  // Lapse on time — unless an undo is in flight or its error is showing.
  useEffect(() => {
    if (!offer || busy || error?.id === offer.id) return;
    const t = window.setTimeout(() => clearUndo(offer.id), Math.max(0, offer.until - Date.now()));
    return () => window.clearTimeout(t);
  }, [offer, busy, error]);

  if (!offer) return null;
  const failed = error?.id === offer.id ? error.text : null;

  const run = async () => {
    setBusy(true);
    try {
      await offer.undo();
      clearUndo(offer.id);
      router.refresh();
    } catch (e) {
      setError({ id: offer.id, text: e instanceof Error ? e.message : "Could not undo." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed z-[60] left-4 right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] sm:left-auto sm:right-6 sm:max-w-sm md:bottom-6 rounded-xl px-4 py-3 shadow-lg"
      style={{ background: "var(--color-surface)", border: failed ? "1px solid var(--color-danger)" : "1px solid var(--color-sage)" }}
    >
      <div className="flex items-center gap-3">
        <p className="flex-1 min-w-0 text-sm" style={{ color: "var(--color-ink)" }}>
          {failed ? <>Couldn&rsquo;t undo: {failed}</> : offer.message}
        </p>
        {!failed && (
          <button
            type="button"
            onClick={run}
            disabled={busy}
            className="shrink-0 min-h-11 text-sm font-semibold px-3 py-1 rounded-lg"
            style={{ background: "var(--color-action)", color: "var(--color-on-accent)", opacity: busy ? 0.6 : 1 }}
          >
            {busy ? "Restoring…" : "Undo"}
          </button>
        )}
        <button
          type="button"
          onClick={() => clearUndo(offer.id)}
          aria-label="Dismiss"
          className="btn-quiet shrink-0 min-h-11 min-w-11 text-xs px-2 py-1 rounded-lg"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
