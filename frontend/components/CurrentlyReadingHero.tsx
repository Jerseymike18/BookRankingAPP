"use client";

import { useCoverTint } from "@/lib/cover-tint";
import { useEffect, useState } from "react";
import Link from "next/link";
import BookCover, { CoverScore } from "@/components/BookCover";
import { addCheckpoint, fetchCheckpoints } from "@/lib/api";
import { daysAgoLabel, latestCheckpoint, parseGutScore, parseProgress } from "@/lib/checkpoints";
import { seriesLabel } from "@/lib/format";
import { useReadOnly } from "@/lib/readonly-context";
import type { BookKind, ReadingCheckpoint, StatusSlot } from "@/lib/types";

/**
 * CURRENTLY READING — the book in your hands, leading the home page: a large
 * cover with its score, the served 80% range, how far in you are (your latest
 * mid-book check-in) and a one-tap check-in.
 *
 * Display only. WA, rank and the band are the server's (StatusSlot), never
 * recomputed; a check-in is the same display-only checkpoint the Reading page
 * logs, and it never changes a prediction. On read-only views (the showcase,
 * someone else's profile) the check-in parts are hidden: the checkpoints
 * endpoint would read and write the VIEWER's own journal.
 */
export default function CurrentlyReadingHero({
  slots,
}: {
  slots: { kind: BookKind; slot: StatusSlot }[];
}) {
  if (slots.length === 0) return null;
  return (
    <div className={`grid gap-3 mb-8 ${slots.length > 1 ? "lg:grid-cols-2" : ""}`}>
      {slots.map(({ kind, slot }) => (
        <HeroBook key={`${kind}:${slot.title}`} kind={kind} slot={slot} showKind={slots.length > 1} />
      ))}
    </div>
  );
}

const fieldStyle = {
  background: "var(--color-surface-2)",
  border: "1px solid var(--color-rule)",
  color: "var(--color-ink)",
};

function HeroBook({ kind, slot, showKind }: { kind: BookKind; slot: StatusSlot; showKind: boolean }) {
  const ro = useReadOnly();
  const [cps, setCps] = useState<ReadingCheckpoint[] | null>(null);
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState("");
  const [gut, setGut] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justLogged, setJustLogged] = useState(false);

  useEffect(() => {
    if (ro) return;
    let live = true;
    fetchCheckpoints(kind, slot.title)
      .then((r) => live && setCps(r))
      .catch(() => live && setCps([]));
    return () => { live = false; };
  }, [ro, kind, slot.title]);

  const last = cps ? latestCheckpoint(cps) : null;
  const tint = useCoverTint(slot.title, slot.author);
  const hasBand = slot.wa_low != null && slot.wa_high != null;

  async function logCheckIn() {
    const pct = parseProgress(progress);
    const score = parseGutScore(gut);
    if (pct == null) { setError("Progress is a whole number from 0 to 100."); return; }
    if (score == null) { setError("Gut score is a number from 0 to 10."); return; }
    setSaving(true);
    setError(null);
    try {
      const cp = await addCheckpoint({ kind, title: slot.title, progress_pct: pct, gut_score: score, note: null });
      setCps((prev) => [...(prev ?? []), cp]);
      setOpen(false);
      setProgress("");
      setGut("");
      setJustLogged(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  function startCheckIn() {
    // Start from where you were — most check-ins only move the progress.
    if (last) setProgress(String(last.progress_pct));
    setJustLogged(false);
    setOpen(true);
  }

  return (
    <section
      className="reading-hero row-enter"
      style={{
        background: tint
          ? `linear-gradient(135deg, color-mix(in srgb, ${tint} var(--tint-hero), var(--color-surface)), var(--color-surface) 75%)`
          : undefined,
      }}
      aria-label={`Currently reading: ${slot.title}`}
    >
      <div className="flex gap-4 sm:gap-5">
        {slot.wa != null ? (
          <CoverScore title={slot.title} author={slot.author} score={slot.wa.toFixed(2)} className="w-24 sm:w-28" />
        ) : (
          <BookCover title={slot.title} author={slot.author} className="w-24 sm:w-28" />
        )}
        <div className="min-w-0 flex-1">
          <p className="detail-kicker">
            Currently reading{showKind ? ` · ${kind === "nonfiction" ? "Nonfiction" : "Fiction"}` : ""}
          </p>
          <h2 className="font-display font-bold text-xl sm:text-2xl leading-tight line-clamp-2" style={{ color: "var(--color-ink)" }}>
            {slot.title}
          </h2>
          <p className="text-sm mt-1 truncate" style={{ color: "var(--color-muted)" }}>
            {slot.author}
            {slot.series ? ` · ${seriesLabel(slot.series, slot.series_number)}` : ""}
          </p>
          {slot.wa != null && (
            <p className="text-xs mt-2 tabular-nums" style={{ color: "var(--color-muted)" }}>
              {slot.has_prediction ? "Predicted" : "Current"} WA{" "}
              <strong style={{ color: "var(--color-ink)" }}>{slot.wa.toFixed(2)}</strong>
              {hasBand && <> · 80% range {slot.wa_low!.toFixed(2)}–{slot.wa_high!.toFixed(2)}</>}
            </p>
          )}

          {!ro && (
            <div className="mt-3">
              <div className="progress-track" aria-hidden="true">
                <div className="progress-fill" style={{ width: `${last?.progress_pct ?? 0}%` }} />
              </div>
              <p className="text-xs mt-1.5 tabular-nums" style={{ color: "var(--color-faint)" }}>
                {cps == null
                  ? " "
                  : last
                    ? `${last.progress_pct}% in · gut ${last.gut_score.toFixed(1)} · ${justLogged ? "logged just now" : `checked in ${daysAgoLabel(last.created_at)}`}`
                    : "No check-ins yet"}
              </p>
            </div>
          )}
        </div>
      </div>

      {!ro && open && (
        <div className="reading-hero-form">
          <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--color-muted)" }}>
            Progress %
            <input
              type="number" inputMode="numeric" min={0} max={100} step={1} autoFocus
              value={progress} onChange={(e) => setProgress(e.target.value)}
              className="w-24 px-2 py-1.5 rounded-lg text-sm focus:outline-none focus:ring-2"
              style={fieldStyle} placeholder="45"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--color-muted)" }}>
            Gut score /10
            <input
              type="number" inputMode="decimal" min={0} max={10} step={0.5}
              value={gut} onChange={(e) => setGut(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && logCheckIn()}
              className="w-24 px-2 py-1.5 rounded-lg text-sm focus:outline-none focus:ring-2"
              style={fieldStyle} placeholder={last ? last.gut_score.toFixed(1) : "7.5"}
            />
          </label>
          <div className="flex items-end gap-2">
            <button
              type="button" onClick={logCheckIn} disabled={saving}
              className="px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-40"
              style={{ background: "var(--color-sage)", color: "var(--color-on-accent)" }}
            >
              {saving ? "Saving…" : "Log"}
            </button>
            <button
              type="button" onClick={() => { setOpen(false); setError(null); }}
              className="px-3 py-2 rounded-lg text-sm"
              style={{ background: "var(--color-surface-2)", color: "var(--color-muted)" }}
            >
              Cancel
            </button>
          </div>
          {error && <p className="w-full text-xs" style={{ color: "var(--color-danger)" }}>{error}</p>}
        </div>
      )}

      <div className="flex items-center gap-2 mt-4">
        {!ro && !open && (
          <button
            type="button" onClick={startCheckIn}
            className="px-4 py-2 rounded-lg text-sm font-semibold"
            style={{ background: "var(--color-sage)", color: "var(--color-on-accent)" }}
          >
            Check in
          </button>
        )}
        <Link
          href={`/reading?type=${kind}`}
          className="px-3 py-2 rounded-lg text-sm font-semibold"
          style={{ background: "var(--color-surface-2)", color: "var(--color-sage)" }}
        >
          {ro ? "Details" : "All check-ins"}
        </Link>
      </div>
    </section>
  );
}
