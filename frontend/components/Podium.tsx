"use client";

import BookCover from "@/components/BookCover";
import { CoverTintWash } from "@/lib/cover-tint";

export type PodiumEntry = {
  key: string;
  title: string;
  author: string;
  /** The score as already formatted by the list (e.g. "9.12"). */
  score: string;
  /** The row's tier fill (tierBadgeFill), so the podium matches the list. */
  fill: string;
  /** The book whose cover stands for this entry (a series uses its first
   *  volume); defaults to title + author. */
  cover?: { title: string; author: string };
  onSelect?: () => void;
};

/**
 * The top three of a ranked list as a podium: #1 raised in the middle, #2 left,
 * #3 right, each a large cover with its score. Presentation only — entries
 * arrive already ranked and scored by the caller.
 */
export function Podium({ entries, caption }: {
  entries: PodiumEntry[];
  /** Shown above the podium when it isn't ranking by the headline score,
   *  e.g. "Top 3 by Prose". */
  caption?: string;
}) {
  if (entries.length < 3) return null;
  const order = [entries[1], entries[0], entries[2]];
  const places = [2, 1, 3];
  return (
    <>
    {caption && <p className="podium-caption">{caption}</p>}
    <div className="podium" role="list" aria-label={caption ?? "Top three"}>
      {order.map((e, i) => (
        <button
          key={e.key}
          type="button"
          role="listitem"
          onClick={e.onSelect}
          className={`podium-place${places[i] === 1 ? " is-first" : ""}`}
          aria-label={`#${places[i]} ${e.title} by ${e.author}, ${e.score}`}
        >
          <CoverTintWash image title={e.cover?.title ?? e.title} author={e.cover?.author ?? e.author} under fade="down" />
          <span className="podium-cover">
            <BookCover title={e.cover?.title ?? e.title} author={e.cover?.author ?? e.author} className="w-full" />
            <span className="wa-badge podium-badge" style={{ background: e.fill }}>{e.score}</span>
          </span>
          <span className="podium-rank">{places[i]}</span>
          <span className="podium-title">{e.title}</span>
          <span className="podium-author">{e.author}</span>
        </button>
      ))}
    </div>
    </>
  );
}
