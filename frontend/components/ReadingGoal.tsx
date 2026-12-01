"use client";

/**
 * READING GOAL card (Stats page, under the Reading panel). A books and/or words
 * target for this calendar year, with progress and pace (lib/reading-goal.ts).
 *
 * The goal lives on the reader's Supabase account (user_metadata.reading_goal,
 * like the welcome wizard's preferences), so it needs no table — and there is
 * nowhere to keep it on local dev or the read-only showcase, where the card
 * doesn't render.
 */

import { useEffect, useState } from "react";
import { createSupabaseBrowserClient, SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase/client";
import { useReadOnly } from "@/lib/readonly-context";
import { goalLines, parseGoal, type ReadingGoal, type YearTotals } from "@/lib/reading-goal";

const AUTH_CONFIGURED = !!SUPABASE_URL && !!SUPABASE_ANON_KEY;

const FIELD: React.CSSProperties = {
  background: "var(--color-surface-2)",
  border: "1px solid transparent",
  color: "var(--color-ink)",
};

/** year → books and words read that year (both tracks). */
export default function ReadingGoalCard({ totalsByYear }: { totalsByYear: Record<number, YearTotals> }) {
  const ro = useReadOnly();
  const [now] = useState(() => new Date());
  const year = now.getFullYear();
  const [goal, setGoal] = useState<ReadingGoal | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [books, setBooks] = useState("");
  const [words, setWords] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!AUTH_CONFIGURED || ro) return;
    let live = true;
    createSupabaseBrowserClient().auth.getUser().then(({ data }) => {
      if (!live) return;
      setGoal(parseGoal(data.user?.user_metadata?.reading_goal, year));
      setLoaded(true);
    });
    return () => { live = false; };
  }, [ro, year]);

  if (!AUTH_CONFIGURED || ro || !loaded) return null;

  const totals = totalsByYear[year] ?? { books: 0, words: 0 };
  const lines = goalLines(goal, totals, now);

  function startEdit() {
    setBooks(goal?.books ? String(goal.books) : "");
    setWords(goal?.words ? String(goal.words / 1000) : "");
    setError(null);
    setEditing(true);
  }

  async function save(next: ReadingGoal | null) {
    setSaving(true);
    setError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: err } = await supabase.auth.updateUser({ data: { reading_goal: next } });
      if (err) throw new Error(err.message);
      // The token carries user_metadata; refresh so the next request sees it.
      await supabase.auth.refreshSession();
      setGoal(next);
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t save your goal.");
    } finally {
      setSaving(false);
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const b = Math.round(Number(books));
    const w = Math.round(Number(words) * 1000);
    const next = { year, books: b > 0 ? b : null, words: w > 0 ? w : null };
    if (!next.books && !next.words) {
      setError("Enter a number of books, words, or both.");
      return;
    }
    save(next);
  }

  return (
    <section
      aria-label={`${year} reading goal`}
      className="mb-8 rounded-xl px-4 py-3"
      style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
    >
      <div className="flex items-center gap-3">
        <span className="flex-1 font-semibold text-sm" style={{ color: "var(--color-ink)", fontFamily: "var(--font-display)" }}>
          {year} goal
        </span>
        {!editing && (
          <button
            type="button"
            onClick={startEdit}
            className="btn-quiet text-xs px-2 py-1 rounded-lg"
            style={{ color: "var(--color-sage)" }}
          >
            {goal ? "Edit" : "Set a goal"}
          </button>
        )}
      </div>

      {!editing && lines.length === 0 && (
        <p className="text-xs mt-1" style={{ color: "var(--color-faint)" }}>
          {totals.books} {totals.books === 1 ? "book" : "books"} read so far this year.
        </p>
      )}

      {!editing && lines.map((l) => (
        <div key={l.unit} className="mt-2">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span style={{ color: "var(--color-ink)" }}>{l.summary}</span>
            {l.pace && <span className="text-xs" style={{ color: "var(--color-muted)" }}>{l.pace}</span>}
          </div>
          <div className="score-tile-meter mt-1.5" style={{ height: 6 }}>
            <span style={{ width: `${Math.round(l.fraction * 100)}%` }} />
          </div>
        </div>
      ))}

      {editing && (
        <form onSubmit={submit} className="mt-2 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--color-muted)" }}>
            Books
            <input
              type="number" inputMode="numeric" min={0} value={books}
              onChange={(e) => setBooks(e.target.value)}
              className="w-24 px-3 py-2 rounded-lg text-sm focus:outline-none focus:ring-2" style={FIELD}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--color-muted)" }}>
            Words (thousands)
            <input
              type="number" inputMode="numeric" min={0} value={words}
              onChange={(e) => setWords(e.target.value)}
              className="w-32 px-3 py-2 rounded-lg text-sm focus:outline-none focus:ring-2" style={FIELD}
            />
          </label>
          <button
            type="submit" disabled={saving}
            className="px-3 py-2 rounded-lg text-sm font-medium"
            style={{ background: "var(--color-sage)", color: "var(--color-on-accent)", opacity: saving ? 0.6 : 1 }}
          >
            {saving ? "Saving…" : "Save"}
          </button>
          <button
            type="button" onClick={() => setEditing(false)} disabled={saving}
            className="btn-quiet text-sm px-2 py-2 rounded-lg" style={{ color: "var(--color-muted)" }}
          >
            Cancel
          </button>
          {goal && (
            <button
              type="button" onClick={() => save(null)} disabled={saving}
              className="btn-quiet text-sm px-2 py-2 rounded-lg" style={{ color: "var(--color-muted)" }}
            >
              Remove goal
            </button>
          )}
        </form>
      )}
      {error && <p className="text-xs mt-2" style={{ color: "var(--color-danger)" }}>{error}</p>}
    </section>
  );
}
