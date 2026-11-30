"use client";

import ScoreTile, { SCORE_GRID_STYLE } from "@/components/ScoreTile";
import { useState } from "react";
import Link from "next/link";
import type { ReadingStatusResponse, StatusSlot, BookKind } from "@/lib/types";
import { seriesLabel } from "@/lib/format";
import { TypeToggle, type TypeScope } from "@/components/TypeToggle";
import { FinishedMidBookReviews, MidBookReviews } from "@/components/MidBookReviews";
import { useReadOnly } from "@/lib/readonly-context";
import BookCover, { CoverScore } from "@/components/BookCover";
import { useCoverTint } from "@/lib/cover-tint";

/* ── Status tab ───────────────────────────────────────────────────────────── */

const CATEGORY_ORDER_BY_KIND: Record<BookKind, string[]> = {
  fiction: ["Story", "Character", "Aesthetics", "Theme", "Worldbuilding"],
  nonfiction: ["Quality", "Aesthetics", "Theme"],
};

function SlotCard({
  label,
  slot,
  predicted,
  kind,
  hero = false,
}: {
  label: string;
  slot: StatusSlot | null;
  predicted: boolean;
  kind: BookKind;
  /** The book in your hands right now — drawn as the lead card. */
  hero?: boolean;
}) {
  // The book in your hands carries its cover's colour (the sanctioned cover tint).
  const tint = useCoverTint(hero && slot ? slot.title : "", hero && slot ? slot.author : "");
  const cardStyle = {
    background: hero && tint
      ? `linear-gradient(135deg, color-mix(in srgb, ${tint} var(--tint-hero), var(--color-surface)), var(--color-surface) 75%)`
      : "var(--color-surface)",
    boxShadow: hero ? "0 0 0 1.5px var(--color-sage), var(--shadow-card)" : "var(--shadow-card)",
  };

  if (!slot) {
    return (
      <div className="rounded-xl p-5 flex flex-col gap-2" style={cardStyle}>
        <span
          className="text-xs font-semibold uppercase tracking-widest"
          style={{ color: "var(--color-muted)" }}
        >
          {label}
        </span>
        <p className="text-sm mt-2" style={{ color: "var(--color-faint)" }}>
          —
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl p-5 flex flex-col gap-3" style={cardStyle}>
      {/* Label row */}
      <div className="flex items-center gap-2">
        <span
          className="text-xs font-semibold uppercase tracking-widest"
          style={{ color: "var(--color-muted)" }}
        >
          {label}
        </span>
        {predicted && (
          <span
            className="text-xs px-1.5 py-0.5 rounded font-medium"
            style={{
              background: "var(--color-surface-2)",
              color: "var(--color-sage)",
              border: "1px solid var(--color-rule)",
            }}
          >
            predicted
          </span>
        )}
      </div>

      {/* Cover + title / meta */}
      <div className="flex items-start gap-4">
        {slot.wa != null ? (
          <CoverScore title={slot.title} author={slot.author} score={slot.wa.toFixed(2)} className="w-16 sm:w-20" />
        ) : (
          <BookCover title={slot.title} author={slot.author} className="w-16 sm:w-20" />
        )}
        <div className="min-w-0 pt-1">
          <p
            className="font-display font-bold text-lg leading-tight"
            style={{ color: "var(--color-ink)" }}
          >
            {slot.title}
          </p>
          <p className="text-sm mt-0.5" style={{ color: "var(--color-muted)" }}>
            {[slot.author, slot.genre].filter(Boolean).join(" · ")}
          </p>
          {slot.series && (
            <p className="text-xs mt-0.5" style={{ color: "var(--color-faint)" }}>
              {seriesLabel(slot.series, slot.series_number)}
            </p>
          )}
          {slot.rank != null && (
            <p className="text-xs mt-2" style={{ color: "var(--color-muted)" }}>
              rank <span className="font-semibold tabular-nums" style={{ color: "var(--color-ink)" }}>#{slot.rank}</span> of {slot.total}
            </p>
          )}
        </div>
      </div>

      {/* Score section */}
      {slot.has_prediction === false && slot.wa === null ? (
        <p className="text-sm" style={{ color: "var(--color-faint)" }}>
          No prediction yet — visit the{" "}
          <Link
            href="/predict"
            className="underline"
            style={{ color: "var(--color-sage)" }}
          >
            Predict page
          </Link>{" "}
          to research this book.
        </p>
      ) : (
        <>
          {/* Category averages */}
          {Object.keys(slot.category_avgs).length > 0 && (
            <div className="grid gap-1.5 mt-1" style={SCORE_GRID_STYLE}>
              {CATEGORY_ORDER_BY_KIND[kind].filter((cat) => cat in slot.category_avgs).map((cat) => (
                <ScoreTile key={cat} label={cat} value={slot.category_avgs[cat]} digits={2} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function StatusTab({ status, kind }: { status: ReadingStatusResponse; kind: BookKind }) {
  // Checkpoints are a private journal: hidden on read-only deploys and on
  // another reader's public profile (a write there would hit the VIEWER's account).
  const readOnly = useReadOnly();
  return (
    <div className="grid sm:grid-cols-3 gap-4">
      <SlotCard label="Last Read" slot={status.last_read} predicted={false} kind={kind} />
      <SlotCard
        label="Currently Reading"
        slot={status.currently_reading}
        predicted={true}
        kind={kind}
        hero
      />
      <SlotCard label="Reading Next" slot={status.reading_next} predicted={true} kind={kind} />
      {status.currently_reading && !readOnly && (
        <MidBookReviews slot={status.currently_reading} kind={kind} />
      )}
      {!readOnly && <FinishedMidBookReviews kind={kind} />}
    </div>
  );
}

/* ── Reading status panel ─────────────────────────────────────────────────
   Last read / currently reading / reading next (+ the mid-book check-ins),
   with a Fiction / Nonfiction toggle. It leads the Stats page; /reading now
   redirects there. The toggle starts on whichever track has a current read. */

export default function ReadingStatusPanel({
  fiction,
  nonfiction,
}: {
  fiction: ReadingStatusResponse | null;
  nonfiction: ReadingStatusResponse | null;
}) {
  const start: TypeScope = !fiction?.currently_reading && nonfiction?.currently_reading ? "nonfiction" : "fiction";
  const [type, setType] = useState<TypeScope>(start);
  if (!fiction && !nonfiction) return null;
  const isNon = type === "nonfiction" ? !!nonfiction : !fiction;
  const status = isNon ? nonfiction : fiction;
  return (
    <section aria-label="Reading" className="mb-8">
      {fiction && nonfiction && (
        <TypeToggle value={isNon ? "nonfiction" : "fiction"} onChange={setType} includeAll={false} className="mb-4" />
      )}
      {status && <StatusTab status={status} kind={isNon ? "nonfiction" : "fiction"} />}
    </section>
  );
}
