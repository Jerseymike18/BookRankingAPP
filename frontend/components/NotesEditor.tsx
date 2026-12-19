"use client";

import { useEffect, useState } from "react";
import { fetchNotes, saveNote } from "@/lib/api";
import type { BookKind } from "@/lib/types";

export const NOTE_MAX_CHARS = 10_000;

/**
 * NOTES — the reader's own words about the current read of a book, on the book
 * sheet. Private: only the signed-in reader's notes are ever fetched, and they
 * never appear on a public profile, the guest link or the showcase. An earlier
 * read's note moves into its history when a reread is logged (ReadHistory).
 */
export default function NotesEditor({ kind, title }: { kind: BookKind; title: string }) {
  const [saved, setSaved] = useState<string | null>(null);   // null = loading
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchNotes(kind, title)
      .then((n) => { if (live) { setSaved(n.note ?? ""); setText(n.note ?? ""); } })
      .catch(() => { if (live) { setSaved(""); setText(""); } });
    return () => { live = false; };
  }, [kind, title]);

  if (saved === null) return null;
  const dirty = text.trim() !== saved.trim();

  const save = async () => {
    setState("saving");
    setError(null);
    try {
      await saveNote(kind, title, text);
      setSaved(text.trim());
      setText(text.trim());
      setState("saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the note.");
      setState("error");
    }
  };

  return (
    <section className="detail-body px-4 py-4" style={{ background: "var(--color-surface)" }}>
      <div className="flex items-baseline justify-between gap-3 mb-1.5">
        <h3 className="text-xs font-semibold" style={{ color: "var(--color-muted)" }}>Notes</h3>
        <span className="text-[11px]" style={{ color: "var(--color-faint)" }}>Only you can see these</span>
      </div>
      <textarea
        value={text}
        onChange={(e) => { setText(e.target.value.slice(0, NOTE_MAX_CHARS)); setState("idle"); }}
        placeholder="What stayed with you, what didn't…"
        aria-label={`Notes on ${title}`}
        rows={Math.min(12, Math.max(3, text.split("\n").length + 1))}
        className="w-full px-3 py-2 rounded-lg text-sm focus:outline-none focus:ring-2 resize-y"
        style={{ background: "var(--color-surface-2)", color: "var(--color-ink)", fontFamily: "var(--font-body)" }}
      />
      <div className="flex items-center gap-3 mt-2 min-h-[2rem]">
        {dirty && (
          <>
            <button
              type="button"
              onClick={save}
              disabled={state === "saving"}
              className="px-3 py-1.5 rounded-lg text-sm font-semibold disabled:opacity-50"
              style={{ background: "var(--color-action)", color: "var(--color-on-accent)" }}
            >
              {state === "saving" ? "Saving…" : "Save note"}
            </button>
            <button
              type="button"
              onClick={() => { setText(saved); setState("idle"); setError(null); }}
              disabled={state === "saving"}
              className="btn-quiet px-3 py-1.5 rounded-lg text-sm"
              style={{ color: "var(--color-muted)" }}
            >
              Discard
            </button>
          </>
        )}
        {!dirty && state === "saved" && (
          <span className="text-xs" style={{ color: "var(--color-sage)" }} role="status">Saved</span>
        )}
        {error && <span className="text-xs" style={{ color: "var(--color-danger)" }} role="alert">{error}</span>}
      </div>
    </section>
  );
}
