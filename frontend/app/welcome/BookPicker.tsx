"use client";

import { useState } from "react";
import BookCover from "@/components/BookCover";
import { suggestBooks } from "@/lib/starter-books";
import { inputClass, inputStyle, primaryStyle } from "./ui";

export type Picked = { title: string; author: string; genre: string; words: number | null };

/** Choose a book: tap a well-known one, or type any other. */
export default function BookPicker({ favGenres, used, genres, action, disabled = false, onPick }: {
  favGenres: string[];
  /** Titles not to offer again. */
  used: string[];
  /** Ask a typed book's genre from this list; left out, it isn't asked. */
  genres?: string[];
  action: string;
  disabled?: boolean;
  onPick: (b: Picked) => void;
}) {
  const [count, setCount] = useState(6);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [genre, setGenre] = useState("");
  const shown = suggestBooks(favGenres, used, count + 1);
  const chosen = genre || favGenres[0] || "";
  const ready = !!title.trim() && !!author.trim() && (!genres || !!chosen) && !disabled;

  return (
    <div>
      <ul className="grid gap-2 sm:grid-cols-2">
        {shown.slice(0, count).map((b) => (
          <li key={b.title}>
            <button type="button" disabled={disabled} onClick={() => onPick(b)}
              className="w-full h-full rounded-lg p-2 flex items-center gap-3 text-left disabled:opacity-40"
              style={{ background: "var(--color-surface-2)" }}>
              <BookCover title={b.title} author={b.author} className="w-9 shrink-0" />
              <span className="min-w-0">
                <span className="block text-sm font-semibold" style={{ color: "var(--color-ink)" }}>{b.title}</span>
                <span className="block text-xs truncate" style={{ color: "var(--color-muted)" }}>{b.author}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {shown.length > count && (
        <button type="button" onClick={() => setCount((c) => c + 6)} className="mt-3 text-sm font-medium"
          style={{ color: "var(--color-sage)" }}>
          Show more books
        </button>
      )}
      <form className="mt-5" onSubmit={(e) => {
        e.preventDefault();
        if (ready) onPick({ title: title.trim(), author: author.trim(), genre: genres ? chosen : "", words: null });
      }}>
        <h3 className="text-sm font-semibold mb-2" style={{ color: "var(--color-ink)" }}>Or type another</h3>
        <div className="grid gap-2 sm:grid-cols-2">
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" aria-label="Title"
            autoComplete="off" className={inputClass} style={inputStyle} />
          <input type="text" value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Author" aria-label="Author"
            autoComplete="off" className={inputClass} style={inputStyle} />
          {genres && (
            <select value={chosen} onChange={(e) => setGenre(e.target.value)} aria-label="Genre" className={inputClass} style={inputStyle}>
              <option value="" disabled>Genre</option>
              {[...genres].sort((a, b) => a.localeCompare(b)).map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          )}
          <button type="submit" disabled={!ready} className="px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-40"
            style={primaryStyle}>
            {action}
          </button>
        </div>
      </form>
    </div>
  );
}
