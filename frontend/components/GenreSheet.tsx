"use client";

import { useEffect, useState } from "react";
import BottomSheet from "@/components/BottomSheet";
import Glyph from "@/components/Glyph";
import ScoreScale from "@/components/ScoreScale";
import {
  addGenre, deleteGenre, fetchWeights, renameGenre, resetWeights, setComponentWeights, setGenreWeights,
} from "@/lib/api";
import {
  editableCategories, fromScale, genreNameProblem, genreNames, isCustomized, scaleChanged,
  scaleEmpty, shares, suggestBase, toScale, type Scale,
} from "@/lib/genre-weights";
import { componentLabel } from "@/lib/format";
import { refreshWorldbuildingGenres } from "@/lib/worldbuilding";
import type { BookKind, EffectiveWeights, GenreWeights } from "@/lib/types";

/**
 * GENRE SHEET — create or edit one genre, from the Genres page or straight from a
 * book's genre field. A new genre starts like one the reader already has, so a
 * name is all it needs; every weight can then be moved on the same 0–10 scales
 * books are rated on. One Save covers the lot.
 */

const inputStyle: React.CSSProperties = {
  background: "var(--color-surface-2)",
  border: "1px solid transparent",
  color: "var(--color-ink)",
  fontFamily: "var(--font-body)",
};
const inputClass = "w-full px-3 py-2 rounded-lg text-sm border focus:outline-none focus:ring-2";

function Label({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="block text-xs font-semibold uppercase tracking-widest mb-1"
      style={{ color: "var(--color-muted)" }}>
      {children}
    </label>
  );
}

function Disclosure({ open, onToggle, children }: {
  open: boolean; onToggle: () => void; children: React.ReactNode;
}) {
  return (
    <button type="button" onClick={onToggle} aria-expanded={open}
      className="text-sm font-medium flex items-center gap-1 py-2" style={{ color: "var(--color-muted)" }}>
      <Glyph name={open ? "chevron-down" : "chevron-right"} size={13} strokeWidth={2.5} /> {children}
    </button>
  );
}

function Scales({ scale, stored, keys, label, onChange }: {
  scale: Scale;
  stored: Record<string, number>;
  keys: string[];
  label: (k: string) => string;
  onChange: (k: string, v: string) => void;
}) {
  const pct = shares(fromScale(scale, stored));
  return (
    <div className="space-y-4">
      {keys.map((k) => (
        <ScoreScale key={k} label={`${label(k)} · ${Math.round(pct[k] ?? 0)}%`} value={scale[k] ?? ""}
          onChange={(v) => onChange(k, v)} />
      ))}
    </div>
  );
}

type Draft = { cat: Scale; comps: Record<string, Scale> };
const draftOf = (g: GenreWeights): Draft => ({
  cat: toScale(g.category_weights.effective),
  comps: Object.fromEntries(g.categories.map((c) => [c.category, toScale(c.effective)])),
});

export default function GenreSheet({ kind, genre, data: given, onClose, onDone }: {
  kind: BookKind;
  /** The genre to edit; omit to create one. */
  genre?: string;
  /** The weights payload, when the page already has it. */
  data?: EffectiveWeights;
  onClose: () => void;
  /** After a change is saved: the genre's name now (null = deleted). */
  onDone: (name: string | null) => void;
}) {
  const [data, setData] = useState<EffectiveWeights | null>(given ?? null);
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    if (given) return;
    let live = true;
    fetchWeights(kind).then((d) => live && setData(d)).catch(() => live && setLoadError(true));
    return () => { live = false; };
  }, [given, kind]);

  return (
    <BottomSheet label={genre ? `Edit ${genre}` : "New genre"} onClose={onClose}>
      {data ? (
        <Editor kind={kind} data={data} genre={genre} onDone={onDone} />
      ) : (
        <p className="text-sm py-6" style={{ color: "var(--color-muted)" }}>
          {loadError ? "Couldn’t load your genres. Close this and try again." : "Loading…"}
        </p>
      )}
    </BottomSheet>
  );
}

function Editor({ kind, data, genre, onDone }: {
  kind: BookKind; data: EffectiveWeights; genre?: string; onDone: (name: string | null) => void;
}) {
  const names = genreNames(data);
  const editing = data.genres.find((g) => g.genre === genre) ?? null;
  const [name, setName] = useState(genre ?? "");
  // The genre a new one starts like: guessed from its name until the reader picks.
  const [picked, setPicked] = useState<string | null>(null);
  // With no match the reader chooses, rather than quietly getting the wrong one.
  const baseName = picked ?? suggestBase(name, names) ?? (names.length === 1 ? names[0] : "");
  const needsBase = !editing && !baseName;
  const base = editing ?? data.genres.find((g) => g.genre === baseName) ?? data.genres[0];
  // Moved scales, kept only for the genre they were moved on.
  const [moved, setMoved] = useState<{ on: string; draft: Draft } | null>(null);
  const start = draftOf(base);
  const draft = moved?.on === base.genre ? moved.draft : start;
  // Creating needs only a name, so the scales start folded away there.
  const [scales, setScales] = useState(!!genre);
  const [fine, setFine] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cats = editableCategories(base, data.categories);
  const canRename = !editing || editing.custom;
  const taken = names.filter((n) => n !== genre);
  const nameProblem = canRename ? genreNameProblem(name, taken) : null;
  const emptySplit = base.categories.find((c) => scaleEmpty(draft.comps[c.category]));
  const problem = nameProblem
    ?? (scaleEmpty(draft.cat) ? "At least one category has to count." : null)
    ?? (emptySplit ? `At least one part of ${emptySplit.category} has to count.` : null);
  const dirtyComps = base.categories.filter((c) =>
    scaleChanged(draft.comps[c.category], start.comps[c.category]));
  const dirtyCat = scaleChanged(draft.cat, start.cat);
  const cleanName = name.trim().replace(/\s+/g, " ");
  const renamed = !!editing && canRename && cleanName !== genre;
  const nothingToSave = !!editing && !renamed && !dirtyCat && dirtyComps.length === 0;

  const blocked = busy || needsBase || !!problem || nothingToSave;

  const weightsOf = (c: GenreWeights["categories"][number]) =>
    fromScale(draft.comps[c.category], c.effective);

  async function run(action: () => Promise<string | null>) {
    setBusy(true);
    setError(null);
    try {
      const result = await action();
      refreshWorldbuildingGenres();
      onDone(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  }

  const save = () => run(async () => {
    const catWeights = fromScale(draft.cat, base.category_weights.effective);
    if (!editing) {
      await addGenre(cleanName, catWeights, kind,
        Object.fromEntries(base.categories.map((c) => [c.category, weightsOf(c)])));
      return cleanName;
    }
    if (dirtyCat) await setGenreWeights(editing.genre, catWeights, kind);
    for (const c of dirtyComps) await setComponentWeights(editing.genre, c.category, weightsOf(c), kind);
    // Last, so every call above still names the genre as the server knows it.
    if (renamed) await renameGenre(editing.genre, cleanName, kind);
    return renamed ? cleanName : editing.genre;
  });

  const reset = () => run(async () => {
    await resetWeights({ genre: base.genre }, kind);
    return base.genre;
  });

  const remove = () => {
    if (!window.confirm(`Delete “${base.genre}”?`)) return;
    void run(async () => {
      await deleteGenre(base.genre, kind);
      return null;
    });
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!blocked) void save(); }}>
      <h2 className="text-2xl font-bold" style={{ color: "var(--color-ink)" }}>
        {editing ? editing.genre : "New genre"}
      </h2>
      <p className="text-sm mt-1 mb-5" style={{ color: "var(--color-muted)" }}>
        {editing
          ? "Saving re-ranks your library. Only you see the change."
          : "Name it, pick what it’s most like, and you’re done. Only you see it."}
      </p>

      {canRename && (
        <div className="mb-4">
          <Label htmlFor="genre-name">Name</Label>
          <input id="genre-name" type="text" value={name} maxLength={80} autoComplete="off"
            placeholder={kind === "nonfiction" ? "e.g. History" : "e.g. Cozy Mystery"}
            onChange={(e) => setName(e.target.value)} className={inputClass} style={inputStyle} />
          {name.trim() && nameProblem && (
            <p className="text-xs mt-1" style={{ color: "var(--color-danger)" }}>{nameProblem}</p>
          )}
          {renamed && !nameProblem && (
            <p className="text-xs mt-1" style={{ color: "var(--color-muted)" }}>Its books move to the new name.</p>
          )}
        </div>
      )}
      {!editing && (
        <div className="mb-5">
          <Label htmlFor="genre-base">Starts like</Label>
          <select id="genre-base" value={baseName} onChange={(e) => setPicked(e.target.value)}
            className={inputClass} style={inputStyle}>
            {needsBase && <option value="" disabled>Choose a genre</option>}
            {names.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>
      )}

      {!editing && !needsBase && <Disclosure open={scales} onToggle={() => setScales((o) => !o)}>Adjust what counts</Disclosure>}
      {scales && !needsBase && <section className="rating-category mb-3">
        <h3 className="text-sm font-semibold mb-0.5" style={{ color: "var(--color-ink)" }}>What counts most</h3>
        <p className="text-xs mb-4" style={{ color: "var(--color-muted)" }}>10 counts most, 0 doesn’t count.</p>
        <Scales scale={draft.cat} stored={base.category_weights.effective} keys={cats} label={(k) => k}
          onChange={(k, v) => setMoved({ on: base.genre, draft: { ...draft, cat: { ...draft.cat, [k]: v } } })} />
      </section>}

      {scales && !needsBase && <Disclosure open={fine} onToggle={() => setFine((f) => !f)}>Fine-tune each category</Disclosure>}
      {scales && fine && !needsBase && base.categories.filter((c) => cats.includes(c.category)).map((c) => (
        <section key={c.category} className="rating-category mb-3">
          <h3 className="text-sm font-semibold mb-3" style={{ color: "var(--color-ink)" }}>{c.category}</h3>
          <Scales scale={draft.comps[c.category]} stored={c.effective} keys={c.components}
            label={(k) => componentLabel(k, kind)}
            onChange={(k, v) => setMoved({ on: base.genre, draft: { ...draft,
              comps: { ...draft.comps, [c.category]: { ...draft.comps[c.category], [k]: v } } } })} />
        </section>
      ))}

      {(error || (problem && problem !== nameProblem)) && (
        <p role="alert" className="text-sm mt-3" style={{ color: "var(--color-danger)" }}>{error ?? problem}</p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="submit" disabled={blocked}
          className="px-5 py-2.5 rounded-lg font-semibold text-sm disabled:opacity-40 transition-colors"
          style={{ background: "var(--color-action)", color: "var(--color-on-accent)" }}>
          {busy ? "Saving…" : editing ? "Save" : "Create genre"}
        </button>
        {editing && isCustomized(editing) && (
          <button type="button" onClick={reset} disabled={busy}
            className="btn-quiet px-4 py-2.5 rounded-lg text-sm font-medium disabled:opacity-40"
            style={{ color: "var(--color-ink)" }}>
            Reset to default
          </button>
        )}
        {editing?.custom && (
          <button type="button" onClick={remove} disabled={busy}
            className="btn-quiet px-4 py-2.5 rounded-lg text-sm font-medium disabled:opacity-40"
            style={{ color: "var(--color-danger)" }}>
            Delete
          </button>
        )}
      </div>
    </form>
  );
}
