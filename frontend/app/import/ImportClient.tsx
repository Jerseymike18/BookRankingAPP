"use client";

import { WB_COMPONENTS, genreHasWorldbuilding, rateScoreCategory, useWorldbuildingGenres } from "@/lib/worldbuilding";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  importLibraryCsv,
  fetchImportStaging,
  fetchImportStatus,
  rerunImportEnrichment,
  updateImportStagingRow,
  deleteImportStagingRow,
  commitImport,
  deleteImportBatch,
  addBook,
  addNonfictionBook,
} from "@/lib/api";
import type { BookStanding } from "@/lib/api";
import type {
  ImportStagingRow,
  ImportUploadResult,
  ImportCommitResult,
  BookKind,
} from "@/lib/types";
import { componentLabel } from "@/lib/format";
import { commitLabel, committedText, importSourceName, isCommittable, uploadNotes } from "@/lib/import-source";
import { RATING_MODES, missingCategories, type RatingMode } from "@/lib/quick-rating";
import QuickScores from "@/components/QuickScores";
import { ViewModeButtons } from "@/components/Switches";
import { StandingPreview } from "@/components/StandingPreview";
import { tierButtonStyle } from "@/lib/tier-tint";
import { ProgressBar } from "@/components/ProgressBar";
import { Skeleton, SkeletonText } from "@/components/Skeleton";
import Glyph from "@/components/Glyph";

type Phase = "loading" | "upload" | "review" | "committed" | "rank";
type Kind = "fiction" | "nonfiction";

const SHELF_ORDER: ImportStagingRow["shelf"][] = ["to-read", "currently-reading", "did-not-finish", "read"];
const SHELF_LABEL: Record<ImportStagingRow["shelf"], string> = {
  "to-read": "To read",
  "currently-reading": "Currently reading",
  "did-not-finish": "Did not finish",
  read: "Read",
};
const SHELF_NOTE: Record<ImportStagingRow["shelf"], string> = {
  "to-read": "Added to your predictions on commit.",
  "currently-reading": "Added to your predictions on commit.",
  "did-not-finish": "Added to Did Not Finish on commit. Check the year you stopped.",
  read: "Score each to add it to your library.",
};

const MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

const errorBox: React.CSSProperties = { background: "var(--color-danger-bg)", color: "var(--color-danger)", border: "1px solid var(--color-danger-border)" };
const cardStyle: React.CSSProperties = { background: "var(--color-surface)", boxShadow: "var(--shadow-card)" };
const inputStyle: React.CSSProperties = {
  background: "var(--color-surface-2)", border: "1px solid transparent",
  color: "var(--color-ink)", fontFamily: "var(--font-body)",
};

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/* ── Component score schema ── mirrors AddBookClient / db_write (the canonical
   source). Duplicated (not shared) so this onboarding flow stays self-contained
   and can't regress the Add-a-Book page; keep in sync if the schema changes. ── */

const COMPONENT_CATEGORIES_BY_KIND: Record<BookKind, Record<string, string[]>> = {
  fiction: {
    Story: ["Plot", "Entertainment", "Action", "Ending"],
    Character: ["Depth", "Emotional Impact", "Motivations"],
    Aesthetics: ["Prose", "Narration"],
    Theme: ["Insights", "Thought-Provokingness"],
    Worldbuilding: ["Depth2", "Integration", "Originality"],
  },
  nonfiction: {
    Substance: ["Informativeness", "Accuracy", "Originality"],
    Reasoning: ["Argumentation", "Evidence"],
    Exposition: ["Clarity", "Structure"],
    Aesthetics: ["Prose", "Voice"],
    Impact: ["Insights", "Thought-Provokingness", "Entertainment"],
  },
};
const OPTIONAL_COMPONENTS_BY_KIND: Record<BookKind, Set<string>> = {
  fiction: new Set(["Depth2", "Integration", "Originality"]),
  nonfiction: new Set(),
};
const SCORE_INPUT_RE = /^-?\d*\.?\d*$/;

function defaultScores(kind: BookKind): Record<string, string> {
  return Object.fromEntries(
    Object.values(COMPONENT_CATEGORIES_BY_KIND[kind]).flat().map((c) => [c, ""]),
  );
}
function clampScoreInput(raw: string): string {
  const t = raw.trim();
  if (t === "") return raw;
  const v = parseFloat(t);
  if (isNaN(v)) return raw;
  const c = Math.min(10, Math.max(0, v));
  return c === v ? raw : String(c);
}
function parseScores(raw: Record<string, string>): Record<string, number> {
  const parsed: Record<string, number> = {};
  for (const [comp, str] of Object.entries(raw)) {
    const t = str.trim();
    if (t === "") continue;
    const v = parseFloat(t);
    if (isNaN(v)) continue;
    parsed[comp] = Math.min(10, Math.max(0, v));
  }
  return parsed;
}

function ScoreGrid({
  categories, scores, onChange, kind, genre,
}: {
  categories: Record<string, string[]>;
  scores: Record<string, string>;
  onChange: (comp: string, val: string) => void;
  kind: BookKind;
  /** A genre without worldbuilding isn't asked for it. */
  genre: string;
}) {
  const wb = useWorldbuildingGenres();
  return (
    <div className="space-y-5">
      {Object.entries(categories).filter(([cat]) => rateScoreCategory(cat, genre, wb, kind)).map(([cat, comps]) => (
        <div key={cat}>
          <p className="text-xs font-semibold uppercase tracking-widest mb-2" style={{ color: "var(--color-muted)" }}>
            {cat}
          </p>
          <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(9rem, 1fr))" }}>
            {comps.map((comp) => (
              <div key={comp}>
                <label className="block text-xs mb-1" style={{ color: "var(--color-muted)" }}>
                  {componentLabel(comp, kind)}
                </label>
                <input
                  type="number"
                  min={0}
                  max={10}
                  step={0.1}
                  value={scores[comp] ?? ""}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw === "" || SCORE_INPUT_RE.test(raw)) onChange(comp, raw);
                  }}
                  onBlur={(e) => onChange(comp, clampScoreInput(e.target.value))}
                  className="w-full px-2 py-1.5 rounded-lg text-sm border focus:outline-none focus:ring-2"
                  style={inputStyle}
                />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ── One reviewable row ───────────────────────────────────────────────────── */

function RowCard({
  row, fictionGenres, nonfictionGenres, onKind, onGenre, onYear, onDrop,
}: {
  row: ImportStagingRow;
  fictionGenres: string[];
  nonfictionGenres: string[];
  onKind: (id: string, kind: Kind) => void;
  onGenre: (id: string, genre: string | null) => void;
  /** The year a did-not-finish book was abandoned. */
  onYear: (id: string, year: number | null) => void;
  onDrop: (id: string) => void;
}) {
  const genres = row.kind === "nonfiction" ? nonfictionGenres : fictionGenres;
  const meta = [
    row.author,
    row.series ? `${row.series}${row.series_number ? ` #${row.series_number}` : ""}` : null,
    row.words ? `~${row.words.toLocaleString()} words` : null,
  ].filter(Boolean).join(" · ");

  return (
    <div className="rounded-lg px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2" style={cardStyle}>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold truncate" style={{ color: "var(--color-ink)" }}>{row.title}</span>
          {row.goodreads_rating != null && (
            <span className="shrink-0 text-xs tabular-nums" style={{ color: "var(--color-faint)" }}>
              ★ {row.goodreads_rating}/5
            </span>
          )}
        </div>
        {meta && <div className="text-xs truncate" style={{ color: "var(--color-muted)" }}>{meta}</div>}
        {row.enrich_state === "pending" && <div className="text-xs" style={{ color: "var(--color-faint)" }}>classifying…</div>}
        {row.enrich_state === "error" && (
          <div className="text-xs" style={{ color: "var(--color-spine-c)" }}>couldn&apos;t auto-classify — set kind + genre</div>
        )}
      </div>

      <div className="flex gap-0.5 p-0.5 rounded-lg shrink-0" style={{ background: "var(--color-surface-2)" }}>
        {(["fiction", "nonfiction"] as Kind[]).map((k) => (
          <button
            key={k}
            onClick={() => onKind(row.id, k)}
            className="px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors"
            style={{
              background: row.kind === k ? "var(--color-surface)" : "transparent",
              color: row.kind === k ? "var(--color-sage)" : "var(--color-muted)",
            }}
          >
            {k}
          </button>
        ))}
      </div>

      <select
        value={row.genre ?? ""}
        onChange={(e) => onGenre(row.id, e.target.value || null)}
        className="px-2 py-1.5 rounded-lg text-xs border focus:outline-none focus:ring-2 shrink-0"
        style={{ ...inputStyle, maxWidth: "12rem" }}
      >
        <option value="">— set genre —</option>
        {genres.map((g) => <option key={g} value={g}>{g}</option>)}
      </select>

      {row.shelf === "did-not-finish" && (
        <input
          type="number" min={1900} max={2100} step={1}
          defaultValue={row.year_read ?? ""}
          placeholder="Year"
          aria-label={`Year you stopped reading ${row.title}`}
          onBlur={(e) => {
            const y = parseInt(e.target.value, 10);
            const year = Number.isNaN(y) ? null : y;
            if (year !== row.year_read) onYear(row.id, year);
          }}
          className="px-2 py-1.5 rounded-lg text-xs tabular-nums border focus:outline-none focus:ring-2 shrink-0"
          style={{ ...inputStyle, width: "5rem" }}
        />
      )}

      <button
        onClick={() => onDrop(row.id)}
        aria-label="Remove from import"
        className="shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-md transition-colors"
        style={{ color: "var(--color-muted)", border: "1px solid var(--color-rule)" }}
      >
        <Glyph name="close" size={12} />
      </button>
    </div>
  );
}

/* ── Rank one read book (mini Add-a-Book) ─────────────────────────────────── */

function RankCard({
  row, fictionGenres, nonfictionGenres, mode, onMode, onSaved, onSkip,
}: {
  row: ImportStagingRow;
  /** Quick or Detailed — held by the page, so it carries to the next book. */
  mode: RatingMode;
  onMode: (m: RatingMode) => void;
  fictionGenres: string[];
  nonfictionGenres: string[];
  onSaved: (id: string) => void;
  onSkip: (id: string) => void;
}) {
  const [kind, setKind] = useState<Kind>(row.kind ?? "fiction");
  const [genre, setGenre] = useState<string>(row.genre ?? "");
  const wb = useWorldbuildingGenres();
  const [year, setYear] = useState<number>(row.year_read ?? new Date().getFullYear());
  // A book dated only by year has no month to offer; this month would be a guess.
  const [month, setMonth] = useState<number | null>(
    row.read_month ?? (row.year_read ? null : new Date().getMonth() + 1));
  const [words, setWords] = useState<number>(row.words ?? 0);
  const [scores, setScores] = useState<Record<string, string>>(defaultScores(kind));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const categories = COMPONENT_CATEGORIES_BY_KIND[kind];
  const genres = kind === "fiction" ? fictionGenres : nonfictionGenres;
  const parsedScores = useMemo(() => parseScores(scores), [scores]);
  // The live preview's standing tints the card's add button with the tier the
  // book would land in (sage until it has a score).
  const [liveStanding, setLiveStanding] = useState<BookStanding | null>(null);
  const addButtonStyle = tierButtonStyle(Object.keys(parsedScores).length > 0 ? liveStanding : null);
  const requiredComps = useMemo(
    () => Object.values(categories).flat().filter((c) => !OPTIONAL_COMPONENTS_BY_KIND[kind].has(c)),
    [categories, kind],
  );

  function changeKind(k: Kind) {
    setKind(k);
    setScores(defaultScores(k));
    const list = k === "fiction" ? fictionGenres : nonfictionGenres;
    setGenre(genre && list.includes(genre) ? genre : list.length === 1 ? list[0] : "");
    setError(null);
  }

  async function save() {
    const parsed = parseScores(scores);
    // Worldbuilding typed before the genre changed to one without it is dropped.
    if (kind === "fiction" && !genreHasWorldbuilding(genre, wb, kind)) {
      for (const c of WB_COMPONENTS) delete parsed[c];
    }
    const required = Object.values(categories).flat().filter((c) => !OPTIONAL_COMPONENTS_BY_KIND[kind].has(c));
    const missing = required.filter((c) => parsed[c] === undefined);
    if (missing.length > 0) {
      const names = mode === "quick" ? missingCategories(categories, required, parsed)
        : missing.map((c) => componentLabel(c, kind));
      setError(`Missing required score(s): ${names.join(", ")}.`);
      return;
    }
    if (kind === "fiction" && !genre) {
      setError("Pick a genre first.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const common = {
        title: row.title,
        author: row.author ?? "",
        scores: parsed,
        series: row.series ?? undefined,
        series_number: row.series_number ?? undefined,
        words: words > 0 ? words : undefined,
        year_read: year,
        read_month: month,
      };
      if (kind === "nonfiction") {
        await addNonfictionBook(common);
      } else {
        await addBook({ ...common, genre });
      }
      // Added to the library — remove it from the import backlog.
      try {
        await deleteImportStagingRow(row.id);
      } catch {
        /* the book is saved; a lingering staging row is harmless */
      }
      onSaved(row.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add book.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-xl p-5" style={cardStyle}>
      <div className="flex items-baseline justify-between gap-3 mb-4">
        <h2 className="font-display font-semibold text-lg" style={{ color: "var(--color-ink)" }}>{row.title}</h2>
        {row.goodreads_rating != null && (
          <span className="shrink-0 text-xs tabular-nums" style={{ color: "var(--color-faint)" }}>
            you rated it ★ {row.goodreads_rating}/5 on {importSourceName(row.source)}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-5">
        <div>
          <label className="block text-xs font-semibold uppercase tracking-widest mb-1" style={{ color: "var(--color-muted)" }}>Kind</label>
          <div className="flex gap-0.5 p-0.5 rounded-lg" style={{ background: "var(--color-surface-2)" }}>
            {(["fiction", "nonfiction"] as Kind[]).map((k) => (
              <button
                key={k}
                onClick={() => changeKind(k)}
                className="flex-1 px-2 py-1 rounded-md text-xs font-medium capitalize transition-colors"
                style={{ background: kind === k ? "var(--color-surface)" : "transparent", color: kind === k ? "var(--color-sage)" : "var(--color-muted)" }}
              >
                {k}
              </button>
            ))}
          </div>
        </div>
        {kind === "fiction" && (
          <div>
            <label className="block text-xs font-semibold uppercase tracking-widest mb-1" style={{ color: "var(--color-muted)" }}>Genre</label>
            <select value={genre} onChange={(e) => setGenre(e.target.value)}
              className="w-full px-3 py-2 rounded-lg text-sm border focus:outline-none focus:ring-2" style={inputStyle}>
              <option value="">— set genre —</option>
              {genres.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </div>
        )}
        <div>
          <label className="block text-xs font-semibold uppercase tracking-widest mb-1" style={{ color: "var(--color-muted)" }}>Year read</label>
          <input type="number" min={1900} max={2100} step={1} value={year}
            onChange={(e) => setYear(Math.round(parseFloat(e.target.value) || 0))}
            className="w-full px-3 py-2 rounded-lg text-sm border focus:outline-none focus:ring-2" style={inputStyle} />
        </div>
        <div>
          <label className="block text-xs font-semibold uppercase tracking-widest mb-1" style={{ color: "var(--color-muted)" }}>Month read</label>
          <select value={month ?? ""} onChange={(e) => setMonth(e.target.value ? Number(e.target.value) : null)}
            className="w-full px-3 py-2 rounded-lg text-sm border focus:outline-none focus:ring-2" style={inputStyle}>
            <option value="">Not sure</option>
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-semibold uppercase tracking-widest mb-1" style={{ color: "var(--color-muted)" }}>Words (est.)</label>
          <input type="number" min={0} step={1000} value={words || ""}
            onChange={(e) => setWords(Math.round(parseFloat(e.target.value) || 0))}
            placeholder="e.g. 150000"
            className="w-full px-3 py-2 rounded-lg text-sm border focus:outline-none focus:ring-2" style={inputStyle} />
        </div>
      </div>

      <div className="pt-4" style={{ borderTop: "1px solid var(--color-rule)" }}>
        <ViewModeButtons modes={RATING_MODES} value={mode} onChange={onMode} ariaLabel="Rating form" className="mb-4" />
        {mode === "quick" ? (
          <QuickScores categories={categories} scores={scores} kind={kind} genre={genre}
            onScores={(changed) => setScores((p) => ({ ...p, ...changed }))} />
        ) : (
          <ScoreGrid categories={categories} scores={scores} onChange={(c, v) => setScores((p) => ({ ...p, [c]: v }))} kind={kind} genre={genre} />
        )}
        <StandingPreview kind={kind} genre={genre} scores={parsedScores} required={requiredComps} onStanding={setLiveStanding} />
      </div>

      {error && <div className="rounded-lg px-4 py-3 text-sm mt-4" style={errorBox}>{error}</div>}

      <div className="flex items-center gap-3 mt-5">
        <button onClick={save} disabled={saving}
          className="px-5 py-2.5 rounded-xl font-semibold text-sm disabled:opacity-40 transition-colors"
          style={addButtonStyle}>
          {saving ? "Adding…" : "Add to library & next"}
        </button>
        <button onClick={() => onSkip(row.id)} disabled={saving}
          className="px-4 py-2 rounded-lg text-sm font-medium transition-colors"
          style={{ color: "var(--color-muted)", border: "1px solid var(--color-rule)" }}>
          Skip for now
        </button>
      </div>
    </section>
  );
}

/* ── Main ─────────────────────────────────────────────────────────────────── */

export default function ImportClient({
  fictionGenres, nonfictionGenres,
}: {
  fictionGenres: string[];
  nonfictionGenres: string[];
}) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ImportUploadResult | null>(null);

  const [batchId, setBatchId] = useState<string | null>(null);
  const [rows, setRows] = useState<ImportStagingRow[]>([]);
  const [enriching, setEnriching] = useState(false);
  const [enrichPending, setEnrichPending] = useState(0);
  const [enrichTotal, setEnrichTotal] = useState(0);
  // Rows still unclassified once a pass has stopped — either past the per-run cap,
  // or left behind by a run whose worker went away. Nothing re-runs on its own, so
  // this is what turns "the bar stopped moving" into a button.
  const [enrichStalled, setEnrichStalled] = useState(0);
  const [reEnriching, setReEnriching] = useState(false);
  const [rowError, setRowError] = useState<string | null>(null);

  const [committing, setCommitting] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [commitResult, setCommitResult] = useState<ImportCommitResult | null>(null);

  // Ranking mode
  const [backlog, setBacklog] = useState<ImportStagingRow[]>([]);
  const [rankIndex, setRankIndex] = useState(0);
  // A backlog is many books at once, so it opens on one score per category.
  const [ratingMode, setRatingMode] = useState<RatingMode>("quick");

  const pollRef = useRef(0);
  // Row edits still on their way to the server. Commit waits for them: it reads the
  // saved rows, so tapping it straight after an edit would otherwise use the old value.
  const rowSaves = useRef(new Set<Promise<boolean>>());

  // Resume on load: if the reader has staging rows from an earlier session (an
  // in-progress review, or a read-shelf ranking backlog), pick up there.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchImportStaging();
        if (cancelled) return;
        if (data.rows.length > 0) {
          setRows(data.rows);
          setBatchId(data.rows[0].batch_id ?? null);
          // Committing fans the to-read/currently-reading rows into
          // recommendations and leaves the `read` rows behind AS the ranking
          // backlog. So rows that are ALL `read` mean the commit already happened
          // and the reader was part-way through ranking — resuming them into
          // "review" dropped them on the wrong screen, showing genre/kind pickers
          // and a Commit button for books that are past both, with no way back to
          // the ranking list except pressing Commit again.
          const read = data.rows.filter((r) => r.shelf === "read");
          if (read.length === data.rows.length) {
            setBacklog(read);
            setRankIndex(0);
            setPhase("rank");
          } else {
            setPhase("review");
          }
          return;
        }
      } catch {
        /* ignore — fall through to the upload screen */
      }
      if (!cancelled) setPhase("upload");
    })();
    return () => { cancelled = true; };
  }, []);

  async function pollEnrichment(bid: string) {
    const myId = ++pollRef.current;
    for (let i = 0; i < 40; i++) {
      if (pollRef.current !== myId) return;
      try {
        const st = await fetchImportStatus(bid);
        const data = await fetchImportStaging(bid);
        if (pollRef.current !== myId) return;
        setRows(data.rows);
        const pending = st.by_enrich?.pending ?? 0;
        setEnrichPending(pending);
        if (!pending) { setEnriching(false); setEnrichStalled(0); return; }
      } catch {
        /* transient — keep polling */
      }
      await sleep(1500);
    }
    // Out of attempts with rows still pending. Before, this just stopped: the bar
    // froze part-way with no explanation and no route forward but classifying every
    // remaining book by hand. Say how many are left and offer to finish them.
    if (pollRef.current === myId) {
      setEnriching(false);
      try {
        const st = await fetchImportStatus(bid);
        setEnrichStalled(st.by_enrich?.pending ?? 0);
      } catch {
        /* leave the count at 0 rather than guess */
      }
    }
  }

  async function finishEnrichment() {
    if (!batchId) return;
    setReEnriching(true);
    setRowError(null);
    try {
      const res = await rerunImportEnrichment(batchId);
      setEnrichStalled(0);
      if (res.pending > 0) {
        // The pass runs in the background, so hand straight back to the poll that was
        // already driving the bar. The denominator is the whole remainder, not this
        // pass: the poll reads `by_enrich.pending` for the entire batch, so measuring
        // one pass would print a bar counting against a number the poll never uses.
        // A batch bigger than one pass therefore stalls with a smaller count and
        // offers the button again — which is the convergence, not a failure.
        setEnrichTotal(res.pending);
        setEnrichPending(res.pending);
        setEnriching(true);
        void pollEnrichment(batchId);
      }
    } catch (e) {
      setRowError(e instanceof Error ? e.message : "Could not classify the rest.");
    } finally {
      setReEnriching(false);
    }
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    try {
      const text = await file.text();
      const res = await importLibraryCsv(text, file.name);
      setSummary(res);
      setBatchId(res.batch_id);
      const data = await fetchImportStaging(res.batch_id);
      setRows(data.rows);
      setPhase("review");
      setEnrichStalled(0);
      if (res.enriching) {
        setEnriching(true);
        setEnrichPending(res.staged);
        // Frozen denominator for the progress bar: `pending` counts down from
        // here, so total − pending is the number actually classified so far.
        setEnrichTotal(res.staged);
        void pollEnrichment(res.batch_id);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  function patchLocal(id: string, patch: Partial<ImportStagingRow>) {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  /** Save one row edit; on failure put the row back and say why. */
  function saveRow(request: Promise<unknown>, undo: () => void, message: string) {
    const saving = request.then(() => true, (e) => {
      undo();
      setRowError(e instanceof Error ? e.message : message);
      return false;
    });
    rowSaves.current.add(saving);
    void saving.finally(() => rowSaves.current.delete(saving));
  }

  function onGenre(id: string, genre: string | null) {
    const prev = rows.find((r) => r.id === id)?.genre ?? null;
    patchLocal(id, { genre });
    saveRow(updateImportStagingRow(id, { genre }), () => patchLocal(id, { genre: prev }), "Could not save genre.");
  }

  function onKind(id: string, kind: Kind) {
    const row = rows.find((r) => r.id === id);
    if (!row) return;
    const list = kind === "fiction" ? fictionGenres : nonfictionGenres;
    const genre = row.genre && list.includes(row.genre) ? row.genre : list.length === 1 ? list[0] : null;
    const prev = { kind: row.kind, genre: row.genre };
    patchLocal(id, { kind, genre });
    saveRow(updateImportStagingRow(id, { kind, genre }), () => patchLocal(id, prev), "Could not save.");
  }

  function onYear(id: string, year: number | null) {
    const prev = rows.find((r) => r.id === id)?.year_read ?? null;
    patchLocal(id, { year_read: year });
    saveRow(updateImportStagingRow(id, { year_read: year }), () => patchLocal(id, { year_read: prev }), "Could not save the year.");
  }

  function onDrop(id: string) {
    const prev = rows;
    setRows((rs) => rs.filter((r) => r.id !== id));
    saveRow(deleteImportStagingRow(id), () => setRows(prev), "Could not remove.");
  }

  async function commit() {
    setCommitting(true);
    setCommitError(null);
    try {
      // An edit that failed to save is already explained above the list.
      if ((await Promise.all(rowSaves.current)).includes(false)) return;
      const res = await commitImport(batchId ?? undefined);
      setCommitResult(res);
      const data = await fetchImportStaging(batchId ?? undefined);
      setRows(data.rows);
      setPhase("committed");
    } catch (e) {
      setCommitError(e instanceof Error ? e.message : "Commit failed.");
    } finally {
      setCommitting(false);
    }
  }

  function startRanking() {
    const read = rows.filter((r) => r.shelf === "read");
    setBacklog(read);
    setRankIndex(0);
    setPhase("rank");
  }

  function resetToUpload() {
    pollRef.current += 1;
    setPhase("upload");
    setRows([]);
    setBatchId(null);
    setSummary(null);
    setCommitResult(null);
    setUploadError(null);
    setRowError(null);
    setEnriching(false);
  }

  async function startOver() {
    if (batchId) {
      try { await deleteImportBatch(batchId); } catch { /* ignore */ }
    }
    resetToUpload();
  }

  const ready = rows.filter(isCommittable);
  const committable = ready.length;
  const readyDnf = ready.filter((r) => r.shelf === "did-not-finish").length;
  const readCount = rows.filter((r) => r.shelf === "read").length;

  return (
    <div>
      <div className="mb-6">
        <h1 className="font-display text-3xl font-bold leading-tight" style={{ color: "var(--color-ink)" }}>
          Import your library
        </h1>
        <p className="mt-1 text-sm" style={{ color: "var(--color-muted)" }}>
          Upload your Goodreads or StoryGraph export so you only have to rank your books —
          not re-enter every one&apos;s metadata.
        </p>
      </div>

      {/* Resume check: the client asks whether an earlier session left staging
          rows before it knows which screen to show. */}
      {phase === "loading" && (
        <div className="rounded-xl p-5" style={cardStyle}>
          <Skeleton h="0.9rem" w="12rem" className="mb-3" />
          <SkeletonText lines={3} />
        </div>
      )}

      {/* ── Upload ───────────────────────────────────────────────────────────── */}
      {phase === "upload" && (
        <section className="rounded-xl p-5" style={cardStyle}>
          <h2 className="font-display font-semibold text-base mb-2" style={{ color: "var(--color-ink)" }}>Upload your export</h2>
          <ol className="text-xs mb-4 space-y-1 list-decimal pl-4" style={{ color: "var(--color-muted)" }}>
            <li>
              Ask for your export.
              <ul className="mt-1 space-y-1">
                <li>On Goodreads: <span style={{ color: "var(--color-ink)" }}>My Books → Import/Export → Export Library</span>.</li>
                <li>On StoryGraph: <span style={{ color: "var(--color-ink)" }}>Manage Account → Export StoryGraph Library → Generate export</span>.</li>
              </ul>
            </li>
            <li>Download the CSV it generates (this can take a few minutes).</li>
            <li>Upload it below — nothing is added to your library until you review and commit.</li>
          </ol>
          <label className="inline-flex items-center px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer transition-colors"
            style={{ background: "var(--color-action)", color: "var(--color-on-accent)", opacity: uploading ? 0.5 : 1 }}>
            {uploading ? "Uploading…" : "Choose CSV file"}
            <input type="file" accept=".csv,text/csv" onChange={handleFile} disabled={uploading} className="hidden" />
          </label>
          {uploading && (
            <ProgressBar
              className="mt-4"
              label="Parsing your export and staging the books…"
              hint="A large library can take a few seconds."
            />
          )}
          {uploadError && <div className="rounded-lg px-4 py-3 text-sm mt-4" style={errorBox}>{uploadError}</div>}
        </section>
      )}

      {/* ── Review ───────────────────────────────────────────────────────────── */}
      {phase === "review" && (
        <div>
          {summary && (
            <div className="text-xs mb-4 space-y-1" style={{ color: "var(--color-muted)" }}>
              {uploadNotes(summary).map((note) => <p key={note}>{note}</p>)}
            </div>
          )}
          {enriching && (
            <div className="rounded-xl px-4 py-3 mb-4"
              style={{ background: "var(--color-surface-2)" }}>
              <ProgressBar
                value={Math.max(0, enrichTotal - enrichPending)}
                max={enrichTotal || 1}
                label={
                  `Classifying fiction/nonfiction + genre — ` +
                  `${Math.max(0, enrichTotal - enrichPending)} of ${enrichTotal} done, ${enrichPending} left.`
                }
                hint="You can start reviewing now; rows fill in as they're classified."
              />
            </div>
          )}
          {!enriching && enrichStalled > 0 && (
            // A pass stopped with rows still unclassified — past the per-run cap, or
            // its worker went away mid-run. Nothing restarts it on its own, and an
            // unclassified row has no kind/genre, so `commit` skips it. Say so, and
            // make finishing one press rather than N by hand.
            <div className="rounded-xl px-4 py-3 mb-4"
              style={{ background: "var(--color-surface-2)" }}>
              <p className="text-sm mb-2" style={{ color: "var(--color-ink)" }}>
                {enrichStalled} book{enrichStalled === 1 ? " is" : "s are"} still
                unclassified — a classification pass covers a batch at a time.
              </p>
              <p className="text-xs mb-3" style={{ color: "var(--color-muted)" }}>
                You can set kind and genre by hand below, or finish the rest
                automatically. Books left unclassified are skipped when you commit.
              </p>
              <button
                onClick={finishEnrichment}
                disabled={reEnriching}
                className="px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-40 transition-colors"
                style={{ background: "var(--color-action)", color: "var(--color-on-accent)" }}
              >
                {reEnriching ? "Classifying…" : `Classify the remaining ${enrichStalled} →`}
              </button>
              {reEnriching && <ProgressBar className="mt-3" label="Classifying the rest…" />}
            </div>
          )}

          {rowError && <div className="rounded-lg px-4 py-3 text-sm mb-4" style={errorBox}>{rowError}</div>}

          {SHELF_ORDER.map((shelf) => {
            const group = rows.filter((r) => r.shelf === shelf);
            if (group.length === 0) return null;
            return (
              <section key={shelf} className="mb-6">
                <div className="flex items-baseline gap-2 mb-2 flex-wrap">
                  <h2 className="font-display font-semibold text-sm" style={{ color: "var(--color-ink)" }}>
                    {SHELF_LABEL[shelf]} ({group.length})
                  </h2>
                  <span className="text-xs" style={{ color: "var(--color-faint)" }}>{SHELF_NOTE[shelf]}</span>
                  {shelf === "read" && (
                    <button onClick={startRanking}
                      className="ml-auto px-3 py-1 rounded-lg text-xs font-semibold transition-colors"
                      style={{ background: "var(--color-action)", color: "var(--color-on-accent)" }}>
                      Rank these →
                    </button>
                  )}
                </div>
                <div className="space-y-2">
                  {group.map((row) => (
                    <RowCard key={row.id} row={row} fictionGenres={fictionGenres} nonfictionGenres={nonfictionGenres}
                      onKind={onKind} onGenre={onGenre} onYear={onYear} onDrop={onDrop} />
                  ))}
                </div>
              </section>
            );
          })}

          {commitError && <div className="rounded-lg px-4 py-3 text-sm mb-4" style={errorBox}>{commitError}</div>}

          <div className="flex flex-wrap items-center gap-3 mt-6">
            <button onClick={commit} disabled={committing || committable === 0}
              className="px-6 py-3 rounded-xl font-semibold text-sm disabled:opacity-40 transition-colors"
              style={{ background: "var(--color-action)", color: "var(--color-on-accent)" }}>
              {committing ? "Committing…" : commitLabel(committable - readyDnf, readyDnf)}
            </button>
            <span className="text-xs" style={{ color: "var(--color-muted)" }}>
              {readCount > 0 && `${readCount} read book${readCount === 1 ? "" : "s"} to rank. `}
              Rows missing a kind or genre are skipped and kept for you to fix.
            </span>
            <button onClick={startOver}
              className="btn-quiet ml-auto px-3 py-2 rounded-lg text-sm font-medium transition-colors"
              style={{ color: "var(--color-muted)" }}>
              Discard import
            </button>
          </div>
          {committing && (
            // One server-side call fans out over every committable row, so the
            // client sees no intermediate count — indeterminate is the truth.
            <ProgressBar
              className="mt-3"
              label={`Adding ${committable} book${committable === 1 ? "" : "s"}…`}
              hint="Don't close this tab — the rows are written in one pass."
            />
          )}
        </div>
      )}

      {/* ── Committed ────────────────────────────────────────────────────────── */}
      {phase === "committed" && commitResult && (
        <div>
          <div className="rounded-lg px-4 py-3 text-sm mb-4"
            style={{ background: "var(--color-sage-light)", color: "var(--color-sage)", border: "1px solid var(--color-sage)" }}>
            {committedText(commitResult.committed, commitResult.dnf)}
          </div>

          {commitResult.backlog > 0 && (
            <div className="rounded-lg px-4 py-4 mb-4" style={cardStyle}>
              <div className="text-sm mb-3">
                <span style={{ color: "var(--color-ink)" }}>
                  {commitResult.backlog} read book{commitResult.backlog === 1 ? "" : "s"} ready to rank.
                </span>{" "}
                <span style={{ color: "var(--color-muted)" }}>Score each to add it to your library.</span>
              </div>
              <button onClick={startRanking}
                className="px-4 py-2 rounded-lg text-sm font-semibold transition-colors"
                style={{ background: "var(--color-action)", color: "var(--color-on-accent)" }}>
                Rank your read books →
              </button>
            </div>
          )}

          {commitResult.skipped.length > 0 && (
            <div className="rounded-lg px-4 py-3 mb-4" style={cardStyle}>
              <div className="text-sm font-semibold mb-2" style={{ color: "var(--color-ink)" }}>
                {commitResult.skipped.length} couldn&apos;t be added yet
              </div>
              <ul className="space-y-1">
                {commitResult.skipped.map((s) => (
                  <li key={s.id} className="text-xs flex justify-between gap-3">
                    <span className="truncate" style={{ color: "var(--color-ink)" }}>{s.title}</span>
                    <span className="shrink-0" style={{ color: "var(--color-muted)" }}>{s.reason}</span>
                  </li>
                ))}
              </ul>
              <button onClick={() => setPhase("review")}
                className="mt-3 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors"
                style={{ background: "var(--color-action)", color: "var(--color-on-accent)" }}>
                Back to review to fix these
              </button>
            </div>
          )}

          <button onClick={resetToUpload}
            className="btn-quiet px-4 py-2 rounded-lg text-sm font-medium transition-colors"
            style={{ color: "var(--color-muted)" }}>
            Import another file
          </button>
        </div>
      )}

      {/* ── Rank the read backlog ────────────────────────────────────────────── */}
      {phase === "rank" && (
        <div>
          {rankIndex >= backlog.length ? (
            <div>
              <div className="rounded-lg px-4 py-3 text-sm mb-4"
                style={{ background: "var(--color-sage-light)", color: "var(--color-sage)", border: "1px solid var(--color-sage)" }}>
                All caught up — no more read books to rank.
              </div>
              <button onClick={() => setPhase(commitResult ? "committed" : "review")}
                className="px-4 py-2 rounded-lg text-sm font-medium transition-colors"
                style={{ color: "var(--color-muted)", border: "1px solid var(--color-rule)" }}>
                ← Back
              </button>
            </div>
          ) : (
            <div>
              <div className="flex items-center justify-between mb-3">
                <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--color-muted)" }}>
                  Ranking {rankIndex + 1} of {backlog.length}
                </p>
                <button onClick={() => setPhase(commitResult ? "committed" : "review")}
                  className="text-xs font-medium transition-colors" style={{ color: "var(--color-muted)" }}>
                  Save &amp; finish later
                </button>
              </div>
              <RankCard
                key={backlog[rankIndex].id}
                row={backlog[rankIndex]}
                fictionGenres={fictionGenres}
                nonfictionGenres={nonfictionGenres}
                mode={ratingMode}
                onMode={setRatingMode}
                onSaved={(id) => { setRows((rs) => rs.filter((r) => r.id !== id)); setRankIndex((i) => i + 1); }}
                onSkip={() => setRankIndex((i) => i + 1)}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
