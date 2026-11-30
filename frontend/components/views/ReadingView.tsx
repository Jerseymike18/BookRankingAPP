"use client";

import { useState } from "react";
import BottomSheet from "@/components/BottomSheet";
import BookDetailSheet, { LibraryBookSheet } from "@/components/BookDetailSheet";
import Link from "next/link";
import type { ReadingStatusResponse, StatusSlot, BookKind } from "@/lib/types";
import { seriesLabel } from "@/lib/format";
import { MidBookReviews } from "@/components/MidBookReviews";
import { useReadOnly } from "@/lib/readonly-context";
import BookCover, { CoverScore } from "@/components/BookCover";
import { useCoverTint } from "@/lib/cover-tint";

/* ── Status cards ─────────────────────────────────────────────────────────
   Compact on purpose: cover, title, author · genre, series, rank. Each card
   is washed with its own cover's colour (the sanctioned cover tint). */

function SlotCard({
  label,
  slot,
  predicted,
  hero = false,
  onTap,
  tapNote,
}: {
  label: string;
  slot: StatusSlot | null;
  predicted: boolean;
  /** The book in your hands right now — drawn with the sage ring. */
  hero?: boolean;
  /** Makes the card tappable (the current read opens its check-in sheet). */
  onTap?: () => void;
  /** A small hint under the card saying what a tap does. */
  tapNote?: string;
}) {
  const tint = useCoverTint(slot?.title ?? "", slot?.author ?? "");
  const cardStyle = {
    background: tint
      ? `linear-gradient(135deg, color-mix(in srgb, ${tint} var(--tint-hero), var(--color-surface)), var(--color-surface) 75%)`
      : "var(--color-surface)",
    boxShadow: hero ? "0 0 0 1.5px var(--color-sage), var(--shadow-card)" : "var(--shadow-card)",
  };
  const kicker = (
    <div className="flex items-center gap-2">
      <span className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--color-muted)" }}>
        {label}
      </span>
      {predicted && slot?.wa != null && (
        <span className="text-xs font-medium" style={{ color: "var(--color-sage)" }}>predicted</span>
      )}
    </div>
  );

  if (!slot) {
    return (
      <div className="rounded-xl p-4 flex flex-col gap-1.5" style={cardStyle}>
        {kicker}
        <p className="text-sm" style={{ color: "var(--color-faint)" }}>—</p>
      </div>
    );
  }

  return (
    <div
      className={`rounded-xl p-4 flex flex-col gap-2.5 min-w-0${onTap ? " book-tap-card" : ""}`}
      style={cardStyle}
      {...(onTap && {
        role: "button",
        tabIndex: 0,
        "aria-label": tapNote ? `${slot.title} — check in` : `Open ${slot.title}`,
        onClick: (e: React.MouseEvent) => { if (!(e.target as HTMLElement).closest("a")) onTap(); },
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onTap(); }
        },
      })}
    >
      {kicker}
      <div className="flex items-start gap-3">
        {slot.wa != null ? (
          <CoverScore title={slot.title} author={slot.author} score={slot.wa.toFixed(2)} className="w-14" />
        ) : (
          <BookCover title={slot.title} author={slot.author} className="w-14" />
        )}
        <div className="min-w-0">
          <p className="font-display font-bold text-base leading-tight line-clamp-2" style={{ color: "var(--color-ink)" }}>
            {slot.title}
          </p>
          <p className="text-xs mt-0.5 truncate" style={{ color: "var(--color-muted)" }}>
            {[slot.author, slot.genre].filter(Boolean).join(" · ")}
          </p>
          {slot.series && (
            <p className="text-xs mt-0.5 truncate" style={{ color: "var(--color-faint)" }}>
              {seriesLabel(slot.series, slot.series_number)}
            </p>
          )}
          {slot.rank != null ? (
            <p className="text-xs mt-1" style={{ color: "var(--color-muted)" }}>
              rank <span className="font-semibold tabular-nums" style={{ color: "var(--color-ink)" }}>#{slot.rank}</span> of {slot.total}
            </p>
          ) : slot.has_prediction === false && slot.wa === null ? (
            <Link href="/predict" className="text-xs mt-1 inline-block underline" style={{ color: "var(--color-sage)" }}>
              No prediction yet
            </Link>
          ) : null}
        </div>
      </div>
      {onTap && tapNote && (
        <p className="text-xs" style={{ color: "var(--color-faint)" }}>{tapNote}</p>
      )}
    </div>
  );
}

function StatusTab({ status, kind }: { status: ReadingStatusResponse; kind: BookKind }) {
  // Checkpoints are a private journal: hidden on read-only deploys and on
  // another reader's public profile (a write there would hit the VIEWER's account).
  const readOnly = useReadOnly();
  const [checkIn, setCheckIn] = useState(false);
  const [open, setOpen] = useState<"last" | "next" | null>(null);
  const current = status.currently_reading;
  const last = status.last_read;
  const next = status.reading_next;
  return (
    <div className="grid sm:grid-cols-3 gap-3">
      <SlotCard label="Last Read" slot={last} predicted={false} onTap={last ? () => setOpen("last") : undefined} />
      <SlotCard
        label="Currently Reading"
        slot={status.currently_reading}
        predicted={true}
        hero
        onTap={current && !readOnly ? () => setCheckIn(true) : undefined}
        tapNote="Tap to check in · log progress and a gut score"
      />
      <SlotCard label="Reading Next" slot={next} predicted={true} onTap={next ? () => setOpen("next") : undefined} />
      {open === "last" && last && (
        <LibraryBookSheet
          book={{
            kind, title: last.title, author: last.author, wa: last.wa, rank: last.rank,
            genre: last.genre, series: last.series || null, series_number: last.series_number,
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {open === "next" && next && (
        <BookDetailSheet
          kind={kind}
          title={next.title}
          author={next.author}
          score={next.wa != null ? next.wa.toFixed(2) : "—"}
          scoreLabel="Predicted WA"
          kicker="Reading next"
          facts={[next.genre, next.series ? seriesLabel(next.series, next.series_number) : null]}
          onClose={() => setOpen(null)}
        />
      )}
      {checkIn && current && (
        <BottomSheet label={`Check in on ${current.title}`} onClose={() => setCheckIn(false)}>
          <MidBookReviews slot={current} kind={kind} bare />
        </BottomSheet>
      )}
    </div>
  );
}

/* ── Reading status panel ─────────────────────────────────────────────────
   Last read / currently reading / reading next (tap the current read to check
   in). It leads the Stats page; /reading redirects there. No Fiction /
   Nonfiction tabs: the fiction row always shows, and a nonfiction row joins
   it only while a nonfiction book is actually being read (or when nonfiction
   is the only track with anything to show). */

const hasAny = (s: ReadingStatusResponse | null) =>
  !!s && !!(s.last_read || s.currently_reading || s.reading_next);

export default function ReadingStatusPanel({
  fiction,
  nonfiction,
}: {
  fiction: ReadingStatusResponse | null;
  nonfiction: ReadingStatusResponse | null;
}) {
  const showFiction = hasAny(fiction);
  const showNon = !!nonfiction?.currently_reading || (!showFiction && hasAny(nonfiction));
  if (!showFiction && !showNon) return null;
  return (
    <section aria-label="Reading" className="mb-8 flex flex-col gap-4">
      {showFiction && <StatusTab status={fiction!} kind="fiction" />}
      {showNon && (
        <div>
          {showFiction && (
            <p className="text-xs font-semibold uppercase tracking-widest mb-2" style={{ color: "var(--color-faint)" }}>
              Nonfiction
            </p>
          )}
          <StatusTab status={nonfiction!} kind="nonfiction" />
        </div>
      )}
    </section>
  );
}
