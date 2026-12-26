"use client";

/**
 * TASTE MATCH — the "Match" tab on another reader's public profile: how your
 * fiction ratings line up with theirs on books you've both read, where you
 * disagree most, and their best books you haven't read (your To-Read
 * prediction beside each, or a Predict button). Compares the WAs each reader's
 * own pages serve (lib/taste-match.ts); nothing here is predicted. "What should we
 * read?" (ReadTogether) sits under the verdict.
 */

import { useMemo } from "react";
import { tasteMatch, MIN_SHARED, type RatedBook, type PredictedBook } from "@/lib/taste-match";
import { usePredictHandoff } from "@/lib/predict-handoff";
import { signed } from "@/lib/why-score";
import BookCover from "@/components/BookCover";
import ReadTogether from "@/components/ReadTogether";

const card: React.CSSProperties = { background: "var(--color-surface)", boxShadow: "var(--shadow-card)" };
const kicker = "text-xs font-semibold uppercase tracking-widest mb-2";

export default function TasteMatch({
  handle,
  name,
  mine,
  theirs,
  myToRead,
}: {
  handle: string;
  name: string;
  mine: RatedBook[];
  theirs: RatedBook[];
  myToRead: PredictedBook[];
}) {
  const m = useMemo(() => tasteMatch(mine, theirs, myToRead), [mine, theirs, myToRead]);
  const predict = usePredictHandoff();

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-xl p-4" style={card}>
        <p className="font-display text-2xl font-bold leading-tight" style={{ color: "var(--color-ink)" }}>
          {m.verdict}
        </p>
        <p className="text-sm mt-1" style={{ color: "var(--color-muted)" }}>
          {m.shared.length === 0
            ? `You and ${name} haven't rated any of the same fiction yet.`
            : `${m.shared.length} ${m.shared.length === 1 ? "book" : "books"} in common`}
          {m.r != null && <> · correlation <strong style={{ color: "var(--color-ink)" }}>{m.r.toFixed(2)}</strong></>}
          {m.meanDiff != null && m.shared.length >= MIN_SHARED && Math.abs(m.meanDiff) >= 0.05 && (
            <> · you rate them {signed(m.meanDiff).replace("+", "")} {m.meanDiff > 0 ? "higher" : "lower"} on average</>
          )}
        </p>
        <p className="text-xs mt-2" style={{ color: "var(--color-faint)" }}>
          Each score is on its own reader’s weights, so this compares how you rank books, not the numbers themselves.
        </p>
      </section>

      <ReadTogether handle={handle} name={name} />

      {m.disagreements.length > 0 && m.shared.length >= MIN_SHARED && (
        <section className="rounded-xl p-4" style={card}>
          <p className={kicker} style={{ color: "var(--color-muted)" }}>Where you disagree most</p>
          <ul className="flex flex-col gap-2">
            {m.disagreements.map((d) => (
              <li key={d.title} className="flex items-center gap-3 text-sm">
                <BookCover title={d.title} author={d.author} className="w-8 flex-shrink-0" />
                <span className="flex-1 min-w-0 truncate" style={{ color: "var(--color-ink)" }}>{d.title}</span>
                <span className="tabular-nums text-xs flex-shrink-0" style={{ color: "var(--color-muted)" }}>
                  you <strong style={{ color: "var(--color-ink)" }}>{d.mine.toFixed(2)}</strong> · {name}{" "}
                  <strong style={{ color: "var(--color-ink)" }}>{d.theirs.toFixed(2)}</strong>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {m.theirFavourites.length > 0 && (
        <section className="rounded-xl p-4" style={card}>
          <p className={kicker} style={{ color: "var(--color-muted)" }}>Their favourites you haven’t read</p>
          <ul className="flex flex-col gap-2">
            {m.theirFavourites.map((f) => (
              <li key={f.title} className="flex items-center gap-3 text-sm">
                <BookCover title={f.title} author={f.author} className="w-8 flex-shrink-0" />
                <span className="flex-1 min-w-0">
                  <span className="block truncate" style={{ color: "var(--color-ink)" }}>{f.title}</span>
                  <span className="block truncate text-xs" style={{ color: "var(--color-faint)" }}>
                    {f.author} · theirs {f.theirs.toFixed(2)}
                  </span>
                </span>
                {f.predicted != null ? (
                  <span className="text-xs tabular-nums flex-shrink-0" style={{ color: "var(--color-sage)" }}>
                    you’re predicted <strong>{f.predicted.toFixed(2)}</strong>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => predict(f.title, f.author)}
                    className="btn-quiet text-xs px-2 py-1 rounded-lg flex-shrink-0"
                    style={{ color: "var(--color-sage)" }}
                  >
                    Predict
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
