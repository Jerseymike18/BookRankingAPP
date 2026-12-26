"use client";

import { useState } from "react";
import BookCover from "@/components/BookCover";
import QuickScores from "@/components/QuickScores";
import { addBook } from "@/lib/api";
import { useFmtScore } from "@/lib/use-appearance";
import { COMPONENT_CATEGORIES_BY_KIND } from "@/lib/component-schema";
import { missingCategories } from "@/lib/quick-rating";
import { ASKED_BOOKS, BOOK_SLOTS, type BookDraft, type RatedBook } from "@/lib/welcome-draft";
import { WB_COMPONENTS, genreHasWorldbuilding, useWorldbuildingGenres } from "@/lib/worldbuilding";
import BookPicker from "./BookPicker";
import { primaryStyle } from "./ui";

const CATEGORIES = COMPONENT_CATEGORIES_BY_KIND.fiction;
const REQUIRED = Object.values(CATEGORIES).flat().filter((c) => !(WB_COMPONENTS as readonly string[]).includes(c));

/** Setup, screen 2: rate a few known books, one score per category. Each is saved to the
 *  library as it's rated, with no date ("not sure when"). */
export default function RateStep({ genres, favGenres, rated, book, onBook, onRated, onImport, leaving }: {
  genres: string[];
  favGenres: string[];
  rated: RatedBook[];
  book: BookDraft | null;
  onBook: (b: BookDraft | null) => void;
  onRated: (b: RatedBook) => void;
  onImport: () => void;
  leaving: boolean;
}) {
  const wb = useWorldbuildingGenres();
  const fmt = useFmtScore();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [extra, setExtra] = useState(false);
  const slot = BOOK_SLOTS[rated.length];
  const enough = rated.length >= ASKED_BOOKS;
  const asking = !!slot && (!enough || extra || !!book);

  async function save() {
    if (!book || saving) return;
    const scores: Record<string, number> = {};
    for (const [c, raw] of Object.entries(book.scores)) {
      const v = parseFloat(raw);
      if (Number.isFinite(v)) scores[c] = Math.min(10, Math.max(0, v));
    }
    if (!genreHasWorldbuilding(book.genre, wb)) for (const c of WB_COMPONENTS) delete scores[c];
    const missing = missingCategories(CATEGORIES, REQUIRED, scores);
    if (missing.length) {
      setError(`Still to score: ${missing.join(", ")}.`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const r = await addBook({
        title: book.title, author: book.author, genre: book.genre, scores, words: book.words ?? undefined, read_month: null,
      });
      if (!r.ok) throw new Error(r.message || "Couldn’t save this book.");
      setExtra(false);
      onRated({ title: book.title, author: book.author, wa: r.standing?.wa ?? null });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t save this book.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {rated.length > 0 && (
        <ul className="rounded-xl overflow-hidden mb-4" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}>
          {rated.map((b, i) => (
            <li key={b.title} className="px-4 py-2.5 flex items-center gap-3" style={i ? { borderTop: "1px solid var(--color-rule)" } : undefined}>
              <BookCover title={b.title} author={b.author} className="w-8 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold truncate" style={{ color: "var(--color-ink)" }}>{b.title}</span>
                <span className="block text-xs" style={{ color: "var(--color-muted)" }}>In your library</span>
              </span>
              {b.wa != null && <span className="text-sm font-semibold tabular-nums" style={{ color: "var(--color-ink)" }}>{fmt(b.wa)}</span>}
            </li>
          ))}
        </ul>
      )}

      {asking ? (
        <section className="rounded-xl p-5 mb-4" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}>
          <h2 className="section-title" style={{ color: "var(--color-ink)" }}>{slot.ask}</h2>
          {!book ? (
            <>
              <p className="text-sm mt-1 mb-4" style={{ color: "var(--color-muted)" }}>
                {rated.length === 0
                  ? "Three books are enough to start: one you loved, one that was okay and one that let you down. The mix shows how you score."
                  : "Pick one you remember well enough to score."}
              </p>
              <BookPicker key={rated.length} favGenres={favGenres} used={rated.map((r) => r.title)} genres={genres}
                action="Rate this book" onPick={(b) => { setError(null); onBook({ ...b, scores: {} }); }} />
            </>
          ) : (
            <>
              <div className="flex items-center gap-3 mt-3 mb-4">
                <BookCover title={book.title} author={book.author} className="w-12 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="font-display font-semibold leading-tight" style={{ color: "var(--color-ink)" }}>{book.title}</p>
                  <p className="text-sm" style={{ color: "var(--color-muted)" }}>{book.author}</p>
                </div>
                <button type="button" disabled={saving} onClick={() => { setError(null); onBook(null); }}
                  className="text-sm font-medium px-2 py-2 disabled:opacity-40" style={{ color: "var(--color-sage)" }}>
                  Change
                </button>
              </div>
              <p className="text-sm mb-3" style={{ color: "var(--color-muted)" }}>One score from 0 to 10 for each.</p>
              <QuickScores categories={CATEGORIES} scores={book.scores} kind="fiction" genre={book.genre}
                onScores={(c) => onBook({ ...book, scores: { ...book.scores, ...c } })} />
              {error && <p role="alert" className="text-sm mt-4" style={{ color: "var(--color-danger)" }}>{error}</p>}
              <button type="button" onClick={() => void save()} disabled={saving}
                className="mt-5 px-5 py-2.5 rounded-xl font-semibold text-sm disabled:opacity-40" style={primaryStyle}>
                {saving ? "Saving…" : "Save rating"}
              </button>
            </>
          )}
        </section>
      ) : (
        <section className="rounded-xl p-5 mb-4" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}>
          <h2 className="section-title" style={{ color: "var(--color-ink)" }}>That&rsquo;s enough for a first prediction</h2>
          {slot && (
            <button type="button" onClick={() => setExtra(true)} className="mt-2 text-sm font-medium" style={{ color: "var(--color-sage)" }}>
              Rate one more to sharpen it
            </button>
          )}
        </section>
      )}

      {!book && (
        <p className="text-sm mb-4" style={{ color: "var(--color-muted)" }}>
          Already on Goodreads or StoryGraph?{" "}
          <button type="button" onClick={onImport} disabled={leaving} className="underline disabled:opacity-40" style={{ color: "var(--color-sage)" }}>
            Import your library instead
          </button>
        </p>
      )}
    </>
  );
}
