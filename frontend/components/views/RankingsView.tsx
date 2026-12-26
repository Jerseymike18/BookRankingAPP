"use client";

import { OptionalCard, useCards } from "@/components/PageCards";

import ShareLinkButton from "@/components/ShareLinkButton";
import { sharePath } from "@/lib/api";
import { finishBounds, readingTimeLabel } from "@/lib/reading-pace";
import { readIn, readYears } from "@/lib/reads";
import { offerUndo } from "@/lib/undo";
import { genreChipLabel, genreRankIndex } from "@/lib/rank-breakdowns";
import { useFmtScore, useSetting } from "@/lib/use-appearance";
import { setSetting } from "@/lib/appearance";
import { rateScoreCategory, showScoreCategory, useWorldbuildingGenres } from "@/lib/worldbuilding";
import { useRatingRepredict } from "@/lib/use-rating-repredict";
import ScoreScale from "@/components/ScoreScale";
import GenreSheet from "@/components/GenreSheet";
import EmptyState from "@/components/EmptyState";
import { CoverTintWash } from "@/lib/cover-tint";
import { CoverScore, TierTag } from "@/components/BookCover";
import BookDetailSheet, { LibraryBookSheet, type RelatedBook, type SheetBook } from "@/components/BookDetailSheet";
import { Podium } from "@/components/Podium";
import RankingFilters, { useRankingFilters } from "@/components/RankingFilters";
import { matchesFilters } from "@/lib/bookshelves";
import React, { useState, useMemo, useCallback, useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { editRating, deleteBook, restoreBook, logReread, fetchValidGenres, updateBookMetadata, setReadingDates, setBookPages, previewBookStanding, type BookStanding } from "@/lib/api";
import type { BookMetadataPayload } from "@/lib/api";
import type { BooksResponse, Book, CategoryComponents, BookKind, CombinedRankRow, TiersResponse } from "@/lib/types";
import { pagesLabel, seriesLabel, componentLabel, standingText } from "@/lib/format";
import { useReadOnly } from "@/lib/readonly-context";
import { useSortable } from "@/components/SortableTable";
import SortPicker, { type SortCategory, type SortOption } from "@/components/SortPicker";
import { COMPONENT_CATEGORIES_BY_KIND } from "@/lib/component-schema";
import type { ColDef } from "@/components/SortableTable";
import { type TypeScope } from "@/lib/scope";
import RankingTable from "@/components/RankingTable";
import { ViewModeButtons, KindTitle, YearBars } from "@/components/Switches";
import { ProgressBar } from "@/components/ProgressBar";
import { useRowLimit, ShowMoreBar } from "@/components/ShowMore";
import { tierBadgeFill, positionsInGroups, buildTierIndex, tierSpineClass, tierCircleStyle, tierNoticeStyle, tierButtonStyle, type TierIndex, type TierPos } from "@/lib/tier-tint";

/* ── Helpers ──────────────────────────────────────────────────────────── */

function spineClass(wa: number): string {
  if (wa >= 9.5) return "spine-sp";
  if (wa >= 8.5) return "spine-s";
  if (wa >= 7.5) return "spine-a";
  if (wa >= 6.5) return "spine-b";
  if (wa >= 5.5) return "spine-c";
  if (wa >= 4.5) return "spine-d";
  return "spine-f";
}

/* Ranking rows stay plain (tier shown by the left spine); the WA badge carries
   the tier colour, shaded by the book's position inside its tier — deepest for
   the tier's best book (stable under any column sort). */

/** The server tier payloads this view bands rows by (same shape the Tier List takes). */
export type RankingsTiers = {
  fiction: { allData: TiersResponse; byYear: Record<number, TiersResponse> };
  nonfiction: { allData: TiersResponse };
};
/** One track's lookups: the all-years cohort plus one per year read. */
type TrackTierIndex = { all: TierIndex; byYear: Record<string, TierIndex> };

/** A missing/null score renders as an empty box, not 0, so the edit form can
 * distinguish "no value yet" from a real 0. */
function flattenComponentsToStrings(components: CategoryComponents): Record<string, string> {
  const flat: Record<string, string> = {};
  for (const comps of Object.values(components)) {
    for (const [comp, val] of Object.entries(comps)) {
      flat[comp] = val != null ? String(val) : "";
    }
  }
  return flat;
}

/* ── Editable score grid ─────────────────────────────────────────────── */

const inputStyle: React.CSSProperties = {
  background: "var(--color-surface-2)",
  border: "1px solid transparent",
  color: "var(--color-ink)",
  fontFamily: "var(--font-body)",
};

/* Raw string state so a score can go empty without snapping back to 0; empty
 * means "leave this component's stored value unchanged" (see handleSave). */
function clampScoreInput(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === "") return raw;
  const v = parseFloat(trimmed);
  if (isNaN(v)) return raw;
  const clamped = Math.min(10, Math.max(0, v));
  return clamped === v ? raw : String(clamped);
}

/** Only fields with a real, parseable value are included — empty/unparseable
 * boxes are omitted so change_rating()/change_nonfiction_rating() leave them
 * unchanged rather than overwriting with 0. */
function buildChangedScores(raw: Record<string, string>): Record<string, number> {
  const payload: Record<string, number> = {};
  for (const [comp, str] of Object.entries(raw)) {
    const trimmed = str.trim();
    if (trimmed === "") continue;
    const v = parseFloat(trimmed);
    if (isNaN(v)) continue;
    payload[comp] = Math.min(10, Math.max(0, v));
  }
  return payload;
}

function ScoreGrid({
  components,
  categoryOrder,
  scores,
  onChange,
  kind,
  genre,
  readOnly = false,
}: {
  components: CategoryComponents;
  categoryOrder: string[];
  scores: Record<string, string>;
  onChange: (comp: string, val: string) => void;
  kind: BookKind;
  /** The book's genre: one without worldbuilding neither shows nor rates it. */
  genre: string;
  /** Show the scales without letting them move (public profile, showcase). */
  readOnly?: boolean;
}) {
  const wb = useWorldbuildingGenres();
  return (
    <div className="space-y-5">
      {categoryOrder.map((cat) => {
        const comps = components[cat];
        if (!comps) return null;
        if (!(readOnly ? showScoreCategory(cat, genre, wb, comps, kind) : rateScoreCategory(cat, genre, wb, kind))) {
          return null;
        }
        return (
          <div key={cat}>
            <p
              className="text-xs font-semibold uppercase tracking-widest mb-2"
              style={{ color: "var(--color-muted)" }}
            >
              {cat}
            </p>
            <div
              className="grid gap-x-6 gap-y-3"
              style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(15rem, 100%), 1fr))" }}
            >
              {/* Same tap-or-drag scales as Add a Book. */}
              {Object.keys(comps).map((comp) => (
                <ScoreScale
                  key={comp}
                  label={componentLabel(comp, kind)}
                  value={scores[comp] ?? ""}
                  onChange={(raw) => onChange(comp, clampScoreInput(raw))}
                  readOnly={readOnly}
                />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ── Editable metadata form ──────────────────────────────────────────────
   Mirrors the score grid's raw-string / omit-unchanged discipline: numeric
   boxes (words, year read, series #) hold raw strings so they can go empty,
   and a blank field means "leave the stored value as-is" (see buildMetaPayload).
   Genre is a dropdown constrained to the valid genres so a typo can't be sent;
   title is editable but flagged as a rename. ─────────────────────────────── */

type MetaForm = {
  title: string;
  author: string;
  genre: string;
  series: string;
  series_number: string;
  words: string;
  /** Saved through setBookPages (its own table), not the metadata payload. */
  pages: string;
  year_read: string;
  /** Exact days of the latest read (YYYY-MM-DD; blank = none). Saved through
   *  setReadingDates, not the metadata payload — see handleSaveMeta. */
  started_on: string;
  finished_on: string;
};

function metaFormFromBook(book: Book): MetaForm {
  return {
    title: book.title,
    author: book.author ?? "",
    genre: book.genre ?? "",
    series: book.series ?? "",
    series_number: book.series_number != null ? String(book.series_number) : "",
    words: book.words != null ? String(book.words) : "",
    pages: book.pages != null ? String(book.pages) : "",
    year_read: book.year_read != null ? String(book.year_read) : "",
    started_on: book.started_on ?? "",
    finished_on: book.finished_on ?? "",
  };
}

/** The reading dates to save, or null when the form leaves them as stored.
 *  Unlike the other fields a blank date is meaningful (it clears the day). */
function datesChange(book: Book, form: MetaForm): { s: string | null; f: string | null } | null {
  if (form.started_on === (book.started_on ?? "") && form.finished_on === (book.finished_on ?? "")) return null;
  return { s: form.started_on || null, f: form.finished_on || null };
}

/** The page count to save (null = clear), or undefined when unchanged. */
function pagesChange(book: Book, form: MetaForm): number | null | undefined {
  const p = form.pages.trim();
  if (p === (book.pages != null ? String(book.pages) : "")) return undefined;
  return p === "" ? null : Number(p);
}

const NUM_INPUT_RE = /^\d*\.?\d*$/;

/** Build a partial metadata payload holding only fields the user actually
 * changed. Blank/empty inputs are omitted (leave-as-is); numeric fields are
 * parsed and only sent when they differ from the stored value. `title` is
 * included only on a real rename. */
function buildMetaPayload(book: Book, form: MetaForm): BookMetadataPayload {
  const payload: BookMetadataPayload = {};

  const t = form.title.trim();
  if (t && t !== book.title) payload.title = t;

  const a = form.author.trim();
  if (a && a !== (book.author ?? "")) payload.author = a;

  if (form.genre && form.genre !== book.genre) payload.genre = form.genre;

  const s = form.series.trim();
  if (s && s !== (book.series ?? "")) payload.series = s;

  const sn = form.series_number.trim();
  if (sn !== "") {
    const v = parseFloat(sn);
    if (!isNaN(v) && v !== book.series_number) payload.series_number = v;
  }

  const w = form.words.trim();
  if (w !== "") {
    const v = parseInt(w, 10);
    if (!isNaN(v) && v !== book.words) payload.words = v;
  }

  const y = form.year_read.trim();
  if (y !== "") {
    const v = parseInt(y, 10);
    if (!isNaN(v) && v !== book.year_read) payload.year_read = v;
  }

  return payload;
}

function MetaField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="block text-xs mb-1" style={{ color: "var(--color-muted)" }}>
        {label}
      </label>
      {children}
    </div>
  );
}

function MetadataForm({
  form,
  kind,
  validGenres,
  onChange,
  renameWarning,
  readMonth,
}: {
  form: MetaForm;
  kind: BookKind;
  validGenres: string[];
  onChange: (field: keyof MetaForm, val: string) => void;
  renameWarning: boolean;
  /** The read's recorded month: the finish day must fall in it. */
  readMonth?: number | null;
}) {
  // Always include the current genre in the option list, even if it isn't in
  // the valid set yet (e.g. a legacy value), so the select renders correctly.
  const [newGenre, setNewGenre] = useState(false);
  const genreOptions = useMemo(() => {
    const set = new Set(validGenres);
    if (form.genre) set.add(form.genre);
    return Array.from(set).sort();
  }, [validGenres, form.genre]);

  // The finish day must fall in the read's year (and month, when recorded).
  const yr = parseInt(form.year_read, 10);
  const bounds = finishBounds(Number.isNaN(yr) ? null : yr, readMonth);

  const num = (field: keyof MetaForm) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (raw === "" || NUM_INPUT_RE.test(raw)) onChange(field, raw);
  };

  return (
    <div
      className="grid gap-3"
      style={{ gridTemplateColumns: "repeat(auto-fill, minmax(11rem, 1fr))" }}
    >
      <MetaField label="Title (rename)">
        <input
          type="text"
          value={form.title}
          onChange={(e) => onChange("title", e.target.value)}
          className="w-full px-2 py-1.5 rounded-lg text-sm border focus:outline-none focus:ring-2"
          style={inputStyle}
        />
        {renameWarning && (
          <p className="text-xs mt-1" style={{ color: "var(--color-spine-c)" }}>
            Renames the book everywhere (queue, TBR &amp; delta log follow).
          </p>
        )}
      </MetaField>

      <MetaField label="Author">
        <input
          type="text"
          value={form.author}
          onChange={(e) => onChange("author", e.target.value)}
          className="w-full px-2 py-1.5 rounded-lg text-sm border focus:outline-none focus:ring-2"
          style={inputStyle}
        />
      </MetaField>

      <MetaField label="Genre">
        <select
          value={form.genre}
          onChange={(e) => onChange("genre", e.target.value)}
          className="w-full px-2 py-1.5 rounded-lg text-sm border focus:outline-none focus:ring-2"
          style={inputStyle}
        >
          {!form.genre && <option value="">— choose —</option>}
          {genreOptions.map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>
        <button type="button" onClick={() => setNewGenre(true)}
          className="text-xs font-medium underline underline-offset-2 mt-1 py-1"
          style={{ color: "var(--color-sage)" }}>
          New genre
        </button>
        {newGenre && (
          <GenreSheet kind={kind} onClose={() => setNewGenre(false)}
            onDone={(name) => { setNewGenre(false); if (name) onChange("genre", name); }} />
        )}
      </MetaField>

      <MetaField label="Series">
        <input
          type="text"
          value={form.series}
          onChange={(e) => onChange("series", e.target.value)}
          className="w-full px-2 py-1.5 rounded-lg text-sm border focus:outline-none focus:ring-2"
          style={inputStyle}
        />
      </MetaField>

      <MetaField label="Series #">
        <input
          type="text"
          inputMode="decimal"
          value={form.series_number}
          onChange={num("series_number")}
          className="w-full px-2 py-1.5 rounded-lg text-sm border focus:outline-none focus:ring-2"
          style={inputStyle}
        />
      </MetaField>

      <MetaField label="Words">
        <input
          type="text"
          inputMode="numeric"
          value={form.words}
          onChange={num("words")}
          className="w-full px-2 py-1.5 rounded-lg text-sm border focus:outline-none focus:ring-2"
          style={inputStyle}
        />
      </MetaField>

      <MetaField label="Pages">
        <input
          type="text"
          inputMode="numeric"
          value={form.pages}
          onChange={num("pages")}
          className="w-full px-2 py-1.5 rounded-lg text-sm border focus:outline-none focus:ring-2"
          style={inputStyle}
        />
      </MetaField>

      <MetaField label="Year read">
        <input
          type="text"
          inputMode="numeric"
          value={form.year_read}
          onChange={num("year_read")}
          className="w-full px-2 py-1.5 rounded-lg text-sm border focus:outline-none focus:ring-2"
          style={inputStyle}
        />
      </MetaField>

      <MetaField label="Started">
        <input
          type="date"
          value={form.started_on}
          max={form.finished_on || bounds.max}
          onChange={(e) => onChange("started_on", e.target.value)}
          className="w-full px-2 py-1.5 rounded-lg text-sm border focus:outline-none focus:ring-2"
          style={inputStyle}
        />
      </MetaField>

      <MetaField label="Finished">
        <input
          type="date"
          value={form.finished_on}
          min={form.started_on && bounds.min && form.started_on > bounds.min ? form.started_on : bounds.min}
          max={bounds.max}
          onChange={(e) => onChange("finished_on", e.target.value)}
          className="w-full px-2 py-1.5 rounded-lg text-sm border focus:outline-none focus:ring-2"
          style={inputStyle}
        />
      </MetaField>
    </div>
  );
}

/* ── Expanded book panel ─────────────────────────────────────────────── */

type CardMode = "view" | "edit-meta" | "confirm-delete" | "reread";

function BookExpandedPanel({
  book,
  categoryOrder,
  kind,
  onRefresh,
  refreshing,
  onClose,
  currentTier = null,
}: {
  book: Book;
  categoryOrder: string[];
  kind: BookKind;
  onRefresh: () => void;
  /** True while the post-save refetch is still in flight (see onRefresh). */
  refreshing: boolean;
  onClose: () => void;
  /** The book's tier + slot as the Tier List has it (tints the solid buttons). */
  currentTier?: TierPos | null;
}) {
  const ro = useReadOnly();
  const fmt = useFmtScore();
  const [mode, setMode] = useState<CardMode>("view");
  // The scales show the book's scores and ARE the editor: moving one makes the
  // card "dirty", which brings up the live preview and Save / Reset.
  const [scores, setScores] = useState<Record<string, string>>(() => flattenComponentsToStrings(book.components));
  const [metaForm, setMetaForm] = useState<MetaForm>(() => metaFormFromBook(book));
  const [validGenres, setValidGenres] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  // A changed rating re-predicts To-Read books in the background (fiction).
  const { note: repredictNote, follow: followRepredict } = useRatingRepredict();
  // While editing scores: the server's preview of the book with these edits
  // (WA, rank, tier — its saved row left out of the comparison), which also
  // colours the "Saved" notice. Blank boxes mean "leave unchanged", so the
  // preview overlays the edits on the book's current scores, as the save does.
  const [preview, setPreview] = useState<BookStanding | null>(null);
  const [savedStanding, setSavedStanding] = useState<BookStanding | null>(null);
  const editedScores = useMemo(() => {
    const current: Record<string, number> = {};
    for (const comps of Object.values(book.components)) {
      for (const [c, v] of Object.entries(comps)) if (v != null) current[c] = v;
    }
    return { ...current, ...buildChangedScores(scores) };
  }, [book.components, scores]);
  // What was just saved: until the refreshed book arrives, these scores count
  // as stored, so the Save bar doesn't flash back up.
  const [justSaved, setJustSaved] = useState<string | null>(null);
  // Which scores differ from what's stored (a blank one means "unchanged").
  const dirty = useMemo(() => {
    if (justSaved === JSON.stringify(scores)) return false;
    const stored: Record<string, number | null> = {};
    for (const comps of Object.values(book.components)) Object.assign(stored, comps);
    return Object.entries(buildChangedScores(scores)).some(([c, v]) => stored[c] !== v);
  }, [book.components, scores, justSaved]);
  useEffect(() => {
    if (!dirty) return;
    const ctl = new AbortController();
    const t = setTimeout(() => {
      previewBookStanding(kind, book.genre, editedScores, ctl.signal, book.title)
        .then((p) => { if (!ctl.signal.aborted) setPreview(p); })
        .catch(() => { /* best-effort preview */ });
    }, 300);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [dirty, kind, book.genre, book.title, editedScores]);

  // Load the valid-genre list once we enter metadata editing, so the genre
  // dropdown is constrained to real genres (a typo can't be submitted).
  useEffect(() => {
    if (mode !== "edit-meta" || validGenres.length > 0) return;
    let cancelled = false;
    fetchValidGenres(kind)
      .then((g) => { if (!cancelled) setValidGenres(g); })
      .catch(() => { /* dropdown still shows the current genre; non-fatal */ });
    return () => { cancelled = true; };
  }, [mode, validGenres.length, kind]);

  function enterEditMeta() {
    setMetaForm(metaFormFromBook(book));
    setMode("edit-meta");
    setActionError(null);
    setSaveSuccess(false);
  }

  function cancelEdit() {
    setMode("view");
    setActionError(null);
  }

  async function handleSaveMeta() {
    setSavedStanding(null);
    const payload = buildMetaPayload(book, metaForm);
    const dates = datesChange(book, metaForm);
    const pages = pagesChange(book, metaForm);
    if (Object.keys(payload).length === 0 && !dates && pages === undefined) {
      setActionError("No changes to save.");
      return;
    }
    setSaving(true);
    setActionError(null);
    try {
      // Metadata first, so a new title / year is in place when the dates are
      // checked against the read's year and month.
      if (Object.keys(payload).length) await updateBookMetadata(book.title, payload, kind);
      if (dates) await setReadingDates(kind, payload.title ?? book.title, dates.s, dates.f);
      if (pages !== undefined) await setBookPages(kind, payload.title ?? book.title, pages);
      setSaveSuccess(true);
      setMode("view");
      onRefresh();
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : "Could not save metadata.");
    } finally {
      setSaving(false);
    }
  }

  async function handleSave() {
    // Empty boxes mean "leave unchanged" — only send fields with a real value.
    const payload = buildChangedScores(scores);
    if (Object.keys(payload).length === 0) {
      setActionError("No changes to save — enter a value in at least one field.");
      return;
    }
    setSaving(true);
    setActionError(null);
    try {
      const saved = await editRating(book.title, payload, kind);
      void followRepredict(saved.repredict);
      setJustSaved(JSON.stringify(scores));
      setSavedStanding(preview);
      setSaveSuccess(true);
      setMode("view");
      onRefresh();
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : "Could not save changes.");
    } finally {
      setSaving(false);
    }
  }

  // ── Reread: a fresh rating of the whole book, starting from the current one.
  const now = new Date();
  const [rereadScores, setRereadScores] = useState<Record<string, string>>({});
  const [rereadYear, setRereadYear] = useState(String(now.getFullYear()));
  const [rereadMonth, setRereadMonth] = useState(String(now.getMonth() + 1));
  function enterReread() {
    setRereadScores(flattenComponentsToStrings(book.components));
    setRereadYear(String(new Date().getFullYear()));
    setRereadMonth(String(new Date().getMonth() + 1));
    setMode("reread");
    setActionError(null);
    setSaveSuccess(false);
  }
  async function handleReread() {
    const year = parseInt(rereadYear, 10);
    const month = rereadMonth.trim() ? parseInt(rereadMonth, 10) : null;
    if (!Number.isFinite(year) || year < 1900 || year > 2100) {
      setActionError("Enter the year you finished the reread.");
      return;
    }
    if (month != null && !(month >= 1 && month <= 12)) {
      setActionError("Month must be 1–12, or blank.");
      return;
    }
    setSaving(true);
    setActionError(null);
    try {
      const handle = await logReread(kind, book.title, buildChangedScores(rereadScores), year, month);
      void followRepredict(handle);
      setSavedStanding(null);
      setSaveSuccess(true);
      setMode("view");
      onRefresh();
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : "Could not log the reread.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    setActionError(null);
    try {
      const { restore } = await deleteBook(book.title, kind);
      onRefresh();
      onClose();
      if (restore) offerUndo(`Deleted “${book.title}”`, () => restoreBook(restore, kind));
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : "Could not delete book.");
      setDeleting(false);
      setMode("view");
    }
  }

  return (
    <div
      className="px-5 py-4"
      style={{ borderTop: "1px solid var(--color-rule)", background: "var(--color-surface-2)" }}
    >
      {/* ── Confirm-delete panel ── */}
      {mode === "confirm-delete" && (
        <div
          className="rounded-xl p-4 mb-4"
          style={{ background: "var(--color-danger-bg)", border: "1px solid var(--color-danger-border)" }}
        >
          <p className="text-sm font-semibold mb-1" style={{ color: "var(--color-danger)" }}>
            Delete &ldquo;{book.title}&rdquo;?
          </p>
          <p className="text-sm mb-4" style={{ color: "var(--color-danger)" }}>
            This removes it from your library and all stats and rankings. You can undo it for a few seconds afterwards.
          </p>
          <div className="flex gap-3">
            <button
              onClick={handleDelete}
              disabled={deleting}
              className="px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-40 transition-colors"
              style={{ background: "var(--color-danger)", color: "var(--color-on-accent)" }}
            >
              {deleting ? "Deleting…" : "Yes, delete"}
            </button>
            <button
              onClick={() => { setMode("view"); setActionError(null); }}
              disabled={deleting}
              className="px-4 py-2 rounded-lg text-sm font-semibold transition-colors"
              style={{
                background: "var(--color-surface-2)",
                color: "var(--color-muted)",
                border: "1px solid var(--color-rule)",
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* ── Error banner ── */}
      {actionError && (
        <div
          className="rounded-lg px-4 py-3 text-sm mb-4"
          style={{ background: "var(--color-danger-bg)", color: "var(--color-danger)", border: "1px solid var(--color-danger-border)" }}
        >
          {actionError}
        </div>
      )}

      {/* ── Save success banner ── */}
      {saveSuccess && mode === "view" && (
        <div className="rounded-lg px-4 py-3 text-sm mb-4" role="status" style={tierNoticeStyle(savedStanding)}>
          {savedStanding
            ? `Saved — ${standingText(savedStanding)}${savedStanding.tier ? ` · ${savedStanding.tier} tier` : ""}. Rankings are refreshing…`
            : "Saved. Rankings are refreshing…"}
          {repredictNote && <span className="block mt-0.5">{repredictNote}</span>}
        </div>
      )}

      {/* ── View mode: the scales show the scores and edit them in place ── */}
      {mode === "view" && (
        <>
          <ScoreGrid
            components={book.components}
            categoryOrder={categoryOrder}
            scores={scores}
            kind={kind}
            genre={book.genre}
            readOnly={ro}
            onChange={(comp, val) => {
              setScores((prev) => ({ ...prev, [comp]: val }));
              setSaveSuccess(false);
              setActionError(null);
            }}
          />
          {!ro && dirty && (
            <>
              {/* Pinned while editing, like Add a Book: where it would land now. */}
              {preview && (
                <div className="score-dock">
                  <div className="flex items-center gap-3" aria-live="polite">
                    <span className="wa-badge" style={tierCircleStyle(preview)}>{fmt(preview.wa)}</span>
                    <div className="min-w-0">
                      <p className="text-sm" style={{ color: "var(--color-ink)" }}>
                        WA · would rank #{preview.rank} of {preview.of}
                        {preview.tier ? ` · ${preview.tier} tier` : ""}
                      </p>
                      {(preview.above || preview.below) && (
                        <p className="text-xs mt-0.5 truncate" style={{ color: "var(--color-muted)" }}>
                          {preview.above && preview.below
                            ? <>Between <em>{preview.above.title}</em> and <em>{preview.below.title}</em></>
                            : preview.above
                              ? <>Just below <em>{preview.above.title}</em></>
                              : <>Above <em>{preview.below!.title}</em> — a new #1</>}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}
              <div className="flex gap-3 mt-5">
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-40 transition-colors"
                  style={tierButtonStyle(preview ?? currentTier)}
                >
                  {saving ? "Saving…" : "Save changes"}
                </button>
                <button
                  onClick={() => { setScores(flattenComponentsToStrings(book.components)); setActionError(null); }}
                  disabled={saving}
                  className="btn-quiet px-4 py-2 rounded-lg text-sm font-semibold transition-colors"
                  style={{ color: "var(--color-muted)" }}
                >
                  Reset
                </button>
              </div>
            </>
          )}
          {(saving || refreshing) && (
            // Saving a rating rewrites the row, then router.refresh() refetches
            // the whole ranking — the table below is stale until BOTH land, which
            // is why this tracks `refreshing` too. Without it the bar disappeared
            // when the POST returned, seconds before the numbers actually moved.
            <ProgressBar
              className="mt-3"
              label={saving ? "Saving your scores…" : "Re-ranking your library…"}
            />
          )}
          {!ro && !dirty && (
          <div className="flex gap-3 mt-5">
            <button
              onClick={enterEditMeta}
              className="btn-quiet px-4 py-2 rounded-lg text-sm font-semibold transition-colors"
              style={{ color: "var(--color-sage)" }}
            >
              Edit details
            </button>
            <button
              onClick={enterReread}
              className="btn-quiet px-4 py-2 rounded-lg text-sm font-semibold transition-colors"
              style={{ color: "var(--color-sage)" }}
            >
              Log a reread
            </button>
            <button
              onClick={() => { setMode("confirm-delete"); setActionError(null); }}
              className="btn-quiet px-4 py-2 rounded-lg text-sm font-semibold transition-colors"
              style={{ color: "var(--color-danger)" }}
            >
              Delete book
            </button>
          </div>
          )}
        </>
      )}

      {/* ── Reread mode: rate the whole book again; the current rating is kept as an earlier read ── */}
      {mode === "reread" && (
        <>
          <p className="text-sm mb-3" style={{ color: "var(--color-muted)" }}>
            Rate it again as you found it this time. Your current scores
            {book.year_read ? ` (read ${book.year_read})` : ""} are kept as an earlier read, and these become the
            book&rsquo;s scores everywhere. It counts in both years.
          </p>
          <div className="grid gap-3 mb-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(8rem, 1fr))" }}>
            <MetaField label="Year finished">
              <input
                type="text" inputMode="numeric" value={rereadYear}
                onChange={(e) => /^\d{0,4}$/.test(e.target.value) && setRereadYear(e.target.value)}
                className="w-full px-2 py-1.5 rounded-lg text-sm border focus:outline-none focus:ring-2"
                style={inputStyle}
              />
            </MetaField>
            <MetaField label="Month (1–12)">
              <input
                type="text" inputMode="numeric" value={rereadMonth}
                onChange={(e) => /^\d{0,2}$/.test(e.target.value) && setRereadMonth(e.target.value)}
                className="w-full px-2 py-1.5 rounded-lg text-sm border focus:outline-none focus:ring-2"
                style={inputStyle}
              />
            </MetaField>
          </div>
          <ScoreGrid
            components={book.components}
            categoryOrder={categoryOrder}
            scores={rereadScores}
            kind={kind}
            genre={book.genre}
            onChange={(comp, val) => setRereadScores((prev) => ({ ...prev, [comp]: val }))}
          />
          <div className="flex gap-3 mt-5">
            <button
              onClick={handleReread}
              disabled={saving}
              className="px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-40 transition-colors"
              style={tierButtonStyle(currentTier)}
            >
              {saving ? "Saving…" : "Save reread"}
            </button>
            <button
              onClick={cancelEdit}
              disabled={saving}
              className="btn-quiet px-4 py-2 rounded-lg text-sm font-semibold transition-colors"
              style={{ color: "var(--color-muted)" }}
            >
              Cancel
            </button>
          </div>
          {saving && <ProgressBar className="mt-3" label="Saving the reread and re-ranking…" />}
        </>
      )}

      {/* ── Edit-metadata mode: author/genre/series/words/year/title ── */}
      {mode === "edit-meta" && (
        <>
          <p
            className="text-xs font-semibold uppercase tracking-widest mb-3"
            style={{ color: "var(--color-muted)" }}
          >
            Metadata — blank fields are left unchanged (except the dates, where blank clears)
          </p>
          <MetadataForm
            form={metaForm}
            kind={kind}
            validGenres={validGenres}
            readMonth={book.read_month}
            renameWarning={metaForm.title.trim() !== book.title}
            onChange={(field, val) =>
              setMetaForm((prev) => ({ ...prev, [field]: val }))
            }
          />
          <div className="flex gap-3 mt-5">
            <button
              onClick={handleSaveMeta}
              disabled={saving}
              className="px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-40 transition-colors"
              style={tierButtonStyle(currentTier)}
            >
              {saving ? "Saving…" : "Save metadata"}
            </button>
            <button
              onClick={cancelEdit}
              disabled={saving}
              className="btn-quiet px-4 py-2 rounded-lg text-sm font-semibold transition-colors"
              style={{
                color: "var(--color-muted)",
              }}
            >
              Cancel
            </button>
          </div>
          {saving && (
            <ProgressBar className="mt-3" label="Saving metadata and re-ranking…" />
          )}
        </>
      )}

      {deleting && (
        <ProgressBar className="mt-3" label="Removing the book and re-ranking…" />
      )}
    </div>
  );
}

/* ── Column definitions ───────────────────────────────────────────────── */

// Short column headers per category (fiction + nonfiction 2026 redesign).
const CAT_ABBREV: Record<string, string> = {
  Story: "Story", Character: "Char", Aesthetics: "Aes", Theme: "Theme",
  Worldbuilding: "WB",
  Substance: "Subst", Reasoning: "Reason", Exposition: "Expos", Impact: "Impact",
};

/* ── Individual component columns ──────────────────────────────────────────
   Every category header can expand into its own component sub-columns, each
   independently sortable. Purely presentational: the 14-component / 5-category
   rating structure is untouched, and the values come straight off the payload
   the expand-a-row panel already renders (book.components) — nothing is
   recomputed here. */

// Keyed by the *display* label (post componentLabel), so the nonfiction
// renames ("Enjoyment", "Insight") get abbreviated too. Anything unlisted
// renders in full; the header carries the full name as a tooltip either way.
const COMP_ABBREV: Record<string, string> = {
  Entertainment: "Enter", Enjoyment: "Enjoy", "Emotional Impact": "Emotion",
  Motivations: "Motive", "Thought-Provokingness": "Thought",
  Originality: "Orig", Integration: "Integr",
  Informativeness: "Info", Argumentation: "Argument",
};

/** Namespaced so a component can never collide with a category or meta column
 *  (fiction "Depth" lives in Character, "Depth2" in Worldbuilding). */
function compColKey(cat: string, comp: string): string {
  return `comp:${cat}:${comp}`;
}

function compHeader(comp: string, kind: BookKind): string {
  const label = componentLabel(comp, kind);
  return COMP_ABBREV[label] ?? label;
}

// The primary ranking score is WA (the weighted score) for BOTH tracks — nonfiction
// now ranks by WA too (2026 redesign). Total Average is secondary and still drives
// tier bands + series rollups.
function primaryScore(b: Book): number {
  return b.wa ?? 0;
}

// Columns are built from the response's category_order (5 for fiction, 5 for
// nonfiction) so the same table serves both types; both lead with WA. An
// expanded category is followed by one sortable column per component it owns.
function buildCols(
  kind: BookKind,
  categoryOrder: string[],
  componentsByCat: Record<string, string[]>,
  expanded: Set<string>,
): ColDef<Book>[] {
  return [
    { key: "title", label: "Book", type: "string", getValue: (b) => b.title, align: "left" },
    {
      key: "wa", label: "WA",
      type: "numeric", getValue: (b) => primaryScore(b), align: "right",
      formatter: (v) => (v != null ? Number(v).toFixed(2) : "—"),
    },
    ...categoryOrder.flatMap((cat): ColDef<Book>[] => {
      const catCol: ColDef<Book> = {
        key: cat, label: CAT_ABBREV[cat] ?? cat, type: "numeric",
        getValue: (b) => (b.category_avgs ?? {})[cat] ?? 0, align: "right",
        // Missing (e.g. no worldbuilding for this genre) stays "—", not "0.00".
        formatter: (_v, b) => {
          const v = (b.category_avgs ?? {})[cat];
          return v != null ? v.toFixed(2) : "—";
        },
      };
      if (!expanded.has(cat)) return [catCol];
      return [
        catCol,
        ...(componentsByCat[cat] ?? []).map((comp): ColDef<Book> => ({
          key: compColKey(cat, comp), label: compHeader(comp, kind), type: "numeric",
          getValue: (b) => b.components?.[cat]?.[comp] ?? 0, align: "right",
        })),
      ];
    }),
    { key: "genre", label: "Genre", type: "string", getValue: (b) => b.genre, align: "left" },
  ];
}

/* ── Sub-tab bar ──────────────────────────────────────────────────────── */

type YearTab = string; // "all" or a year read, e.g. "2023"
type YearTabDef = { id: YearTab; label: string; count?: number };

function SubTabs({
  tabs,
  active,
  onChange,
}: {
  tabs: YearTabDef[];
  active: YearTab;
  onChange: (t: YearTab) => void;
}) {
  // Year bars, oldest → newest left to right; "All" is the leading chip.
  const all = tabs.find((t) => t.id === "all");
  const years = tabs.filter((t) => t.id !== "all").map((t) => ({ ...t, count: t.count ?? 0 })).reverse();
  return (
    <YearBars
      years={years}
      value={active}
      onChange={onChange}
      all={all && { id: all.id, label: all.label, count: all.count }}
    />
  );
}

const rankingModes = [
  { id: "list", label: "List" },
  { id: "grid", label: "Grid" },
  { id: "table", label: "Table" },
] as const;

type BookListItem = { book: Book; kind: BookKind; categoryOrder: string[]; key: string };

function RankingBrowser<T>({
  items: ranked,
  cols,
  sortState,
  onSetSort,
  primaryKey,
  expandedKey,
  setExpandedKey,
  onRefresh,
  refreshing,
  sortRows: sourceRows,
  typeLabel = false,
  tierPosOf,
  library,
}: {
  /** Every rated book per track — the detail sheet's series / author shelves. */
  library?: Partial<Record<BookKind, Book[]>>;
  items: BookListItem[];
  cols: ColDef<T>[];
  sortState: { key: string; dir: "asc" | "desc" };
  onSort: (key: string) => void;
  /** Set column + direction at once (the SortPicker). */
  onSetSort: (next: { key: string; dir: "asc" | "desc" }) => void;
  primaryKey: string;
  expandedKey: string | null;
  setExpandedKey: (k: string | null) => void;
  onRefresh: () => void;
  refreshing: boolean;
  /** The rows `cols` read from, index-aligned with `items` (defaults to the books). */
  sortRows?: T[];
  /** Show Fiction / Nonfiction in the subtitle (the All view). */
  typeLabel?: boolean;
  /** The book's server tier + position in it (the Tier List's banding). When
   *  absent the row falls back to the fixed-WA-cutoff bands. */
  tierPosOf?: (item: BookListItem) => TierPos | undefined;
}) {
  // Remembered as an Appearance setting (lib/appearance.ts), read through its store.
  const mode = useSetting("rankings");
  const [featured, setFeatured] = useState(true);
  const [author, setAuthor] = useState("");
  const authors = useMemo(() => [...new Set(ranked.map(r => r.book.author).filter(Boolean))].sort(), [ranked]);
  const activeAuthor = authors.includes(author) ? author : "";
  // An author who leaves the list drops the filter for good (adjusted during render).
  if (author && !activeAuthor) setAuthor("");
  const filters = useRankingFilters();
  const { shelf, readCount, length, series } = filters;
  const { items, sortRows } = useMemo(() => {
    const selected = ranked.map(it => (!activeAuthor || it.book.author === activeAuthor)
      && matchesFilters(it, shelf, readCount, length, series));
    return {
      items: ranked.filter((_, i) => selected[i]),
      sortRows: sourceRows?.filter((_, i) => selected[i]),
    };
  }, [ranked, sourceRows, activeAuthor, shelf, readCount, length, series]);
  const sortCol = cols.find(c => c.key === sortState.key);
  const value = (key: string, i: number) => {
    const col = cols.find(c => c.key === key);
    const n = Number(col?.getValue((sortRows ? sortRows[i] : items[i].book) as T));
    return n ? n.toFixed(key.startsWith("comp:") ? 1 : 2) : "—";
  };
  const showSortVal = !!sortCol && sortCol.type === "numeric" && sortCol.key !== primaryKey;
  // The podium follows the sort: any score, best first — "Top 3 by Prose" as
  // readily as by WA. (A text sort, or lowest-first, has no podium.)
  const podiumCol = sortCol && sortCol.type === "numeric" && sortState.dir === "desc" ? sortCol : null;
  const podium = !useCards().hidden.includes("podium") && !!podiumCol && items.length >= 3 && value(podiumCol.key, 2) !== "—";
  // What the picker offers, grouped: overall scores, then each category with
  // its components ("comp:<Category>:<Component>" columns) beneath it.
  const listKind: BookKind = items[0]?.kind ?? "fiction";
  const { pickerOverall, pickerCategories } = useMemo(() => {
    const keys = new Set(cols.map((c) => c.key));
    const compCols = cols.filter((c) => c.key.startsWith("comp:"));
    const cats: string[] = [];
    for (const c of compCols) {
      const cat = c.key.split(":")[1];
      if (!cats.includes(cat)) cats.push(cat);
    }
    const categories: SortCategory[] = cats.filter((cat) => keys.has(cat)).map((cat) => ({
      key: cat,
      label: cols.find((c) => c.key === cat)?.pickerLabel ?? cat,
      components: compCols
        .filter((c) => c.key.split(":")[1] === cat)
        .map((c) => ({
          key: c.key,
          label: c.pickerLabel ?? componentLabel(c.key.split(":").slice(2).join(":"), listKind),
        })),
    }));
    const catSet = new Set(cats);
    const overall: SortOption[] = cols
      .filter((c) => c.sortable !== false && !c.autoRank && !c.key.startsWith("comp:") && !catSet.has(c.key))
      .map((c) => ({ key: c.key, label: c.key === "title" ? "Title" : c.label }));
    return { pickerOverall: overall, pickerCategories: categories };
  }, [cols, listKind]);
  const sortLabel = pickerCategories.flatMap(c => [c, ...c.components]).find(o => o.key === sortState.key)?.label
    ?? sortCol?.label ?? sortState.key;
  // When the podium shows the top three, the list picks up at #4 rather than
  // repeating them; `skip` keeps ranks and sort-row alignment right.
  const skip = podium && featured && mode === "list" ? 3 : 0;
  const listItems = useMemo(() => items.slice(skip), [items, skip]);
  // Open short; the reader expands into the full library on request.
  const { visible, ...limit } = useRowLimit(listItems);
  const openItem = expandedKey ? items.find((it) => it.key === expandedKey) : undefined;
  // Each book's place within its genre across the WHOLE library (not the
  // filtered list), for the "#n in genre" chip and the sheet's genre fact.
  const genreRank = useMemo(
    () => ({
      fiction: genreRankIndex(library?.fiction ?? []),
      nonfiction: genreRankIndex(library?.nonfiction ?? []),
    }),
    [library],
  );
  const genreLabel = (it: { kind: BookKind; book: Book }) =>
    genreChipLabel(it.book.genre, genreRank[it.kind].get(it.book.title));
  // A shelf book that isn't in the current (filtered) list opens view-only.
  const [shelfBook, setShelfBook] = useState<SheetBook | null>(null);
  const openRelated = (kind: BookKind) => (b: RelatedBook) => {
    const it = items.find((x) => x.kind === kind && x.book.title === b.title);
    if (it) { setExpandedKey(it.key); return; }
    const full = library?.[kind]?.find((x) => x.title === b.title);
    setExpandedKey(null);
    setShelfBook({
      kind, title: b.title, author: b.author, wa: b.wa, rank: full?.rank, genre: full?.genre,
      series: full?.series, series_number: full?.series_number, words: full?.words, pages: full?.pages,
      year_read: full?.year_read, components: full?.components,
    });
  };
  const openTier = (() => {
    const tp = openItem ? tierPosOf?.(openItem) : undefined;
    return tp && tierSpineClass(tp.tier) ? tp : null;
  })();
  const bandPos = useMemo(
    () =>
      positionsInGroups(
        items.map(({ book, key }) => ({ key, group: spineClass(primaryScore(book)), score: primaryScore(book) })),
      ),
    [items],
  );
  // Same fill the row's badge gets, so the podium and the list agree.
  const fillOf = (item: BookListItem) => {
    const tierPos = tierPosOf?.(item);
    const tierCls = tierPos ? tierSpineClass(tierPos.tier) : undefined;
    const cls = tierCls ?? spineClass(primaryScore(item.book));
    const pos = tierCls ? tierPos : bandPos.get(item.key);
    return tierBadgeFill(cls, pos?.index ?? 0, pos?.count ?? 1);
  };
  return (
    <div>
      <div className="rank-tools">
        <ViewModeButtons modes={rankingModes} value={mode} ariaLabel="Ranking view" className="rank-modes"
          onChange={next => setSetting("rankings", next)} />
        <select aria-label="Filter rankings by author" value={activeAuthor} onChange={e => setAuthor(e.target.value)}>
          <option value="">All authors</option>
          {authors.map(name => <option key={name}>{name}</option>)}
        </select>
        <SortPicker className="rank-sort" overall={pickerOverall} categories={pickerCategories}
          value={sortState} onChange={onSetSort} />
      </div>
      <RankingFilters filters={filters} rows={ranked} count={items.length} resetAuthor={() => setAuthor("")} />
      {podium && mode === "list" && (
        <button type="button" className="rank-feature" aria-expanded={featured} onClick={() => setFeatured(!featured)}>
          <span>Top three · {sortLabel}</span>
          <span>{featured ? "Collapse −" : "Expand +"}</span>
        </button>
      )}
      {skip > 0 && (
        <OptionalCard id="podium"><Podium
          entries={items.slice(0, 3).map((item, idx) => ({
            key: item.key,
            title: item.book.title,
            author: item.book.author,
            // The podium shows the number it is ranking by.
            score: podiumCol!.key === primaryKey
              ? primaryScore(item.book).toFixed(2)
              : Number(podiumCol!.getValue((sortRows ? sortRows[idx] : item.book) as T) ?? 0)
                  .toFixed(podiumCol!.key.startsWith("comp:") ? 1 : 2),
            fill: fillOf(item),
            onSelect: () => setExpandedKey(expandedKey === item.key ? null : item.key),
          }))}
        /></OptionalCard>
      )}
      {shelfBook && <LibraryBookSheet book={shelfBook} onClose={() => setShelfBook(null)} />}
      {/* The open book — a podium entry or a list row — in the detail sheet. */}
      {openItem && (
        <BookDetailSheet
          kind={openItem.kind}
          title={openItem.book.title}
          author={openItem.book.author}
          series={openItem.book.series}
          volume={openItem.book.series_number}
          score={primaryScore(openItem.book).toFixed(2)}
          scoreLabel="Rated WA"
          badgeStyle={{ background: fillOf(openItem), color: "var(--color-on-accent)", textShadow: "0 1px 2px rgba(0, 0, 0, 0.3)" }}
          kicker={`Ranked #${openItem.book.rank}${typeLabel ? ` · ${openItem.kind === "nonfiction" ? "Nonfiction" : "Fiction"}` : ""}`}
          tier={openTier?.tier}
          tierFill={openTier ? fillOf(openItem) : undefined}
          facts={[
            genreLabel(openItem),
            openItem.book.words ? `${Math.round(openItem.book.words / 1000)}k words` : null,
            pagesLabel(openItem.book.pages),
            readYears(openItem.book).length ? `Read ${[...readYears(openItem.book)].sort().join(", ")}` : null,
            readingTimeLabel(openItem.book.reading_days),
          ]}
          onClose={() => setExpandedKey(null)}
          related={library?.[openItem.kind]}
          onOpenRelated={openRelated(openItem.kind)}
          compare={library?.[openItem.kind] ? { book: openItem.book, library: library[openItem.kind]! } : undefined}
        >
          <BookExpandedPanel
            key={openItem.key}
            book={openItem.book}
            categoryOrder={openItem.categoryOrder}
            kind={openItem.kind}
            onRefresh={onRefresh}
            refreshing={refreshing}
            onClose={() => setExpandedKey(null)}
            currentTier={openTier}
          />
        </BookDetailSheet>
      )}
      {items.length === 0 ? (
        <EmptyState compact title="No books here" body="Nothing you've rated matches this selection — try another year or type." />
      ) : mode === "table" ? (
        <RankingTable rows={visible} categories={pickerCategories} value={value} onOpen={setExpandedKey}
          sortKey={sortState.key} sortLabel={sortLabel} />
      ) : mode === "grid" ? (
        <ul className="rank-grid">
          {visible.map((item, i) => (
            <li key={item.key}>
              <button type="button" aria-haspopup="dialog" onClick={() => setExpandedKey(item.key)}>
                <CoverScore title={item.book.title} author={item.book.author} series={item.book.series}
                  volume={item.book.series_number} className="w-full" score={item.book.wa.toFixed(2)}
                  badgeStyle={{ background: fillOf(item), color: "var(--color-on-accent)" }} />
                <strong className="line-clamp-2">#{i + 1} · {item.book.title}</strong>
                <span className="block truncate">{item.book.author}</span>
                {showSortVal && <span>{sortLabel} · {value(sortState.key, i)}</span>}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        // Each book is its own card, 6px apart — separated, not boxed in.
        // Keyed on the sort so a re-sort replays the staggered entrance.
        <ul key={`${sortState.key}:${sortState.dir}`} className="flex flex-col gap-1.5">
          {visible.map((item, i) => {
            const { book, kind, key } = item;
            const isExpanded = expandedKey === key;
            const tierPos = tierPosOf?.(item);
            const tierCls = tierPos ? tierSpineClass(tierPos.tier) : undefined;
            const cls = tierCls ?? spineClass(primaryScore(book));
            const pos = tierCls ? tierPos : bandPos.get(key);
            const row = (sortRows ? sortRows[i + skip] : book) as T;
            const sortVal = showSortVal ? Number(sortCol!.getValue(row) ?? 0) : 0;
            const fill = tierBadgeFill(cls, pos?.index ?? 0, pos?.count ?? 1);
            return (
              <li
                key={key}
                className="rounded-xl overflow-hidden row-enter relative"
                style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)", "--i": Math.min(i, 12) } as React.CSSProperties}
              >
                <CoverTintWash title={book.title} author={book.author} />
                <button
                  type="button"
                  onClick={() => setExpandedKey(isExpanded ? null : key)}
                  aria-haspopup="dialog"
                  data-tier={tierCls ? tierPos?.tier : undefined}
                  data-top-ten={podiumCol?.key === primaryKey && i + skip < 10 || undefined}
                  className="ranking-row app-row w-full flex items-center gap-2 sm:gap-3 pl-2 pr-3 py-2.5 text-left"
                >
                  <span className={`rank-num${podium && i + skip < 3 ? " is-podium" : ""}`}>{i + skip + 1}</span>
                  <CoverScore
                    title={book.title}
                    author={book.author}
                    series={book.series}
                    volume={book.series_number}
                    score={primaryScore(book).toFixed(2)}
                    badgeStyle={{
                      background: fill,
                      color: "var(--color-on-accent)",
                      textShadow: "0 1px 2px rgba(0, 0, 0, 0.3)",
                    }}
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      className="font-display font-semibold text-sm leading-snug line-clamp-2 break-words"
                      style={{ color: "var(--color-ink)" }}
                    >
                      {book.title}
                    </span>
                    <span className="block text-xs mt-0.5 truncate" style={{ color: "var(--color-muted)" }}>
                      {tierPos && tierCls && (
                        <>
                          <TierTag tier={tierPos.tier} fill={fill} />{" "}
                        </>
                      )}
                      {book.author}
                      {typeLabel ? ` · ${kind === "nonfiction" ? "Nonfiction" : "Fiction"}` : ""}
                      {book.series && ` · ${seriesLabel(book.series, book.series_number)}`}
                    </span>
                    <span className="block text-xs truncate sm:hidden" style={{ color: "var(--color-muted)" }}>
                      {genreLabel(item)}
                    </span>
                  </span>
                  {/* The wrapper does the hiding: .genre-chip is unlayered CSS and its own
                    display would beat a `hidden` utility on the same element. */}
                <span className="hidden sm:inline-flex shrink-0"><span className="genre-chip">{genreLabel(item)}</span></span>
                  {showSortVal && (
                    <span className="shrink-0 max-w-[25%] break-words text-right">
                      <span className="block text-sm font-semibold tabular-nums" style={{ color: "var(--color-sage)" }}>
                        {sortVal ? sortVal.toFixed(sortCol!.key.startsWith("comp:") ? 1 : 2) : "—"}
                      </span>
                      <span className="block text-[11px]" style={{ color: "var(--color-faint)" }}>
                        {sortLabel}
                      </span>
                    </span>
                  )}
                  <svg
                    width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"
                    className="shrink-0 hidden sm:block order-last"
                    style={{
                      color: "var(--color-faint)",
                    }}
                  >
                    <path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <ShowMoreBar {...limit} />
    </div>
  );
}

/* ── Per-type rankings (full table, one track) ────────────────────────────
   The original single-track rankings view: genre + search filters, year tabs
   (fiction), and the sortable table with the expand-to-edit panel. Unchanged
   apart from dropping its own <h1> — the wrapper below now owns the page title
   and the type toggle. */

function PerTypeRankings({
  data,
  kind = "fiction",
  tierIndex,
  year,
  genre = null,
  controls = true,
}: {
  /** A genre picked on the /stats chart (null = every genre). */
  genre?: string | null;
  /** The standalone genre and search controls. Off when the /stats chart drives the list. */
  controls?: boolean;
  data: BooksResponse;
  kind?: BookKind;
  tierIndex?: TrackTierIndex;
  /** Set by the host (the /stats year chart): show only books read that year
   *  (null = every year) and hide the in-list year tabs. Undefined = the
   *  list's own year tabs. */
  year?: number | null;
}) {
  const { books, genres, category_order } = data;
  const router = useRouter();
  const primaryKey = "wa";  // both tracks rank by WA (nonfiction 2026 redesign)

  const [ownYearTab, setYearTab] = useState<YearTab>("all");
  const controlledYear = year !== undefined;
  const yearTab: YearTab = controlledYear ? (year == null ? "all" : String(year)) : ownYearTab;
  const [ownGenre, setGenreFilter] = useState<string>("All genres");
  const genreFilter = controls ? ownGenre : genre ?? "All genres";
  const [search, setSearch] = useState("");
  const [expandedTitle, setExpandedTitle] = useState<string | null>(null);
  // No table columns to expand any more — the sort picker simply offers every
  // component of every category.
  const expandedCats = useMemo(() => new Set(category_order), [category_order]);

  // Component names per category, in schema order, unioned across the library
  // so a category still expands when the first book leaves one blank.
  const componentsByCat = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const cat of category_order) {
      const order: string[] = [];
      const seen = new Set<string>();
      for (const b of books) {
        for (const comp of Object.keys(b.components?.[cat] ?? {})) {
          if (!seen.has(comp)) { seen.add(comp); order.push(comp); }
        }
      }
      if (order.length > 0) map[cat] = order;
    }
    return map;
  }, [books, category_order]);

  const cols = useMemo(
    () => buildCols(kind, category_order, componentsByCat, expandedCats),
    [kind, category_order, componentsByCat, expandedCats],
  );

  // router.refresh() is FIRE-AND-FORGET: it returns immediately and the refetch
  // lands later. Running it inside a transition is what makes it observable —
  // `refreshing` stays true until the new server payload has rendered, which does
  // two things the previous bare call did not:
  //   * the "Saving and re-ranking your library…" bar can cover the actual
  //     re-rank instead of vanishing the moment the POST returns, leaving the
  //     reader watching a stale table with no indication anything is happening;
  //   * React keeps the CURRENT table on screen while the new one loads, instead
  //     of tearing down to the route's loading.tsx skeleton and back.
  const [refreshing, startRefresh] = useTransition();
  const onRefresh = useCallback(
    () => startRefresh(() => router.refresh()),
    [router],
  );

  // Year filter tabs derived from the data — any year the reader has, not a
  // hardcoded set. Offered only when there's more than one year to split by.
  const yearTabs = useMemo<YearTabDef[]>(() => {
    const years = [
      ...new Set(books.flatMap((b) => readYears(b))),
    ].sort((a, b) => b - a);
    return years.length > 1
      ? [{ id: "all", label: "All", count: books.length }, ...years.map((y) => ({ id: String(y), label: String(y), count: books.filter((b) => readIn(b, y)).length }))]
      : [];
  }, [books]);

  const scopedBooks = useMemo(() => {
    if (yearTab === "all") return books;
    const yr = parseInt(yearTab, 10);
    return books.filter((b) => readIn(b, yr));
  }, [books, yearTab]);

  const filtered = useMemo(() => {
    let list = scopedBooks;
    if (genreFilter !== "All genres") {
      list = list.filter((b) => b.genre === genreFilter);
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (b) =>
          b.title.toLowerCase().includes(q) ||
          b.author.toLowerCase().includes(q)
      );
    }
    return list;
  }, [scopedBooks, genreFilter, search]);

  const { sorted, sortState, handleSort, setSort } = useSortable(filtered, cols, { key: primaryKey, dir: "desc" });

  const handleGenre = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
    setGenreFilter(e.target.value);
  }, []);

  const handleSearch = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setSearch(e.target.value);
  }, []);

  // Band by the cohort the year tab shows — the same per-year tiers the Tier List uses.
  const activeTierIndex = useMemo(
    () => (!tierIndex ? undefined : yearTab === "all" ? tierIndex.all : tierIndex.byYear[yearTab] ?? tierIndex.all),
    [tierIndex, yearTab],
  );
  const tierPosOf = useCallback(
    (item: BookListItem) => activeTierIndex?.[item.book.title],
    [activeTierIndex],
  );

  const handleYearTab = useCallback((t: YearTab) => {
    setYearTab(t);
    setGenreFilter("All genres");
    setSearch("");
  }, []);


  return (
    <div>
      {/* Filters summary — the page title + type toggle live in the wrapper. */}

      {/* Year sub-tabs (fiction only — nonfiction books have no year tabs) */}
      {!controlledYear && kind === "fiction" && yearTabs.length > 0 && (
        <SubTabs tabs={yearTabs} active={yearTab} onChange={handleYearTab} />
      )}

      {/* Controls */}
      {controls && (
      <div className="flex flex-wrap gap-3 mb-6">
        <select
          aria-label="Filter rankings by genre"
          value={genreFilter}
          onChange={handleGenre}
          className="px-3 py-2 rounded-lg text-sm border focus:outline-none focus:ring-2"
          style={{
            background: "var(--color-surface-2)",
            border: "1px solid transparent",
            color: "var(--color-ink)",
            fontFamily: "var(--font-body)",
          }}
        >
          <option value="All genres">All genres</option>
          {genres.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>

        <div className="relative flex-1 min-w-52">
          <input
            type="text"
            placeholder="Search by title or author…"
            value={search}
            onChange={handleSearch}
            className="w-full pl-9 pr-3 py-2 rounded-lg text-sm border focus:outline-none focus:ring-2"
            style={{
              background: "var(--color-surface-2)",
              border: "1px solid transparent",
              color: "var(--color-ink)",
              fontFamily: "var(--font-body)",
            }}
          />
          <svg
            className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5"
            style={{ color: "var(--color-faint)" }}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
            />
          </svg>
        </div>

        <div
          className="flex items-center px-3 rounded-lg text-sm font-medium"
          style={{
            background: "var(--color-sage-light)",
            color: "var(--color-sage)",
          }}
        >
          {filtered.length}{" "}
          {genreFilter !== "All genres" ? `in ${genreFilter}` : "books"}
        </div>
      </div>
      )}

      {/* Phones: one tappable row per book; tap opens the same panel the
          desktop table expands into. */}
      <RankingBrowser
        items={sorted.map((book) => ({ book, kind, categoryOrder: category_order, key: book.title }))}
        library={{ [kind]: data.books }}
        tierPosOf={tierPosOf}
        cols={cols}
        sortState={sortState}
        onSort={handleSort}
        onSetSort={setSort}
        primaryKey={primaryKey}
        expandedKey={expandedTitle}
        setExpandedKey={setExpandedTitle}
        onRefresh={onRefresh}
        refreshing={refreshing}
      />

    </div>
  );
}

/* ── Combined (All) ranking — cross-type, by WA ───────────────────────────
   Fiction and nonfiction WA use different weights, but both land on the same
   0–10 scale, so WA is a meaningful cross-type ordering — and it matches how
   each single-track table sorts. Total Average is kept as a secondary column.
   This reads the backend-computed `combined_ranking` (the same payload the
   Stats page uses); no derived math is reimplemented here. Columns are reduced
   because the two tracks' per-category sets differ. */


type CombinedItem = {
  book: Book;
  kind: BookKind;
  categoryOrder: string[];
  key: string;
  total_average: number | null;
};

const COMBINED_COLS: ColDef<CombinedItem>[] = [
  { key: "title", label: "Book", type: "string", getValue: (r) => r.book.title, align: "left" },
  { key: "wa", label: "WA", type: "numeric", getValue: (r) => primaryScore(r.book), align: "right", formatter: (v) => (v != null ? Number(v).toFixed(2) : "—") },
  { key: "total_average", label: "Total Avg", type: "numeric", getValue: (r) => r.total_average ?? 0, align: "right", formatter: (v) => (v != null ? Number(v).toFixed(2) : "—") },
  { key: "type", label: "Type", type: "string", getValue: (r) => r.kind, align: "left" },
  { key: "genre", label: "Genre", type: "string", getValue: (r) => r.book.genre, align: "left" },
];

/** The All view's category / component sort columns: the union of the fiction
 *  and nonfiction schemas. A book scores only its own track's components, so
 *  for any one column the other track's books have nothing and sort to the
 *  bottom (the list's zero/null rule). A category in only one track says so. */
/** A shared category's components grouped by display label, in order. */
function mergeByLabel(cat: string, comps: string[], only: BookKind | null): { label: string; comps: string[] }[] {
  const out: { label: string; comps: string[] }[] = [];
  for (const comp of comps) {
    const ownKind = only ?? (COMPONENT_CATEGORIES_BY_KIND.fiction[cat]?.includes(comp) ? "fiction" : "nonfiction");
    const label = componentLabel(comp, ownKind);
    const hit = out.find((g) => g.label === label);
    if (hit) hit.comps.push(comp);
    else out.push({ label, comps: [comp] });
  }
  return out;
}

function buildCombinedScoreCols(): ColDef<CombinedItem>[] {
  const order: string[] = [];
  const compsByCat: Record<string, string[]> = {};
  const tracks: Record<string, Set<BookKind>> = {};
  for (const kind of ["fiction", "nonfiction"] as const) {
    for (const [cat, comps] of Object.entries(COMPONENT_CATEGORIES_BY_KIND[kind])) {
      if (!order.includes(cat)) order.push(cat);
      (tracks[cat] ??= new Set()).add(kind);
      const list = (compsByCat[cat] ??= []);
      for (const c of comps) if (!list.includes(c)) list.push(c);
    }
  }
  return order.flatMap((cat): ColDef<CombinedItem>[] => {
    const only = tracks[cat].size === 1 ? [...tracks[cat]][0] : null;
    return [
      {
        key: cat, label: cat, type: "numeric",
        pickerLabel: only === "nonfiction" ? `${cat} (nonfiction)` : cat,
        getValue: (r) => (r.book.category_avgs ?? {})[cat] ?? 0,
      },
      // Components that show under the same name merge into one sort — fiction's
      // "Narration" displays as "Voice", which is nonfiction's Voice, so the All
      // view offers a single "Voice" that reads whichever one a book has.
      ...mergeByLabel(cat, compsByCat[cat], only).map(({ label, comps }): ColDef<CombinedItem> => ({
        key: compColKey(cat, comps[0]), label, type: "numeric",
        pickerLabel: label,
        getValue: (r) => {
          const row = r.book.components?.[cat];
          for (const c of comps) if (row?.[c] != null) return row[c] ?? 0;
          return 0;
        },
      })),
    ];
  });
}

const COMBINED_SORT_COLS: ColDef<CombinedItem>[] = [...COMBINED_COLS, ...buildCombinedScoreCols()];

/** The All view: both tracks in one WA leaderboard, drawn exactly like the
 *  per-type table — spine, title + author, the same phone list, and the same
 *  expand-to-edit panel (each row keeps its own track's categories). */
function CombinedRankings({
  rows,
  fiction,
  nonfiction,
  tierIndex,
  year = null,
  genre = null,
  controls = true,
}: {
  /** A genre picked on the /stats chart (null = every genre). */
  genre?: string | null;
  /** The standalone genre and search controls. Off when the /stats chart drives the list. */
  controls?: boolean;
  /** Only books read that year (null = every year) — the /stats year chart. */
  year?: number | null;
  tierIndex?: { fiction: TierIndex; nonfiction: TierIndex };
  rows: CombinedRankRow[];
  fiction: BooksResponse;
  nonfiction: BooksResponse;
}) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const onRefresh = useCallback(() => startRefresh(() => router.refresh()), [router]);
  const [ownGenre, setGenreFilter] = useState<string>("All genres");
  const genreFilter = controls ? ownGenre : genre ?? "All genres";
  const [search, setSearch] = useState("");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  // Join the leaderboard rows back to the full Book records (components,
  // series, words) so the All view can show and edit exactly what the
  // per-type tables do. Total Average comes from the leaderboard row.
  const items = useMemo<CombinedItem[]>(() => {
    const byKey = new Map<string, CombinedItem>();
    for (const [kind, data] of [["fiction", fiction], ["nonfiction", nonfiction]] as const) {
      for (const book of data.books) {
        const key = `${kind}:${book.title}`;
        byKey.set(key, { book, kind, categoryOrder: data.category_order, key, total_average: book.total_average ?? null });
      }
    }
    for (const r of rows) {
      const it = byKey.get(`${r.type}:${r.title}`);
      if (it) it.total_average = r.total_average;
    }
    return [...byKey.values()];
  }, [rows, fiction, nonfiction]);

  const genres = useMemo(() => [...new Set(items.map((i) => i.book.genre))].sort(), [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(
      (i) =>
        (year == null || readIn(i.book, year)) &&
        (genreFilter === "All genres" || i.book.genre === genreFilter) &&
        (!q || i.book.title.toLowerCase().includes(q) || i.book.author.toLowerCase().includes(q)),
    );
  }, [items, genreFilter, search, year]);

  const { sorted, sortState, handleSort, setSort } = useSortable(filtered, COMBINED_SORT_COLS, { key: "wa", dir: "desc" });

  const fieldStyle = {
    background: "var(--color-surface-2)",
    border: "1px solid transparent",
    color: "var(--color-ink)",
    fontFamily: "var(--font-body)",
  } as const;

  return (
    <div>
      {/* Controls — same as the per-type view */}
      {controls && (
      <div className="flex flex-wrap gap-3 mb-6">
        <select
          aria-label="Filter rankings by genre"
          value={genreFilter}
          onChange={(e) => setGenreFilter(e.target.value)}
          className="px-3 py-2 rounded-lg text-sm border focus:outline-none focus:ring-2"
          style={fieldStyle}
        >
          <option value="All genres">All genres</option>
          {genres.map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>
        <div className="relative flex-1 min-w-52">
          <input
            type="text"
            placeholder="Search by title or author…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 rounded-lg text-sm border focus:outline-none focus:ring-2"
            style={fieldStyle}
          />
          <svg
            className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5"
            style={{ color: "var(--color-faint)" }}
            fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
        </div>
        <div
          className="flex items-center px-3 rounded-lg text-sm font-medium"
          style={{ background: "var(--color-sage-light)", color: "var(--color-sage)" }}
        >
          {filtered.length} {genreFilter !== "All genres" ? `in ${genreFilter}` : "books"}
        </div>
      </div>
      )}

      <RankingBrowser
        items={sorted}
        library={{ fiction: fiction.books, nonfiction: nonfiction.books }}
        tierPosOf={(item) => tierIndex?.[item.kind][item.book.title]}
        cols={COMBINED_SORT_COLS}
        sortRows={sorted}
        sortState={sortState}
        onSort={handleSort}
        onSetSort={setSort}
        primaryKey="wa"
        expandedKey={expandedKey}
        setExpandedKey={setExpandedKey}
        onRefresh={onRefresh}
        refreshing={refreshing}
        typeLabel
      />
    </div>
  );
}

/* ── Rankings view (wrapper) ──────────────────────────────────────────────
   Owns the page title and the Fiction / Nonfiction / All type toggle. "All"
   shows the cross-type WA ranking; a single type shows the full
   per-track table. Default is All (seeded from ?type= on a redirect). */

export default function RankingsView({
  fiction,
  nonfiction,
  combined,
  initialType = "all",
  embedded = false,
  tiers,
  selection,
}: {
  /** Driven from outside (the /stats year chart): which track and year to show.
   *  Replaces the Fiction / Nonfiction / All toggle and the year tabs, and supplies the genre filter. Each mode defaults to WA. */
  selection?: { kind: TypeScope; year: number | null; genre?: string | null };
  fiction: BooksResponse;
  nonfiction: BooksResponse;
  combined: CombinedRankRow[];
  /** Server tier payloads; rows band + shade by them when given. */
  tiers?: RankingsTiers;
  initialType?: TypeScope;
  // When true, drop the standalone "Rankings" <h1> — the host page (the merged
  // /stats page) supplies its own section heading above this view.
  embedded?: boolean;
}) {
  const [ownType, setType] = useState<TypeScope>(initialType);
  const type: TypeScope = selection ? selection.kind : ownType;
  const isNon = type === "nonfiction";
  const KIND_COUNTS = {
    all: fiction.books.length + nonfiction.books.length,
    fiction: fiction.books.length,
    nonfiction: nonfiction.books.length,
  };
  const tierIndex = useMemo(() => {
    if (!tiers) return undefined;
    const f = tiers.fiction, n = tiers.nonfiction.allData;
    const fiction: TrackTierIndex = {
      all: buildTierIndex(f.allData.books, f.allData.tier_order, "fiction"),
      byYear: Object.fromEntries(
        Object.entries(f.byYear).map(([y, d]) => [y, buildTierIndex(d.books, d.tier_order, "fiction")]),
      ),
    };
    const nonfiction: TrackTierIndex = { all: buildTierIndex(n.books, n.tier_order, "nonfiction"), byYear: {} };
    return { fiction, nonfiction };
  }, [tiers]);
  return (
    <div>
      {!embedded && (
        <div className="mb-4">
          <KindTitle
            className="font-display text-3xl font-bold leading-tight"
            style={{ color: "var(--color-ink)" }}
            {...(!selection && { value: type, onChange: setType, options: ["all", "fiction", "nonfiction"], counts: KIND_COUNTS })}
          >
            Rankings
          </KindTitle>
          <ShareLinkButton
            path={(h) => sharePath.top(h, type === "nonfiction" ? "nonfiction" : "fiction")}
            title="My top 10"
            label={type === "nonfiction" ? "Share top 10 nonfiction" : "Share top 10 fiction"}
          />
        </div>
      )}
      {embedded && !selection && (
        <div className="mb-4">
          <KindTitle as="h2" className="section-title" value={type} onChange={setType} options={["all", "fiction", "nonfiction"]} counts={KIND_COUNTS}>
            Rankings
          </KindTitle>
          <ShareLinkButton
            path={(h) => sharePath.top(h, type === "nonfiction" ? "nonfiction" : "fiction")}
            title="My top 10"
            label={type === "nonfiction" ? "Share top 10 nonfiction" : "Share top 10 fiction"}
          />
        </div>
      )}
      {type === "all" ? (
        <CombinedRankings
          rows={combined}
          fiction={fiction}
          nonfiction={nonfiction}
          tierIndex={tierIndex && { fiction: tierIndex.fiction.all, nonfiction: tierIndex.nonfiction.all }}
          year={selection?.year ?? null}
          genre={selection?.genre ?? null}
          controls={!selection}
        />
      ) : (
        <PerTypeRankings
          // A new list per track (different data); a year change keeps your sort.
          key={type}
          data={isNon ? nonfiction : fiction}
          kind={isNon ? "nonfiction" : "fiction"}
          tierIndex={tierIndex?.[isNon ? "nonfiction" : "fiction"]}
          year={selection ? selection.year : undefined}
          genre={selection?.genre ?? null}
          controls={!selection}
        />
      )}
    </div>
  );
}
