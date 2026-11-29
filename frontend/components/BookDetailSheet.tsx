"use client";

import { useEffect, useState } from "react";
import BottomSheet from "@/components/BottomSheet";
import BookCover, { TierTag } from "@/components/BookCover";
import { fetchCheckpoints } from "@/lib/api";
import { sortCheckpoints } from "@/lib/checkpoints";
import type { BookKind, ReadingCheckpoint } from "@/lib/types";

/**
 * BOOK DETAIL SHEET — one place for everything about a book, opened by tapping
 * it in a list. A large cover leads, with the title, author, tier and the
 * book's facts; under it sits the page's own detail panel (`children`: the
 * Rankings editor or the To-Read prediction panel, unchanged), then any
 * mid-book check-ins the reader logged.
 *
 * Presentation only. Every number arrives from the caller exactly as the list
 * row showed it (server WA, rank and tier); the check-ins are read-only here
 * and are never compared with anything.
 */
export default function BookDetailSheet({
  kind,
  title,
  author,
  score,
  scoreLabel,
  badgeStyle,
  kicker,
  tier,
  tierFill,
  facts,
  onClose,
  children,
}: {
  kind: BookKind;
  title: string;
  author: string;
  /** The score as the row printed it ("8.42"). */
  score: string;
  /** What the score is: "WA", "Predicted WA", "Total avg". */
  scoreLabel: string;
  badgeStyle?: React.CSSProperties;
  /** Small line above the title, e.g. "#3 of 128" or "#12 to read". */
  kicker?: string;
  tier?: string;
  tierFill?: string;
  /** Short facts shown as chips: genre, series, length, year read. */
  facts: (string | null | undefined)[];
  onClose: () => void;
  children?: React.ReactNode;
}) {
  return (
    <BottomSheet label={title} onClose={onClose}>
      <div className="detail-hero">
        <BookCover title={title} author={author} className="detail-hero-cover" />
        <div className="min-w-0 flex-1 detail-hero-text">
          {kicker && <p className="detail-kicker">{kicker}</p>}
          <h2 className="font-display font-bold text-xl sm:text-2xl leading-tight" style={{ color: "var(--color-ink)" }}>
            {title}
          </h2>
          <p className="text-sm mt-1" style={{ color: "var(--color-muted)" }}>{author}</p>
          <div className="flex items-center gap-2 mt-3">
            <span className="wa-badge detail-score" style={badgeStyle}>{score}</span>
            <span className="text-xs leading-tight" style={{ color: "var(--color-muted)" }}>
              {scoreLabel}
              {tier && tierFill && (
                <>
                  <br />
                  <TierTag tier={tier} fill={tierFill} /> tier
                </>
              )}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-3">
            {facts.filter(Boolean).map((f) => (
              <span key={f} className="genre-chip">{f}</span>
            ))}
          </div>
        </div>
      </div>

      {children && <div className="detail-body">{children}</div>}

      <CheckIns kind={kind} title={title} />
    </BottomSheet>
  );
}

/** The mid-book check-ins for this book, furthest in first. Hidden when there are none. */
function CheckIns({ kind, title }: { kind: BookKind; title: string }) {
  const [cps, setCps] = useState<ReadingCheckpoint[]>([]);
  useEffect(() => {
    let live = true;
    fetchCheckpoints(kind, title)
      .then((r) => live && setCps(sortCheckpoints(r)))
      .catch(() => { /* optional section — absent on failure */ });
    return () => { live = false; };
  }, [kind, title]);
  if (cps.length === 0) return null;
  return (
    <section className="mt-5">
      <h3 className="text-xs font-semibold mb-2" style={{ color: "var(--color-muted)" }}>Mid-book check-ins</h3>
      <ol className="rounded-xl overflow-hidden" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}>
        {cps.map((c, i) => (
          <li
            key={c.id}
            className="flex items-start gap-3 px-4 py-2.5"
            style={i ? { borderTop: "1px solid var(--color-rule)" } : undefined}
          >
            <span className="shrink-0 w-11 text-xs font-semibold tabular-nums pt-0.5" style={{ color: "var(--color-muted)" }}>
              {c.progress_pct}%
            </span>
            <span className="min-w-0 flex-1 text-sm" style={{ color: c.note ? "var(--color-ink)" : "var(--color-faint)" }}>
              {c.note || "No note"}
            </span>
            <span className="shrink-0 text-sm font-semibold tabular-nums" style={{ color: "var(--color-ink)" }}>
              {c.gut_score.toFixed(1)}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
