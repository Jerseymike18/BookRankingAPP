"use client";

import { useState } from "react";
import { fetchWeights, resetWeights } from "@/lib/api";
import type { BookKind, EffectiveWeights, GenreWeights } from "@/lib/types";
import GenreSheet from "@/components/GenreSheet";
import Glyph from "@/components/Glyph";
import { genreNames, isCustomized, leanText } from "@/lib/genre-weights";

/** The genre list: the reader's own first, then the built-in ones. A row opens
 *  components/GenreSheet, which does all the creating and editing. */
export default function WeightsClient({ initial, kind }: { initial: EffectiveWeights; kind: BookKind }) {
  const [data, setData] = useState(initial);
  // undefined = closed, null = a new genre, else the genre being edited.
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function refetch() {
    try {
      setData(await fetchWeights(kind));
    } catch {
      setError("Saved, but the list couldn’t refresh. Reload the page.");
    }
  }

  async function resetAll() {
    if (!window.confirm("Reset every built-in genre to its default weights? Your own genres stay.")) return;
    setBusy(true);
    setError(null);
    try {
      await resetWeights(undefined, kind);
      setNotice("Built-in genres are back to their defaults.");
      await refetch();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  const q = query.trim().toLowerCase();
  const shown = data.genres.filter((g) => g.genre.toLowerCase().includes(q));
  const own = shown.filter((g) => g.custom);
  const builtIn = shown.filter((g) => !g.custom);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => { setNotice(null); setError(null); setOpen(null); }}
          className="px-4 py-2 rounded-lg text-sm font-semibold transition-colors inline-flex items-center gap-1.5"
          style={{ background: "var(--color-action)", color: "var(--color-on-accent)" }}>
          <Glyph name="plus" size={13} strokeWidth={2.5} /> New genre
        </button>
        {data.genres.length > 8 && (
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a genre" aria-label="Find a genre"
            className="flex-1 min-w-40 max-w-xs px-3 py-2 rounded-lg text-sm border focus:outline-none focus:ring-2"
            style={{ background: "var(--color-surface-2)", borderColor: "transparent", color: "var(--color-ink)" }} />
        )}
      </div>

      <div aria-live="polite">
        {error && <p className="text-sm mb-4" style={{ color: "var(--color-danger)" }}>{error}</p>}
        {notice && !error && <p className="text-sm mb-4" style={{ color: "var(--color-sage)" }}>{notice}</p>}
      </div>

      <GenreList title="Yours" genres={own} onOpen={setOpen} />
      <GenreList title="Built in" genres={builtIn} onOpen={setOpen} />
      {shown.length === 0 && (
        <p className="text-sm py-8 text-center" style={{ color: "var(--color-muted)" }}>
          No genre matches “{query}”.
        </p>
      )}

      {data.genres.some(isCustomized) && (
        <button type="button" onClick={resetAll} disabled={busy}
          className="btn-quiet px-3 py-2 rounded-lg text-sm font-medium disabled:opacity-40"
          style={{ color: "var(--color-ink)" }}>
          {busy ? "Resetting…" : "Reset built-in genres"}
        </button>
      )}

      {open !== undefined && (
        <GenreSheet kind={kind} data={data} genre={open ?? undefined}
          onClose={() => setOpen(undefined)}
          onDone={(name) => {
            setNotice(name === null ? `Deleted “${open}”.`
              : genreNames(data).includes(name) ? `Saved “${name}”.`
              : open ? `Renamed to “${name}”.` : `Added “${name}”. It’s ready to use on any book.`);
            setOpen(undefined);
            setQuery("");
            void refetch();
          }} />
      )}
    </div>
  );
}

function GenreList({ title, genres, onOpen }: {
  title: string; genres: GenreWeights[]; onOpen: (genre: string) => void;
}) {
  if (genres.length === 0) return null;
  return (
    <section className="mb-6">
      <h2 className="text-xs font-semibold uppercase tracking-widest mb-2" style={{ color: "var(--color-muted)" }}>
        {title}
      </h2>
      <ul className="rounded-xl overflow-hidden"
        style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}>
        {genres.map((g, i) => (
          <li key={g.genre} style={i > 0 ? { borderTop: "1px solid var(--color-rule)" } : undefined}>
            <button type="button" onClick={() => onOpen(g.genre)}
              className="w-full px-4 py-3 flex items-center gap-3 text-left" style={{ minHeight: "3.25rem" }}>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold truncate" style={{ color: "var(--color-ink)" }}>{g.genre}</span>
                <span className="block text-xs mt-0.5" style={{ color: "var(--color-muted)" }}>
                  {leanText(g)}{isCustomized(g) ? " · changed by you" : ""}
                </span>
              </span>
              <span className="shrink-0" style={{ color: "var(--color-faint)" }}>
                <Glyph name="chevron-right" size={14} strokeWidth={2.25} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
