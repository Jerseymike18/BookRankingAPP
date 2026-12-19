"use client";

import { useState } from "react";
import { markDnf, unmarkDnf } from "@/lib/api";
import { offerUndo } from "@/lib/undo";
import { useReadOnly } from "@/lib/readonly-context";
import type { BookKind } from "@/lib/types";

/** Ask a to-read list to show a row again (after a DNF is undone). */
export const RESTORE_ROW_EVENT = "trl:restore-row";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const field = "px-2 py-1.5 rounded-lg text-sm focus:outline-none focus:ring-2";
const fieldStyle = { background: "var(--color-surface-2)", color: "var(--color-ink)", border: "1px solid var(--color-rule)" };

/**
 * DID NOT FINISH — on a To-Read card. Moves the book to the DNF shelf (/dnf):
 * it keeps its prediction, leaves To-Read and Up Next, and never counts as
 * read. Progress and reason are optional; the reason is private.
 */
export default function DnfButton({ kind, title, onDone }: { kind: BookKind; title: string; onDone: () => void }) {
  const ro = useReadOnly();
  const now = new Date();
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(String(now.getFullYear()));
  const [month, setMonth] = useState(String(now.getMonth() + 1));
  const [pct, setPct] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (ro) return null;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-xs px-3 py-1.5 rounded-lg transition-colors"
        style={{ background: "var(--color-surface-2)", color: "var(--color-muted)", border: "1px solid var(--color-rule)" }}
      >
        Didn&apos;t finish
      </button>
    );
  }

  const save = async () => {
    const y = Number(year);
    const p = pct.trim() === "" ? null : Number(pct);
    if (!Number.isInteger(y) || y < 1900 || y > 2100) return setError("Enter a year.");
    if (p != null && (!Number.isFinite(p) || p < 0 || p > 100)) return setError("Progress is 0–100%.");
    setSaving(true);
    setError(null);
    try {
      await markDnf(kind, title, {
        year: y, month: month ? Number(month) : null, progress_pct: p, reason: reason.trim() || null,
      });
      onDone();
      offerUndo(`Moved “${title}” to Did Not Finish`, async () => {
        await unmarkDnf(kind, title);
        window.dispatchEvent(new CustomEvent(RESTORE_ROW_EVENT, { detail: { title } }));
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
      setSaving(false);
    }
  };

  return (
    <div className="w-full rounded-xl p-3 space-y-2" style={{ background: "var(--color-surface-2)" }}>
      <p className="text-xs font-semibold" style={{ color: "var(--color-ink)" }}>Didn&apos;t finish</p>
      <div className="flex flex-wrap items-center gap-2">
        <select value={month} onChange={(e) => setMonth(e.target.value)} className={field} style={fieldStyle} aria-label="Month stopped">
          <option value="">Month</option>
          {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
        <input value={year} onChange={(e) => setYear(e.target.value)} inputMode="numeric" className={`${field} w-20`} style={fieldStyle} aria-label="Year stopped" />
        <label className="flex items-center gap-1 text-xs" style={{ color: "var(--color-muted)" }}>
          <input value={pct} onChange={(e) => setPct(e.target.value)} inputMode="numeric" placeholder="—" className={`${field} w-16`} style={fieldStyle} aria-label="How far you got, percent" />
          % read
        </label>
      </div>
      <textarea
        value={reason}
        onChange={(e) => setReason(e.target.value.slice(0, 2000))}
        rows={2}
        placeholder="Why you stopped (optional, only you can see this)"
        className={`${field} w-full resize-y`}
        style={fieldStyle}
        aria-label="Why you stopped"
      />
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="text-xs px-3 py-1.5 rounded-lg font-semibold disabled:opacity-40"
          style={{ background: "var(--color-action)", color: "var(--color-on-accent)" }}
        >
          {saving ? "Saving…" : "Move to Did Not Finish"}
        </button>
        <button
          type="button"
          onClick={() => { setOpen(false); setError(null); }}
          disabled={saving}
          className="text-xs px-3 py-1.5 rounded-lg"
          style={{ background: "var(--color-surface)", color: "var(--color-muted)", border: "1px solid var(--color-rule)" }}
        >
          Cancel
        </button>
        {error && <span className="text-xs" style={{ color: "var(--color-danger)" }} role="alert">{error}</span>}
      </div>
    </div>
  );
}
