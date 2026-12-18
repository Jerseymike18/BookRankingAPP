"use client";

import QueueAction from "./QueueAction";
import { useMemo, useState } from "react";
import { useFmtScore } from "@/lib/use-appearance";
import BookCover from "@/components/BookCover";
import { compareBooks, EVEN, type Side } from "@/lib/compare";
import { componentLabel } from "@/lib/format";
import { genreHasWorldbuilding, useWorldbuildingGenres, WB_CATEGORY } from "@/lib/worldbuilding";
import { tradeoff, type ComparisonBook as Book } from "@/lib/prediction-comparison";
import type { BookKind } from "@/lib/types";

/**
 * HEAD-TO-HEAD — shown in place of the book detail sheet's body when the reader
 * taps Compare: first a picker (the books ranked just around this one, then a
 * search of the whole shelf), then the two books side by side, category by
 * category and component by component. Presentation only (lib/compare).
 */
export default function CompareView({
  book,
  kind,
  library,
  onBack,
}: {
  book: Book;
  kind: BookKind;
  /** The same shelf the book is on — the books it can be compared with. */
  library: Book[];
  onBack: () => void;
}) {
  const [other, setOther] = useState<Book | null>(null);
  return (
    <div className="pb-4">
      <button
        type="button"
        onClick={other ? () => setOther(null) : onBack}
        className="btn-quiet inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg mb-3"
      >
        <span aria-hidden>‹</span>
        {other ? "Pick another book" : "Back to the book"}
      </button>
      {other && book.prediction && (
        <button type="button" className="btn-quiet text-xs px-2 py-1 rounded-lg mb-3" onClick={onBack}>
          Back to the book
        </button>
      )}
      {other ? (
        <HeadToHead a={book} b={other} kind={kind} />
      ) : (
        <Picker book={book} library={library} onPick={setOther} />
      )}
    </div>
  );
}

/* ── Picker ─────────────────────────────────────────────────────────────── */

function Picker({ book, library, onPick }: { book: Book; library: Book[]; onPick: (b: Book) => void }) {
  const [query, setQuery] = useState("");
  const ranked = useMemo(() => [...library].sort((x, y) => x.rank - y.rank || y.wa - x.wa || x.title.localeCompare(y.title)), [library]);
  const at = ranked.findIndex((b) => b.title === book.title);
  // The natural first comparison: the books ranked just above and below it.
  const near = at < 0 ? [] : ranked.slice(Math.max(0, at - 2), at + 3).filter((b) => b.title !== book.title);
  const q = query.trim().toLowerCase();
  const rest = ranked.filter(
    (b) => b.title !== book.title && (!q || b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q)),
  );
  const row = (b: Book) => (
    <li key={b.title}>
      <button
        type="button"
        onClick={() => onPick(b)}
        className="app-row w-full flex items-center gap-3 px-2 py-2 rounded-lg text-left"
      >
        <span className="rank-num">{b.rank}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold truncate" style={{ color: "var(--color-ink)" }}>{b.title}</span>
          <span className="block text-xs truncate" style={{ color: "var(--color-muted)" }}>{b.author} · {b.genre}</span>
        </span>
        <span className="text-sm font-semibold tabular-nums shrink-0" style={{ color: "var(--color-ink)" }}>{b.wa.toFixed(2)}</span>
      </button>
    </li>
  );
  return (
    <div>
      <h2 className="font-display font-bold text-xl leading-tight mb-3" style={{ color: "var(--color-ink)" }}>
        Compare <em>{book.title}</em> with…
      </h2>
      {!q && near.length > 0 && (
        <>
          <p className="detail-kicker mb-1">Ranked just around it</p>
          <ul className="mb-4">{near.map(row)}</ul>
        </>
      )}
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search by title or author…"
        aria-label="Search books to compare"
        className="w-full px-3 py-2 rounded-lg text-sm mb-2 focus:outline-none focus:ring-2"
        style={{ background: "var(--color-surface-2)", color: "var(--color-ink)", fontFamily: "var(--font-body)" }}
      />
      <ul>{rest.map(row)}</ul>
      {rest.length === 0 && (
        <p className="text-sm px-2 py-3" style={{ color: "var(--color-muted)" }}>No book matches.</p>
      )}
    </div>
  );
}

/* ── Side by side ──────────────────────────────────────────────────────── */

const cell = (v: Side, lead: boolean, digits: number) => (
  <span
    className={`text-right tabular-nums text-sm${lead ? " font-bold" : ""}`}
    style={{ color: v == null ? "var(--color-faint)" : lead ? "var(--color-sage)" : "var(--color-ink)" }}
  >
    {v == null ? "—" : v.toFixed(digits)}
  </span>
);

/** "◀ 1.50" when the left book leads, "1.50 ▶" for the right, "even". */
const lead = (d: number | null, digits: number) => (
  <span className="text-right tabular-nums text-xs" style={{ color: "var(--color-muted)" }}>
    {d == null ? "" : Math.abs(d) < EVEN ? "even" : d > 0 ? `◀ ${Math.abs(d).toFixed(digits)}` : `${Math.abs(d).toFixed(digits)} ▶`}
  </span>
);

const GRID: React.CSSProperties = { display: "grid", gridTemplateColumns: "minmax(0,1fr) 3.25rem 3.25rem 3.75rem", gap: "0.25rem 0.5rem", alignItems: "baseline" };

function HeadToHead({ a, b, kind }: { a: Book; b: Book; kind: BookKind }) {
  const wb = useWorldbuildingGenres();
  const order = useMemo(
    () => [...new Set([...Object.keys(a.category_avgs ?? {}), ...Object.keys(a.components ?? {}), ...Object.keys(b.components ?? {})])],
    [a, b],
  );
  const c = useMemo(
    () => compareBooks(a, b, order, (bk, cat) => cat !== WB_CATEGORY || genreHasWorldbuilding(bk.genre, wb, kind)),
    [a, b, order, wb, kind],
  );
  const fmt = useFmtScore();
  const outlook = tradeoff(a, b);
  const scoredCats = c.leads.a + c.leads.b + c.leads.even;
  const ahead = Math.abs(c.waDiff) < EVEN ? null : c.waDiff > 0 ? a : b;

  const head = (bk: Book) => (
    <div className="min-w-0 flex-1 flex flex-col items-center text-center gap-1.5">
      <BookCover title={bk.title} author={bk.author} series={bk.series} volume={bk.series_number} className="w-16" />
      <div className="comparison-score" data-predicted={bk.prediction ? true : undefined}>
        <strong className="block text-2xl font-display tabular-nums">{fmt(bk.wa)}</strong>
        {bk.prediction ? "Predicted WA" : "Rated WA"}
      </div>
      <span className="font-display font-semibold text-sm leading-snug line-clamp-2" style={{ color: "var(--color-ink)" }}>{bk.title}</span>
      <span className="text-xs" style={{ color: "var(--color-muted)" }}>{bk.prediction && "Predicted "}#{bk.rank} · {bk.genre}</span>
      {bk.prediction && (
        <div className="text-xs tabular-nums">
          <p>{bk.prediction.range}</p>
          <QueueAction key={bk.title} title={bk.title} kind={kind} />
          {bk.prediction.mood != null && <p className="mt-1 font-semibold">Mood fit {bk.prediction.mood.toFixed(2)}</p>}
        </div>
      )}
    </div>
  );

  return (
    <div>
      <div className="flex items-start gap-3 mb-4">
        {head(a)}
        <span className="font-display font-bold text-lg self-center" style={{ color: "var(--color-faint)" }}>vs</span>
        {head(b)}
      </div>

      <div className="rounded-xl px-3 py-3 mb-4 text-sm" style={{ background: "var(--color-surface-2)", color: "var(--color-ink)" }}>
        <p>
          {ahead ? (
            <><strong>{ahead.title}</strong> {outlook ? "is predicted to lead by" : "is ahead by"} {Math.abs(c.waDiff).toFixed(2)} WA</>
          ) : (
            <>Level on WA</>
          )}
          {scoredCats > 0 && (
            <> · categories: {c.leads.a} – {c.leads.b}{c.leads.even ? `, ${c.leads.even} even` : ""}</>
          )}
          .
        </p>
        {outlook?.overlap && <p className="mt-1">The ranges overlap. Either book could end up higher.</p>}
        {outlook?.moodPick && (
          <p className="mt-1"><strong>{outlook.moodPick.title}</strong> fits your current mood better.</p>
        )}
        {c.biggest.length > 0 && (
          <p className="mt-1" style={{ color: "var(--color-muted)" }}>
            Biggest gaps:{" "}
            {c.biggest.map((g, i) => (
              <span key={`${g.category}:${g.comp}`}>
                {i > 0 && ", "}
                {componentLabel(g.comp, kind)} ({Math.abs(g.diff!).toFixed(1)} to{" "}
                {g.diff! > 0 ? a.title : b.title})
              </span>
            ))}
            .
          </p>
        )}
        {!c.sameGenre && (
          <p className="mt-1 text-xs" style={{ color: "var(--color-muted)" }}>
            Different genres weigh the categories differently, so the category leads don&rsquo;t add up to the WA gap.
          </p>
        )}
      </div>

      <div style={GRID} className="mb-1 px-1">
        <span />
        <span className="text-right text-[11px] truncate" style={{ color: "var(--color-faint)" }} title={a.title}>Left</span>
        <span className="text-right text-[11px] truncate" style={{ color: "var(--color-faint)" }} title={b.title}>Right</span>
        <span className="text-right text-[11px]" style={{ color: "var(--color-faint)" }}>Lead</span>
      </div>
      <div className="flex flex-col gap-3">
        {c.rows.map((r) => (
          <section key={r.category} className="rounded-xl px-1 py-1">
            <div style={GRID} className="py-1" >
              <span className="font-semibold text-sm" style={{ color: "var(--color-ink)" }}>{r.category}</span>
              {cell(r.a, r.diff != null && r.diff >= EVEN, 2)}
              {cell(r.b, r.diff != null && r.diff <= -EVEN, 2)}
              {lead(r.diff, 2)}
            </div>
            {r.comps.map((x) => (
              <div key={x.comp} style={GRID} className="py-0.5">
                <span className="text-xs pl-3 truncate" style={{ color: "var(--color-muted)" }}>{componentLabel(x.comp, kind)}</span>
                {cell(x.a, x.diff != null && x.diff >= EVEN, 1)}
                {cell(x.b, x.diff != null && x.diff <= -EVEN, 1)}
                {lead(x.diff, 1)}
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
