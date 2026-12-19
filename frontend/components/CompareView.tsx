"use client";

import QueueAction from "./QueueAction";
import { useMemo, useState, useRef } from "react";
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
  const back = useRef<HTMLButtonElement>(null);
  const [other, setOther] = useState<Book | null>(null);
  return (
    <div className="pb-4">
      <button
        type="button"
        ref={back}
        onClick={other ? () => setOther(null) : onBack}
        className="btn-quiet inline-flex items-center gap-1 text-xs px-2 min-h-11 rounded-lg mb-3 mr-1"
      >
        <span aria-hidden>‹</span>
        {other ? "Pick another book" : "Back to the book"}
      </button>
      {other && (
        <button type="button" className="btn-quiet text-xs px-2 min-h-11 rounded-lg mb-3 mr-1" onClick={onBack}>
          Back to the book
        </button>
      )}
      {other ? (
        <HeadToHead a={book} b={other} kind={kind} />
      ) : (
        <Picker book={book} library={library} onPick={choice => {
          setOther(choice);
          back.current?.closest(".overflow-y-auto")?.scrollTo({ top: 0 });
          back.current?.focus({ preventScroll: true });
        }} />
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

// Close differences keep their numerical lead without strong visual emphasis.
const closeGap = 0.1;
const scale = (score: number) => Math.min(100, Math.max(0, score * 10));

function RangePlot({ a, b }: { a: Book; b: Book }) {
  const x = a.prediction, y = b.prediction;
  if (x?.low == null || x.high == null || y?.low == null || y.high == null) return null;
  const start = Math.max(x.low, y.low);
  const end = Math.min(x.high, y.high);
  return (
    <div className="comparison-ranges" aria-hidden="true">
      {[[x.low, x.high], [y.low, y.high]].map(([low, high], i) => (
        <div key={i}>
          {i ? "Right" : "Left"}
          <span><i style={{ left: scale(low) + "%", width: scale(high - low) + "%" }} />
            {end >= start && <b style={{ left: scale(start) + "%", width: scale(end - start) + "%" }} />}
          </span>
        </div>
      ))}
    </div>
  );
}

function bar(value: Side, winner: boolean) {
  return (
    <span className="comparison-bar" data-win={winner || undefined}>
      {value == null ? "—" : value.toFixed(2)}
      <span aria-hidden="true">{value != null && <i style={{ width: scale(value) + "%" }} />}</span>
    </span>
  );
}

function lead(diff: Side, digits: number) {
  if (diff == null) return "—";
  const gap = Math.abs(diff);
  if (gap < EVEN) return "Even";
  const value = gap.toFixed(gap < 0.1 ? 2 : digits);
  return diff > 0 ? "← " + value : value + " →";
}

function HeadToHead({ a, b, kind }: { a: Book; b: Book; kind: BookKind }) {
  const wb = useWorldbuildingGenres();
  const order = useMemo(
    () => [...new Set([...Object.keys(a.category_avgs ?? {}), ...Object.keys(b.category_avgs ?? {}), ...Object.keys(a.components ?? {}), ...Object.keys(b.components ?? {})])],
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
    <div className="comparison-book">
      <BookCover title={bk.title} author={bk.author} series={bk.series} volume={bk.series_number} className="w-16" />
      <div className="comparison-score" data-predicted={bk.prediction ? true : undefined}>
        <strong className="block text-3xl font-display tabular-nums">{fmt(bk.wa)}</strong>
        {bk.prediction ? "Predicted WA" : "Rated WA"}
      </div>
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
      <div className="comparison-pair">{head(a)}{head(b)}</div>
      <div className="comparison-names">
        {[a, b].map(book => <strong key={book.title} title={book.title}>
          <span className="line-clamp-2">{book.title}</span>
        </strong>)}
      </div>
      <div className="rounded-xl px-3 py-3 my-3 text-sm" style={{ background: "var(--color-surface-2)", color: "var(--color-ink)" }}>
        <p className="font-display text-lg font-semibold">
          {ahead == null ? "Level" : Math.abs(c.waDiff) < closeGap ? "Near tie" : outlook ? "Predicted gap" : "Score gap"}
          {" · "}{Math.abs(c.waDiff).toFixed(2)} WA
        </p>
        {ahead && <p>{ahead.title} {outlook ? "has the higher prediction." : "has the higher rating."}</p>}
        {scoredCats > 0 && <p>Category leads · {c.leads.a} left, {c.leads.b} right, {c.leads.even} even</p>}
        <RangePlot a={a} b={b} />
        {outlook?.overlap && <p className="mt-1">The ranges overlap. Either book could end up higher.</p>}
        {outlook?.moodPick && (
          <p className="mt-1"><strong>{outlook.moodPick.title}</strong> fits your current mood better.</p>
        )}
        {c.biggest.length > 0 && (
          <details className="mt-1" style={{ color: "var(--color-muted)" }}>
            <summary className="cursor-pointer py-2 font-semibold">Biggest component gaps</summary>
            {c.biggest.map((g, i) => (
              <span key={`${g.category}:${g.comp}`}>
                {i > 0 && ", "}
                {componentLabel(g.comp, kind)} ({Math.abs(g.diff!).toFixed(1)} to{" "}
                {g.diff! > 0 ? a.title : b.title})
              </span>
            ))}
            .
          </details>
        )}
        {!c.sameGenre && (
          <p className="mt-1 text-xs" style={{ color: "var(--color-muted)" }}>
            Different genres weigh the categories differently, so the category leads don&rsquo;t add up to the WA gap.
          </p>
        )}
      </div>

      {c.rows.map(r => (
        <details key={r.category} className="comparison-category">
          <summary>
            {r.category}
            <span className="comparison-bars">
              {bar(r.a, r.diff != null && r.diff >= closeGap)}
              <span>{lead(r.diff, 2)}</span>
              {bar(r.b, r.diff != null && r.diff <= -closeGap)}
            </span>
          </summary>
          <table aria-label={r.category + " scores"}>
            <thead><tr><th>Score</th><th>Left</th><th>Right</th><th>Lead</th></tr></thead>
            <tbody>
              {[{ ...r, comp: null }, ...r.comps].map(x => (
                <tr key={x.comp ?? "average"}>
                  <th scope="row">{x.comp ? componentLabel(x.comp, kind) : "Average"}</th>
                  <td>{x.a?.toFixed(x.comp ? 1 : 2) ?? "—"}</td>
                  <td>{x.b?.toFixed(x.comp ? 1 : 2) ?? "—"}</td>
                  <td>{lead(x.diff, x.comp ? 1 : 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ))}
    </div>
  );
}
