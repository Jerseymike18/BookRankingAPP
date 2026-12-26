"use client";

import FinishedBook, { type SavedBook } from "./FinishedBook";
import { WB_COMPONENTS, genreHasWorldbuilding, rateScoreCategory, useWorldbuildingGenres } from "@/lib/worldbuilding";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useRef } from "react";
import { lookupBook, addBook, addNonfictionBook, fetchRepredictRecent, type BookStanding, type AddBookResult } from "@/lib/api";
import { StandingPreview } from "@/components/StandingPreview";
import ScoreScale from "@/components/ScoreScale";
import QuickScores from "@/components/QuickScores";
import GenreSheet from "@/components/GenreSheet";
import { COMPONENT_CATEGORIES_BY_KIND } from "@/lib/component-schema";
import BookCover from "@/components/BookCover";
import ScanBarcodeButton from "@/components/BarcodeScanner";
import type { LookupResult, BookKind, RepredictReport } from "@/lib/types";
import { componentLabel } from "@/lib/format";
import { tierButtonStyle } from "@/lib/tier-tint";
import { ProgressBar } from "@/components/ProgressBar";

import {
  clearAddBookDraft,
  isEmptyAddBookDraft,
  readAddBookDraft,
  scoredCount,
  writeAddBookDraft,
} from "@/lib/add-book-draft";
import { KindTitle, ViewModeButtons } from "@/components/Switches";
import { RATING_MODES, hasDetail, missingCategories, openingRatingMode, requiredCategories, type RatingMode } from "@/lib/quick-rating";

function fmtDelta(d: number): string {
  return `${d >= 0 ? "+" : ""}${d.toFixed(2)}`;
}

function deltaColor(d: number | null): string {
  if (d == null || Math.abs(d) < 0.005) return "var(--color-muted)";
  return d > 0 ? "var(--color-sage)" : "var(--color-spine-c)";
}

// Summary of the background cohort re-prediction a just-added book triggered:
// which unread books moved (same author, or same genre past the gate) and which
// were intentionally left alone. Reuses existing design tokens only.
function RepredictPanel({ report }: { report: RepredictReport }) {
  const t = report.trigger;
  const affected = report.affected ?? [];
  const suppressed = report.suppressed_genre_peers?.length ?? 0;
  const capped = report.capped_genre_peers?.length ?? 0;
  const nothing = affected.length === 0;
  return (
    <div
      className="rounded-lg px-4 py-3 mb-4"
      style={{ background: "var(--color-surface-2)", border: "1px solid var(--color-rule)" }}
    >
      <div className="text-sm font-semibold mb-1" style={{ color: "var(--color-ink)" }}>
        {nothing ? "No recommendations changed" : "Updated recommendations"}
      </div>
      <div className="text-xs mb-2" style={{ color: "var(--color-muted)" }}>
        {t.author_is_new ? `Establishing ${t.author} (first data point) ` : `${t.author ?? "This author"} `}
        {nothing
          ? "moved no unread books."
          : `refreshed predictions for ${affected.length} unread book${affected.length === 1 ? "" : "s"}`}
        {!nothing && report.cohort_mean_d_wa != null ? ` · mean score change ${fmtDelta(report.cohort_mean_d_wa)}` : ""}
      </div>
      {!nothing && (
        <ul className="space-y-1">
          {affected.map((m) => (
            <li key={m.title} className="flex items-center justify-between gap-3 text-xs">
              <span className="flex items-center gap-2 min-w-0">
                <span
                  className="shrink-0 rounded px-1.5 py-0.5"
                  style={{ background: "var(--color-sage-light)", color: "var(--color-sage)", fontSize: "10px" }}
                >
                  {m.reason}
                </span>
                <span className="truncate" style={{ color: "var(--color-ink)" }}>
                  {m.title}
                </span>
              </span>
              <span className="shrink-0 tabular-nums" style={{ color: "var(--color-muted)" }}>
                {m.old_wa != null ? m.old_wa.toFixed(2) : "—"} → {m.new_wa.toFixed(2)}{" "}
                <span style={{ color: deltaColor(m.d_wa) }}>{m.d_wa != null ? fmtDelta(m.d_wa) : ""}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {(suppressed > 0 || capped > 0) && (
        <div className="text-xs mt-2" style={{ color: "var(--color-faint)" }}>
          {suppressed > 0 && `${suppressed} genre-peer${suppressed === 1 ? "" : "s"} left unchanged (gate). `}
          {capped > 0 && `${capped} deferred (cap).`}
        </div>
      )}
    </div>
  );
}

/* ── Shared input / label styles ────────────────────────────────────────── */

const inputStyle: React.CSSProperties = {
  background: "var(--color-surface-2)",
  border: "1px solid transparent",
  color: "var(--color-ink)",
  fontFamily: "var(--font-body)",
};

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <label className="block text-xs font-semibold uppercase tracking-widest mb-1"
      style={{ color: "var(--color-muted)" }}>
      {children}
    </label>
  );
}

function TextInput({
  value, onChange, placeholder, disabled, onEnter,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  disabled?: boolean;
  /** Runs on Enter (e.g. the Title field's look-up). */
  onEnter?: () => void;
}) {
  return (
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onEnter && ((e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); onEnter(); }
      })}
      placeholder={placeholder}
      disabled={disabled}
      className="w-full px-3 py-2 rounded-lg text-sm border focus:outline-none focus:ring-2 disabled:opacity-50"
      style={inputStyle}
    />
  );
}

function NumberInput({
  value, onChange, min, max, step, disabled,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
}) {
  return (
    <input
      type="number"
      value={value}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
      className="w-full px-3 py-2 rounded-lg text-sm border focus:outline-none focus:ring-2 disabled:opacity-50"
      style={inputStyle}
    />
  );
}

/* ── Component score grid ── same visual as Rankings detail view ─────────── */

// The component schema lives in lib/component-schema (shared with To-Read sort).

// Components a new book may leave blank — mirrors db_write._validate_scores /
// _validate_nonfiction_scores: worldbuilding is optional for realist fiction
// genres; nonfiction has no optional components.
const OPTIONAL_COMPONENTS_BY_KIND: Record<BookKind, Set<string>> = {
  fiction: new Set(["Depth2", "Integration", "Originality"]),
  nonfiction: new Set(),
};

function defaultScores(kind: BookKind): Record<string, string> {
  return Object.fromEntries(
    Object.values(COMPONENT_CATEGORIES_BY_KIND[kind]).flat().map((c) => [c, ""])
  );
}

const MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

/* ── Score input helpers ── raw string state so a box can go empty without
   snapping back to 0; empty is validated (required-vs-optional) at submit. ── */


function clampScoreInput(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === "") return raw;
  const v = parseFloat(trimmed);
  if (isNaN(v)) return raw;
  const clamped = Math.min(10, Math.max(0, v));
  return clamped === v ? raw : String(clamped);
}

/** Parses only the boxes with a real, parseable value — empty/unparseable
 * boxes are simply absent from the result (caller checks required fields). */
function parseScores(raw: Record<string, string>): Record<string, number> {
  const parsed: Record<string, number> = {};
  for (const [comp, str] of Object.entries(raw)) {
    const trimmed = str.trim();
    if (trimmed === "") continue;
    const v = parseFloat(trimmed);
    if (isNaN(v)) continue;
    parsed[comp] = Math.min(10, Math.max(0, v));
  }
  return parsed;
}

function ScoreGrid({
  categories,
  scores,
  onChange,
  kind,
  genre,
}: {
  categories: Record<string, string[]>;
  scores: Record<string, string>;
  onChange: (comp: string, val: string) => void;
  kind: BookKind;
  /** A genre without worldbuilding isn't asked for it. */
  genre: string;
}) {
  const wb = useWorldbuildingGenres();
  const [folded, setFolded] = useState<string[]>([]);
  return (
    <div className="space-y-5">
      {Object.entries(categories).filter(([cat]) => rateScoreCategory(cat, genre, wb, kind)).map(([cat, comps]) => {
        const filled = comps.filter((c) => (scores[c] ?? "").trim() !== "").length;
        return (
        <div key={cat} className="rating-category">
          <div className="flex items-center gap-2 mb-2">
            <p className="text-xs font-semibold uppercase tracking-widest"
              style={{ color: "var(--color-muted)" }}>
              {cat}
            </p>
            <span
              className="text-[10px] font-semibold tabular-nums px-1.5 rounded-full"
              style={{
                background: filled === comps.length ? "var(--color-sage-light)" : "var(--color-surface-2)",
                color: filled === comps.length ? "var(--color-sage)" : "var(--color-faint)",
              }}
            >
              {filled}/{comps.length}
            </span>
            {filled === comps.length && (
              <button type="button" className="ml-auto text-xs font-semibold text-(--color-sage) min-h-10"
                aria-expanded={!folded.includes(cat)} aria-label={`Toggle ${cat}`}
                onClick={() => setFolded(old => old.includes(cat) ? old.filter(c => c !== cat) : [...old, cat])}>
                {folded.includes(cat) ? "Show" : "Collapse"}
              </button>
            )}
          </div>
          <div
            hidden={filled === comps.length && folded.includes(cat)}
            className="grid gap-x-6 gap-y-3"
            style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(15rem, 100%), 1fr))" }}
          >
            {comps.map((comp) => (
              <ScoreScale
                key={comp}
                label={componentLabel(comp, kind)}
                value={scores[comp] ?? ""}
                onChange={(raw) => onChange(comp, clampScoreInput(raw))}
                optional={OPTIONAL_COMPONENTS_BY_KIND[kind].has(comp)}
              />
            ))}
          </div>
        </div>
        );
      })}
    </div>
  );
}

/* ── Main component ─────────────────────────────────────────────────────── */

export type AddBookSeed = {
  words?: number;
  kind: BookKind;
  title: string;
  author: string;
  genre: string;
  series: string;
  seriesNumber: number | null;
};

export default function AddBookClient({
  validGenres: initialGenres,
  showImportHint = true,
  initialKind = "fiction",
  shelfCounts,
  seed,
}: {
  /** A book to rank, from Stats' "Rank it" on the current read (?title=…).
   *  Fills the details; a stored draft of the same book still wins. */
  seed?: AddBookSeed;
  categoryOrder: string[];
  validGenres: string[];
  /** The shelf read most — the form opens on it (a restored draft still wins). */
  initialKind?: BookKind;
  /** Books read per shelf, for the title menu. */
  shelfCounts?: Partial<Record<BookKind, number>>;
  /** The "Import your library" nudge — only for a reader who hasn't
   *  ranked anything yet; the server decides from their library size. */
  showImportHint?: boolean;
}) {
  // Fiction vs nonfiction — drives the component set, the genre field, and the
  // target table.
  const router = useRouter();
  const [kind, setKind] = useState<BookKind>(initialKind);
  const categories = COMPONENT_CATEGORIES_BY_KIND[kind];
  // Quick (one score per category) opens first for a reader with a small
  // library; a restored draft scored part by part opens on Detailed.
  const [mode, setMode] = useState<RatingMode>(
    openingRatingMode((shelfCounts?.fiction ?? 0) + (shelfCounts?.nonfiction ?? 0)));

  // Lookup state
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupResult, setLookupResult] = useState<LookupResult | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  // Form state
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  // Grows when the reader makes a genre from here (GenreSheet).
  const [validGenres, setValidGenres] = useState(initialGenres);
  const [newGenre, setNewGenre] = useState(false);
  const [genre, setGenre] = useState(validGenres[0] ?? "");
  const [series, setSeries] = useState("");
  const [seriesNumber, setSeriesNumber] = useState<number | null>(null);
  const [words, setWords] = useState(0);
  const [yearRead, setYearRead] = useState(new Date().getFullYear());
  const [monthRead, setMonthRead] = useState(new Date().getMonth() + 1);
  const [scores, setScores] = useState<Record<string, string>>(defaultScores(initialKind));
  const [prefilled, setPrefilled] = useState(false);
  // The title + author the jacket preview shows — settled 700ms after typing
  // stops, so a cover is looked up once per book, not once per keystroke.
  const [coverFor, setCoverFor] = useState<{ title: string; author: string } | null>(null);
  useEffect(() => {
    const t = title.trim(), a = author.trim();
    const id = setTimeout(() => setCoverFor(t.length >= 2 && a.length >= 2 ? { title: t, author: a } : null), 700);
    return () => clearTimeout(id);
  }, [title, author]);
  // Set when the form came back from a stored draft, so the reader is told these
  // are their own earlier answers rather than finding the boxes mysteriously full.
  const [restored, setRestored] = useState<number | null>(null);

  function changeKind(k: BookKind) {
    setKind(k);
    setScores(defaultScores(k));
    setSaveError(null);
  }

  /* ── Keep a half-rated book across navigations ────────────────────────────
     Rating a book is the heaviest entry in the app — 14 component boxes plus the
     metadata — and all of it used to die on any unmount: a nav click, a reload, a
     back gesture, or an expired session bouncing the reader to /login mid-entry.
     There is no partial save to fall back on (`add_book` refuses a book missing
     any required component), so the draft IS the protection.

     Declared before the hydrate effect below, and that order is load-bearing:
     effects run in declaration order, so on the pass where hydrate restores, this
     one has already run and skipped. Declared after, it would run in that same
     pass still holding the empty form and write a blank draft straight over the
     one hydrate had just read. */
  const hydrated = useRef(false);
  useEffect(() => {
    if (!hydrated.current) return;
    const draft = {
      kind, title, author, genre, series, seriesNumber,
      words, yearRead, monthRead, scores, prefilled,
    };
    // An untouched form has nothing to protect, and storing a blank would let a
    // later visit "restore" emptiness over nothing.
    if (isEmptyAddBookDraft(draft)) {
      clearAddBookDraft();
      return;
    }
    writeAddBookDraft(draft);
  }, [kind, title, author, genre, series, seriesNumber, words, yearRead, monthRead,
      scores, prefilled]);

  useEffect(() => {
    if (hydrated.current) return;
    hydrated.current = true;
    const d = readAddBookDraft(
      (k) => Object.values(COMPONENT_CATEGORIES_BY_KIND[k]).flat(),
      validGenres
    );
    /* eslint-disable react-hooks/set-state-in-effect --
       Restoring editable state from an external store (sessionStorage) once on
       mount is the case the rule can't tell apart from deriving state from props,
       and it is the one React allows. It can't move to a lazy useState
       initializer: the page is server-rendered, so reading storage during the
       first client render would make that render disagree with the server's
       markup. These run once, behind the ref guard, in one batch. */
    const hasDraft = d && !isEmptyAddBookDraft(d);
    const sameBook = hasDraft && seed && d.kind === seed.kind && d.title === seed.title &&
      (!d.author || !seed.author || d.author === seed.author);
    if (seed && !sameBook && (!hasDraft || window.confirm(
      `Replace your draft for ${d.title || "an untitled book"} with ${seed.title}? Cancel to keep editing your draft.`
    ))) {
      setKind(seed.kind);
      setTitle(seed.title);
      setAuthor(seed.author);
      if (seed.kind === "fiction" && seed.genre && validGenres.includes(seed.genre)) setGenre(seed.genre);
      setSeries(seed.series);
      setSeriesNumber(seed.seriesNumber);
      setWords(seed.words ?? 0);
      setScores(defaultScores(seed.kind));
    } else if (d && !isEmptyAddBookDraft(d)) {
      setKind(d.kind);
      setTitle(d.title);
      setAuthor(d.author);
      // The codec has already dropped a genre the reader no longer has; fall back
      // to the same default a fresh form uses rather than an empty select.
      setGenre(d.genre || validGenres[0] || "");
      setSeries(d.series);
      setSeriesNumber(d.seriesNumber);
      setWords(d.words);
      setYearRead(d.yearRead);
      setMonthRead(d.monthRead);
      // Merged onto a full set of boxes for the restored kind, so a component
      // added since the draft was written still gets an (empty) input.
      setScores({ ...defaultScores(d.kind), ...d.scores });
      if (hasDetail(COMPONENT_CATEGORIES_BY_KIND[d.kind], d.scores)) setMode("detailed");
      setPrefilled(d.prefilled);
      setRestored(scoredCount(d));
    }
    /* eslint-enable react-hooks/set-state-in-effect */
    // Mount-only: the ref guard makes it run once, and `validGenres` is a server
    // prop that doesn't change for this page's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Save state
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // The live preview's standing, so the page's buttons can wear the tier the
  // book would land in (only while it has scores; sage otherwise).
  const [liveStanding, setLiveStanding] = useState<BookStanding | null>(null);
  const [savedBook, setSavedBook] = useState<SavedBook | null>(null);

  // Background cohort re-prediction (fiction only): the add returns instantly and
  // we poll for the report. pollIdRef supersedes an in-flight poll if the user
  // adds another book before the previous cohort pass reports back.
  const [repredictStatus, setRepredictStatus] = useState<"idle" | "running" | "done">("idle");
  const [repredictReport, setRepredictReport] = useState<RepredictReport | null>(null);
  const pollIdRef = useRef(0);

  async function pollRepredict(token: string) {
    const myId = ++pollIdRef.current; // supersede any earlier poll
    setRepredictReport(null);
    setRepredictStatus("running");
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    for (let i = 0; i < 60; i++) {
      if (pollIdRef.current !== myId) return; // a newer add took over
      try {
        const poll = await fetchRepredictRecent(token);
        if (poll.status === "done") {
          if (pollIdRef.current !== myId) return;
          setRepredictReport(poll.report);
          setRepredictStatus(poll.report ? "done" : "idle");
          return;
        }
      } catch {
        // transient network hiccup — keep polling
      }
      await sleep(1500);
    }
    if (pollIdRef.current === myId) setRepredictStatus("idle"); // timed out; hide
  }

  function handleScoreChange(comp: string, val: string) {
    setScores((prev) => ({ ...prev, [comp]: val }));
  }

  async function handleLookup() {
    if (!title.trim()) {
      setLookupError("Enter a title first.");
      return;
    }
    setLookupLoading(true);
    setLookupError(null);
    setLookupResult(null);
    try {
      const result = await lookupBook(title.trim(), author.trim() || undefined);
      setLookupResult(result);
    } catch (e: unknown) {
      setLookupError(e instanceof Error ? e.message : "Look-up failed.");
    } finally {
      setLookupLoading(false);
    }
  }

  function applyLookup() {
    if (!lookupResult) return;
    setTitle(lookupResult.title);
    setAuthor(lookupResult.author);
    if (lookupResult.genre && validGenres.includes(lookupResult.genre)) {
      setGenre(lookupResult.genre);
    }
    setWords(lookupResult.words ?? 0);
    setSeries(lookupResult.series ?? "");
    setSeriesNumber(lookupResult.series_number ?? null);
    setPrefilled(true);
    setLookupResult(null);
  }

  /** A scanned barcode names the book; anything filled in for another one goes. */
  function applyScan(book: { title: string; author: string }) {
    setTitle(book.title);
    setAuthor(book.author);
    setSeries("");
    setSeriesNumber(null);
    setWords(0);
    setPrefilled(false);
    setLookupResult(null);
    setLookupError(null);
  }

  function clearLookup() {
    setLookupResult(null);
    setLookupError(null);
  }

  // A genre without worldbuilding is never asked for it, and any worldbuilding
  // typed before the genre changed is dropped rather than saved (it would be
  // masked to "not scored" anyway).
  const wb = useWorldbuildingGenres();
  const dropWorldbuilding = kind === "fiction" && !genreHasWorldbuilding(genre, wb, kind);
  const withoutWb = (p: Record<string, number>) => {
    if (!dropWorldbuilding) return p;
    const out = { ...p };
    for (const c of WB_COMPONENTS) delete out[c];
    return out;
  };
  const previewScores = useMemo(
    () => withoutWb(parseScores(scores)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scores, dropWorldbuilding],
  );
  const buttonStyle = tierButtonStyle(Object.keys(previewScores).length > 0 ? liveStanding : null);
  const requiredComps = useMemo(
    () => Object.values(categories).flat().filter((c) => !OPTIONAL_COMPONENTS_BY_KIND[kind].has(c)),
    [categories, kind],
  );

  // Progress counts what the open form asks for: categories, or their parts.
  const needed = mode === "quick" ? requiredCategories(categories, requiredComps).length : requiredComps.length;
  const rated = mode === "quick"
    ? needed - missingCategories(categories, requiredComps, previewScores).length
    : requiredComps.filter(c => previewScores[c] !== undefined).length;
  const detailsRef = useRef<HTMLHeadingElement>(null);
  const ratingsRef = useRef<HTMLHeadingElement>(null);
  const finishRef = useRef<HTMLHeadingElement>(null);
  function jump(target: HTMLHeadingElement | null) {
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "start" });
  }

  async function handleSubmit() {
    if (saving) return;
    requestAnimationFrame(() => jump(finishRef.current));
    // A new book must have every required rating (worldbuilding is optional
    // for fiction; nonfiction has no optional components). Empty boxes are
    // never silently saved as 0 — block and name what's missing.
    const parsedScores = withoutWb(parseScores(scores));
    const required = Object.values(categories).flat()
      .filter((c) => !OPTIONAL_COMPONENTS_BY_KIND[kind].has(c));
    const missing = required.filter((c) => parsedScores[c] === undefined);
    if (missing.length > 0) {
      const names = mode === "quick" ? missingCategories(categories, required, parsedScores)
        : missing.map((c) => componentLabel(c, kind));
      setSaveError(`Missing required score(s): ${names.join(", ")}.`);
      return;
    }

    setSaving(true);
    setSaveError(null);
    try {
      const common = {
        title,
        author,
        scores: parsedScores,
        series: series.trim() || undefined,
        series_number: seriesNumber ?? undefined,
        words: words > 0 ? words : undefined,
        year_read: yearRead,
        read_month: monthRead,
      };
      const result: AddBookResult = kind === "nonfiction"
        ? await addNonfictionBook(common)
        : await addBook({ ...common, genre });
      if (!result.ok) throw new Error(result.message || "Could not add book.");
      setSavedBook({
        title: title.trim(), author: author.trim(), kind, scores: parsedScores, standing: result.standing ?? null,
      });
      // Invalidate cached Taste Lab and To-Read pages before the reader returns.
      router.refresh();
      const handle = result.repredict;

      // Fiction adds fire a background cohort re-prediction; poll for its report.
      if (handle && handle.status === "running") {
        void pollRepredict(handle.token);
      } else {
        pollIdRef.current += 1; // cancel any in-flight poll
        setRepredictStatus("idle");
        setRepredictReport(null);
      }

      // Reset form. The book is in the library now, so the draft has nothing left
      // to protect — and leaving it would restore the book they just added.
      clearAddBookDraft();
      setRestored(null);
      clearLookup();
      setLiveStanding(null);
      setCoverFor(null);
      setTitle("");
      setAuthor("");
      setGenre(validGenres[0] ?? "");
      setSeries("");
      // Was omitted here, so a volume number picked up by a metadata lookup
      // survived the reset and rode along on the NEXT book — which has no series
      // number input of its own, so nothing on screen showed it. `add_book` does
      // not require a series alongside it, so that book stored a series_number
      // with a null series.
      setSeriesNumber(null);
      setWords(0);
      setYearRead(new Date().getFullYear());
      setMonthRead(new Date().getMonth() + 1);
      setScores(defaultScores(kind));
      setPrefilled(false);
    } catch (e: unknown) {
      setSaveError(e instanceof Error ? e.message : "Could not add book.");
    } finally {
      setSaving(false);
    }
  }

  if (savedBook) return (
    <FinishedBook book={savedBook} onAnother={() => {
      pollIdRef.current += 1;
      setRepredictStatus("idle");
      setRepredictReport(null);
      setSavedBook(null);
      requestAnimationFrame(() => jump(detailsRef.current));
    }}>
      {repredictStatus === "running" && (
        <div className="rounded-lg px-4 py-3 mb-4"
          style={{ background: "var(--color-surface-2)", border: "1px solid var(--color-rule)" }}>
          {/* The backend reports only pending/done for this pass — no partial
              count exists to drive a percentage, so the bar is indeterminate. */}
          <ProgressBar
            label="Updating related recommendations…"
            hint="Your book is already saved — this runs in the background and reports below."
          />
        </div>
      )}
      {repredictStatus === "done" && repredictReport && (
        <RepredictPanel report={repredictReport} />
      )}
    </FinishedBook>
  );

  return (
    <div className="entry-form">
      {/* Page header */}
      <div className="mb-6">
        <KindTitle
          className="font-display text-3xl font-bold leading-tight"
          style={{ color: "var(--color-ink)" }}
          value={kind}
          onChange={(k) => changeKind(k as BookKind)}
          counts={shelfCounts}
        >
          Add a Book
        </KindTitle>
        <p className="mt-1 text-sm" style={{ color: "var(--color-muted)" }}>
          {kind === "nonfiction"
            ? "Scores are 0–10 across Substance / Reasoning / Exposition / Aesthetics / Impact."
            : "Scores are 0–10. Worldbuilding is only asked for genres that have it."}
        </p>
      </div>

      {/* Says so when the form came back from a draft, rather than letting the
          reader wonder why the boxes are full. Dismissible: it has done its job
          once it has been read. */}
      {restored !== null && (
        <div className="flex items-start justify-between gap-3 mb-6">
          <p className="text-sm" style={{ color: "var(--color-sage)" }}>
            Picked up where you left off — this book was still half-entered
            {restored > 0 ? ` (${restored} score${restored === 1 ? "" : "s"} filled in)` : ""}.
          </p>
          <button
            onClick={() => setRestored(null)}
            className="text-xs font-medium shrink-0"
            style={{ color: "var(--color-muted)" }}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Onboarding shortcut — bulk-import instead of adding one at a time.
          Shown only to a reader with no ranked books yet. */}
      {showImportHint && (
        <Link
          href="/import"
          className="block rounded-lg px-4 py-3 mb-6 text-sm no-underline transition-colors"
          style={{ background: "var(--color-sage-light)", color: "var(--color-sage)", border: "1px solid var(--color-sage)" }}
        >
          New here?{" "}
          <span className="font-semibold">Import your Goodreads or StoryGraph library</span>{" "}
          to rank many books at once instead of adding them one by one →
        </Link>
      )}


      <nav aria-label="Add a book steps" className="entry-progress">
        <button onClick={() => jump(detailsRef.current)}>Book details</button>
        <button onClick={() => jump(ratingsRef.current)}>Ratings <span>{rated}/{needed}</span></button>
        <button onClick={() => jump(finishRef.current)}>Finish</button>
        <progress aria-label="Required ratings completed" value={rated} max={needed} />
      </nav>
      {/* ── Book details ── type a title, then Look up fills the rest ─────── */}
      <section
        className="rounded-xl p-5 mb-6"
        style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
      >
        <h2 ref={detailsRef} tabIndex={-1} className="section-title entry-step mb-4">Book details</h2>
        {prefilled && (
          <p className="text-xs mb-4 px-3 py-2 rounded-lg"
            style={{ background: "var(--color-sage-light)", color: "var(--color-sage)" }}>
            Metadata pre-filled from look-up — all fields are editable.
          </p>
        )}

        {coverFor && (
          <div className="flex items-center gap-4 mb-5">
            <BookCover key={`${coverFor.title}|${coverFor.author}`} title={coverFor.title} author={coverFor.author} className="w-16 sm:w-20" />
            <div className="min-w-0">
              <p className="font-display text-xl font-bold leading-tight" style={{ color: "var(--color-ink)" }}>{coverFor.title}</p>
              <p className="text-sm mt-0.5" style={{ color: "var(--color-muted)" }}>{coverFor.author}</p>
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
          <div className="sm:col-span-2">
            <FieldLabel>Title</FieldLabel>
            <div className="flex gap-2">
              <div className="flex-1 min-w-0">
                <TextInput value={title} onChange={setTitle} placeholder="Book title" onEnter={() => { if (!lookupLoading) handleLookup(); }} />
              </div>
              <button
                type="button"
                onClick={handleLookup}
                disabled={lookupLoading}
                className="px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-50 transition-colors shrink-0"
                style={buttonStyle}
              >
                {lookupLoading ? "Looking up…" : "Look up"}
              </button>
            </div>
            <ScanBarcodeButton onFound={applyScan} className="mt-2" />
            {lookupLoading && (
              <ProgressBar
                className="mt-2"
                label="Looking up this book's metadata…"
              />
            )}

            {lookupError && (
              <div className="rounded-lg px-4 py-3 text-sm mt-2"
                style={{ background: "var(--color-danger-bg)", color: "var(--color-danger)", border: "1px solid var(--color-danger-border)" }}>
                {lookupError}
              </div>
            )}

            {lookupResult && (
              <div className="rounded-lg px-4 py-4 mt-3"
                style={{ background: "var(--color-sage-light)", border: "1px solid var(--color-sage)" }}>
                {lookupResult.source === "prediction" && (
                  <p className="text-xs font-semibold mb-2" style={{ color: "var(--color-sage)" }}>
                    ★ From your existing prediction — no new AI research
                  </p>
                )}
                <div className="flex items-start gap-3 mb-2">
                  <BookCover title={lookupResult.title} author={lookupResult.author} className="w-12" />
                  <div className="min-w-0">
                <p className="text-sm font-semibold mb-0.5" style={{ color: "var(--color-ink)" }}>
                  Found: <span className="font-bold">{lookupResult.title}</span> by {lookupResult.author}
                </p>
                <p className="text-xs mb-2" style={{ color: "var(--color-muted)" }}>
                  {lookupResult.genre ?? "(genre unknown)"} ·{" "}
                  {lookupResult.words ? `~${lookupResult.words.toLocaleString()} words` : "word count unknown"} ·{" "}
                  {lookupResult.series || "standalone"}
                </p>
                  </div>
                </div>
                {lookupResult.blurb && (
                  <p className="text-xs mb-3 italic" style={{ color: "var(--color-muted)" }}>
                    {lookupResult.blurb}
                  </p>
                )}
                <div className="flex gap-2">
                  <button
                    onClick={applyLookup}
                    className="px-3 py-1.5 rounded-lg text-sm font-semibold transition-colors"
                    style={buttonStyle}
                  >
                    ✓ Use this — fill the form
                  </button>
                  <button
                    onClick={clearLookup}
                    className="btn-quiet px-3 py-1.5 rounded-lg text-sm font-medium transition-colors"
                    style={{
                      color: "var(--color-muted)",
                    }}
                  >
                    ✗ Wrong book — clear
                  </button>
                </div>
              </div>
            )}
          </div>
          <div>
            <FieldLabel>Author</FieldLabel>
            <TextInput value={author} onChange={setAuthor} placeholder="Author name" />
          </div>
          {kind === "fiction" && (
            <div>
              <FieldLabel>Genre</FieldLabel>
              <select
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-sm border focus:outline-none focus:ring-2"
                style={inputStyle}
              >
                {validGenres.map((g) => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
              <button type="button" onClick={() => setNewGenre(true)}
                className="text-xs font-medium underline underline-offset-2 mt-1.5 py-1"
                style={{ color: "var(--color-sage)" }}>
                New genre
              </button>
              {newGenre && (
                <GenreSheet kind="fiction" onClose={() => setNewGenre(false)}
                  onDone={(name) => {
                    setNewGenre(false);
                    if (!name) return;
                    setValidGenres((gs) => [...new Set([...gs, name])].sort());
                    setGenre(name);
                  }} />
              )}
            </div>
          )}
          <div>
            <FieldLabel>Series (optional)</FieldLabel>
            <TextInput value={series} onChange={setSeries} placeholder="e.g. The Kingkiller Chronicle #1" />
          </div>
          <div>
            <FieldLabel>Word count (optional estimate)</FieldLabel>
            <NumberInput value={words} onChange={setWords} min={0} step={1000} />
          </div>
          <div>
            <FieldLabel>Year read</FieldLabel>
            <NumberInput value={yearRead} onChange={(v) => setYearRead(Math.round(v))} min={1900} max={2100} step={1} />
          </div>
          <div>
            <FieldLabel>Month read</FieldLabel>
            <select
              value={monthRead}
              onChange={(e) => setMonthRead(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg text-sm border focus:outline-none focus:ring-2"
              style={inputStyle}
            >
              {MONTHS.map((m, i) => (
                <option key={m} value={i + 1}>{m}</option>
              ))}
            </select>
          </div>
        </div>

      </section>
      <section className="entry-ratings">
        {/* Component scores */}
        <div
          className="pt-5"
          style={{ borderTop: "1px solid var(--color-rule)" }}
        >
          <h2 ref={ratingsRef} tabIndex={-1} className="section-title entry-step mb-3">Ratings</h2>
          <ViewModeButtons modes={RATING_MODES} value={mode} onChange={setMode} ariaLabel="Rating form" className="mb-3" />
          {mode === "quick" ? (
            <>
              <p className="text-sm mb-4 text-(--color-muted)">One score per category. You can add detail later in Rankings.</p>
              <QuickScores categories={categories} scores={scores} kind={kind} genre={genre}
                onScores={(changed) => setScores((prev) => ({ ...prev, ...changed }))} />
            </>
          ) : (
            <ScoreGrid key={kind} categories={categories} scores={scores} onChange={handleScoreChange} kind={kind} genre={genre} />
          )}
          {/* Pinned while scoring: where the book would land, live. */}
          <div className="score-dock">
            <StandingPreview kind={kind} genre={genre} scores={previewScores} required={requiredComps} onStanding={setLiveStanding} />
          </div>
        </div>
      </section>

      <h2 ref={finishRef} tabIndex={-1} className="section-title entry-step mb-2">Finish</h2>
      <p className="text-sm mb-3 text-(--color-muted)">
        {!title.trim() || !author.trim() ? "Enter a title and author to save." : rated === needed
          ? "All required ratings entered." : `${needed - rated} required rating${needed - rated === 1 ? "" : "s"} remaining.`}
      </p>
      {/* Save feedback */}
      {saveError && (
        <div role="alert" className="rounded-lg px-4 py-3 text-sm mb-4"
          style={{ background: "var(--color-danger-bg)", color: "var(--color-danger)", border: "1px solid var(--color-danger-border)" }}>
          {saveError}
        </div>
      )}
      <div className="entry-save">
        <button
          onClick={handleSubmit}
          disabled={saving || !title.trim() || !author.trim()}
          className="w-full px-6 py-3 rounded-xl font-semibold text-sm disabled:opacity-40 transition-colors"
          style={buttonStyle}
        >
          {saving ? "Adding…" : "Add book to ledger"}
        </button>
      </div>
    </div>
  );
}
