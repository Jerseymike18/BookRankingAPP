"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { setReadingDates } from "@/lib/api";
import { dateSpanLabel, finishBounds, readingTimeLabel } from "@/lib/reading-pace";
import type { Book, BookKind } from "@/lib/types";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
  "September", "October", "November", "December"];
export const dateField = "px-2 py-1.5 rounded-lg text-sm focus:outline-none focus:ring-2";
export const dateFieldStyle = {
  background: "var(--color-surface-2)", color: "var(--color-ink)", border: "1px solid var(--color-rule)",
};

/**
 * The exact start and finish days of a book's latest read, on its sheet (own
 * library). New reads are dated automatically; this fills in or fixes any read.
 * The finish day must fall in the read's recorded month (or year), which the
 * date picker enforces and the server re-checks.
 */
export default function ReadingDatesEditor({ kind, book }: { kind: BookKind; book: Book }) {
  const router = useRouter();
  const [start, setStart] = useState(book.started_on ?? "");
  const [finish, setFinish] = useState(book.finished_on ?? "");
  const [saved, setSaved] = useState({ s: book.started_on ?? "", f: book.finished_on ?? "" });
  const [days, setDays] = useState<number | null>(book.reading_days ?? null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bounds = finishBounds(book.year_read, book.read_month);
  const span = dateSpanLabel(saved.s || null, saved.f || null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await setReadingDates(kind, book.title, start || null, finish || null);
      setSaved({ s: start, f: finish });
      setDays(r.reading_days);
      setEditing(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the dates.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="detail-body px-4 py-4" style={{ background: "var(--color-surface)" }}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-xs font-semibold" style={{ color: "var(--color-muted)" }}>Reading dates</h3>
        {!editing && (
          <button type="button" onClick={() => setEditing(true)} className="btn-quiet text-xs px-2 py-1 rounded-lg">
            {span ? "Edit" : "Add dates"}
          </button>
        )}
      </div>
      {!editing && (
        <p className="text-sm mt-1" style={{ color: span ? "var(--color-ink)" : "var(--color-faint)" }}>
          {span ? [span, readingTimeLabel(days)].filter(Boolean).join(" · ") : "When you started and finished — counts toward your reading pace."}
        </p>
      )}
      {editing && (
        <div className="mt-2 space-y-2">
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs" style={{ color: "var(--color-muted)" }}>
              Started
              <input type="date" value={start} max={finish || bounds.max} onChange={(e) => setStart(e.target.value)}
                className={`${dateField} block mt-1`} style={dateFieldStyle} />
            </label>
            <label className="text-xs" style={{ color: "var(--color-muted)" }}>
              Finished
              <input type="date" value={finish} min={start && bounds.min && start > bounds.min ? start : bounds.min}
                max={bounds.max} onChange={(e) => setFinish(e.target.value)}
                className={`${dateField} block mt-1`} style={dateFieldStyle} />
            </label>
          </div>
          {book.year_read != null && (
            <p className="text-[11px]" style={{ color: "var(--color-faint)" }}>
              Recorded as read in {book.read_month ? `${MONTHS[book.read_month - 1]} ` : ""}{book.year_read}, so it finished then.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={save} disabled={busy}
              className="text-xs px-3 py-1.5 rounded-lg font-semibold disabled:opacity-40"
              style={{ background: "var(--color-action)", color: "var(--color-on-accent)" }}>
              {busy ? "Saving…" : "Save dates"}
            </button>
            <button type="button" disabled={busy}
              onClick={() => { setStart(saved.s); setFinish(saved.f); setEditing(false); setError(null); }}
              className="btn-quiet text-xs px-3 py-1.5 rounded-lg" style={{ color: "var(--color-muted)" }}>
              Cancel
            </button>
            {(saved.s || saved.f) && (
              <button type="button" disabled={busy} onClick={() => { setStart(""); setFinish(""); }}
                className="btn-quiet text-xs px-3 py-1.5 rounded-lg" style={{ color: "var(--color-muted)" }}>
                Clear
              </button>
            )}
            {error && <span className="text-xs" style={{ color: "var(--color-danger)" }} role="alert">{error}</span>}
          </div>
        </div>
      )}
    </section>
  );
}
