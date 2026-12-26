"use client";

import { useEffect, useState } from "react";
import BottomSheet from "@/components/BottomSheet";
import Glyph from "@/components/Glyph";
import { fetchScoreAnchors, resetScoreAnchors, setScoreAnchors } from "@/lib/api";
import { scaleProblem } from "@/lib/rating-scale";
import type { ScoreAnchors } from "@/lib/types";

const show = (v: number) => String(Math.round(v * 100) / 100);

/** The reader's rating scale: what number each kind of review is worth to them. A row on
 *  the Genres page, edited in a sheet. The server applies it to the raw research scores. */
export default function RatingScale() {
  const [scale, setScale] = useState<ScoreAnchors | null>(null);
  const [open, setOpen] = useState(false);
  const pull = () => fetchScoreAnchors().then(setScale).catch(() => setScale(null));
  useEffect(() => { void pull(); }, []);
  if (!scale) return null;
  return (
    <section className="mt-8">
      <h2 className="text-xs font-semibold uppercase tracking-widest mb-2" style={{ color: "var(--color-muted)" }}>
        Rating scale
      </h2>
      <button type="button" onClick={() => setOpen(true)}
        className="w-full rounded-xl px-4 py-3 flex items-center gap-3 text-left"
        style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)", minHeight: "3.25rem" }}>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold" style={{ color: "var(--color-ink)" }}>What reviews are worth</span>
          <span className="block text-xs mt-0.5" style={{ color: "var(--color-muted)" }}>
            {scale.customized ? "Changed by you" : "Standard scale"}
          </span>
        </span>
        <span className="shrink-0" style={{ color: "var(--color-faint)" }}>
          <Glyph name="chevron-right" size={14} strokeWidth={2.25} />
        </span>
      </button>
      {open && (
        <BottomSheet label="Rating scale" onClose={() => setOpen(false)}>
          <ScaleForm scale={scale} onDone={() => { setOpen(false); void pull(); }} />
        </BottomSheet>
      )}
    </section>
  );
}

function ScaleForm({ scale, onDone }: { scale: ScoreAnchors; onDone: () => void }) {
  const [raw, setRaw] = useState<Record<string, string>>(() =>
    Object.fromEntries(scale.bands.map((b) => [b.key, show(b.value)])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problem = scaleProblem(scale.bands, raw);

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await work();
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t save your rating scale.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      // The whole table: the server refuses a partial or falling one.
      if (!problem && !busy) void run(() => setScoreAnchors(Object.fromEntries(scale.bands.map((b) => [b.key, parseFloat(raw[b.key])]))));
    }}>
      <h2 className="text-2xl font-bold" style={{ color: "var(--color-ink)" }}>Rating scale</h2>
      <p className="text-sm mt-1 mb-5" style={{ color: "var(--color-muted)" }}>
        Predictions start from what reviewers say about a book. Set what each reaction is worth to you.
      </p>
      <div className="rating-category mb-3">
        {/* Best reaction first; the server lists the weakest first. */}
        {[...scale.bands].reverse().map((b) => (
          <label key={b.key} className="flex items-center gap-3 py-1.5">
            <span className="flex-1 min-w-0">
              <span className="block text-sm" style={{ color: "var(--color-ink)" }}>“{b.label}”</span>
              <span className="block text-xs" style={{ color: "var(--color-faint)" }}>standard: {show(b.default)}</span>
            </span>
            <input type="text" inputMode="decimal" value={raw[b.key] ?? ""}
              onChange={(e) => { if (/^\d*\.?\d*$/.test(e.target.value)) setRaw((r) => ({ ...r, [b.key]: e.target.value })); }}
              className="w-20 px-2 py-1.5 rounded-lg text-sm border text-right tabular-nums focus:outline-none focus:ring-2"
              style={{ background: "var(--color-surface-2)", borderColor: "transparent", color: "var(--color-ink)" }} />
          </label>
        ))}
      </div>
      {(error || problem) && <p role="alert" className="text-sm" style={{ color: "var(--color-danger)" }}>{error ?? problem}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy || !!problem}
          className="px-5 py-2.5 rounded-lg font-semibold text-sm disabled:opacity-40 transition-colors"
          style={{ background: "var(--color-action)", color: "var(--color-on-accent)" }}>
          {busy ? "Saving…" : "Save"}
        </button>
        {scale.customized && (
          <button type="button" onClick={() => void run(resetScoreAnchors)} disabled={busy}
            className="btn-quiet px-4 py-2.5 rounded-lg text-sm font-medium disabled:opacity-40" style={{ color: "var(--color-ink)" }}>
            Use the standard scale
          </button>
        )}
      </div>
    </form>
  );
}
