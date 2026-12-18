"use client";

import { rankHref } from "@/lib/rank-href";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import BottomSheet from "@/components/BottomSheet";
import BookDetailSheet, { LibraryBookSheet } from "@/components/BookDetailSheet";
import Link from "next/link";
import type { ReadingStatusResponse, StatusSlot, BookKind, Recommendation, NonfictionRecommendation } from "@/lib/types";
import { fetchReadQueue, fetchNonfictionReadQueue, stopReading } from "@/lib/api";
import ReadingNowButton, { noteReadingNow } from "@/components/ReadingNowButton";
import {
  BlurbBlock, BuyLink, ComponentScores, NonfictionComponentScores, WhyThisScore, useLazyBlurb,
} from "@/app/read-queue/queue-parts";
import { pagesLabel, seriesLabel } from "@/lib/format";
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
  actions,
}: {
  label: string;
  slot: StatusSlot | null;
  predicted: boolean;
  /** The book in your hands right now — drawn with the sage ring. */
  hero?: boolean;
  /** Makes the card tappable (opens the book's sheet). */
  onTap?: () => void;
  /** A row of buttons along the card's foot (the current read's actions). */
  actions?: React.ReactNode;
}) {
  const tint = useCoverTint(slot?.title ?? "", slot?.author ?? "");
  const cardStyle = {
    background: tint
      ? `linear-gradient(90deg, color-mix(in srgb, ${tint} var(--tint-row), var(--color-surface)), var(--color-surface) 100%)`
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
        "aria-label": `Open ${slot.title}`,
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
      {actions && <div className="flex flex-wrap gap-1.5 mt-auto pt-0.5">{actions}</div>}
    </div>
  );
}

/* ── Nothing on the go ────────────────────────────────────────────────────
   The middle card when no book is on Reading now. Rather than a lone "—" in
   the most prominent spot on Stats, it says so, names the book at the head of
   Up Next and offers to start it (ReadingNowButton: the same write as the
   To-Read card's), with To-Read one tap away. Read-only pages (the showcase, a
   public profile) get the words only — a write there would hit the viewer. */

function EmptyCurrentCard({ kind, next }: { kind: BookKind; next: StatusSlot | null }) {
  const readOnly = useReadOnly();
  const queueHref = kind === "fiction" ? "/read-queue" : "/read-queue?type=nonfiction";
  return (
    <div
      className="rounded-xl p-4 flex flex-col gap-1.5 min-w-0"
      style={{ background: "var(--color-surface)", boxShadow: "0 0 0 1.5px var(--color-sage), var(--shadow-card)" }}
    >
      <span className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--color-muted)" }}>
        Currently Reading
      </span>
      <p className="font-display font-bold text-base leading-tight" style={{ color: "var(--color-ink)" }}>
        Nothing on the go
      </p>
      <p className="text-sm" style={{ color: "var(--color-muted)" }}>
        {next ? (
          <>Next up is <span className="font-semibold" style={{ color: "var(--color-ink)" }}>{next.title}</span>.</>
        ) : (
          "Pick your next book from To-Read."
        )}
      </p>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-1.5 mt-auto pt-1.5">
          {next && <ReadingNowButton kind={kind} title={next.title} />}
          <Link href={queueHref} className={ACTION_BTN} style={QUIET}>
            Browse To-Read
          </Link>
        </div>
      )}
    </div>
  );
}

/* ── Several books at once ─────────────────────────────────────────────────
   ONE Currently Reading card, about the size of the single-book card, split
   into halves — a smaller cover and title per book (more than two scroll
   sideways, two at a time). Tap a half to choose it; the card's foot carries
   the chosen book's actions and the card takes its cover colour. */

function SplitCurrentCard({
  books,
  dayOf,
  actionsFor,
}: {
  books: StatusSlot[];
  dayOf: (s: StatusSlot) => number | null;
  actionsFor: (s: StatusSlot) => React.ReactNode;
}) {
  const [picked, setPicked] = useState(0);
  const sel = books[Math.min(picked, books.length - 1)];
  const tint = useCoverTint(sel.title, sel.author);
  return (
    <div
      className="rounded-xl p-4 flex flex-col gap-2.5 min-w-0"
      style={{
        background: tint
          ? `linear-gradient(90deg, color-mix(in srgb, ${tint} var(--tint-row), var(--color-surface)), var(--color-surface) 100%)`
          : "var(--color-surface)",
        boxShadow: "0 0 0 1.5px var(--color-sage), var(--shadow-card)",
      }}
    >
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--color-muted)" }}>
          Currently Reading
        </span>
        <span className="text-xs font-medium tabular-nums" style={{ color: "var(--color-sage)" }}>{books.length} books</span>
      </div>
      <div className="flex gap-2 overflow-x-auto -mx-1 px-1" role="radiogroup" aria-label="Books being read">
        {books.map((b, i) => {
          const on = b === sel;
          const day = dayOf(b);
          return (
            <button
              key={b.title}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => setPicked(i)}
              className="flex items-start gap-2 rounded-lg p-1.5 text-left min-w-0 flex-shrink-0 transition-colors"
              style={{
                flexBasis: "calc(50% - 0.25rem)",
                background: on ? "var(--color-sage-light)" : "transparent",
                boxShadow: on ? "inset 0 0 0 1px var(--color-sage)" : "none",
              }}
            >
              {b.wa != null ? (
                <CoverScore title={b.title} author={b.author} score={b.wa.toFixed(2)} className="w-10 flex-shrink-0" />
              ) : (
                <BookCover title={b.title} author={b.author} className="w-10 flex-shrink-0" />
              )}
              <span className="min-w-0">
                <span className="block font-display font-bold text-sm leading-tight line-clamp-2" style={{ color: "var(--color-ink)" }}>
                  {b.title}
                </span>
                <span className="block text-xs mt-0.5 truncate" style={{ color: "var(--color-muted)" }}>{b.author}</span>
                {day != null && (
                  <span className="block text-[11px] mt-0.5 tabular-nums" style={{ color: "var(--color-faint)" }}>day {day}</span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-1.5 mt-auto pt-0.5">{actionsFor(sel)}</div>
    </div>
  );
}

/* ── The current read's actions ──────────────────────────────────────────
   Check in (the mid-book journal), Prediction (everything the engine said
   about it, as the To-Read panel shows it), Rank it (Add a Book, seeded
   with this book, for when it's finished) and Stop reading (off Reading now,
   back to plain To-Read; its start day is dropped, so starting it again
   counts from day 1 — confirmed first). */

const ACTION_BTN = "btn-quiet text-xs font-semibold px-3 py-1.5 rounded-lg";
const QUIET = { color: "var(--color-ink)" } as const;
const PRIMARY = { background: "var(--color-sage)", color: "var(--color-on-accent)" } as const;
const DANGER = { background: "var(--color-danger)", color: "var(--color-on-accent)" } as const;

type AnyRec = (Recommendation & { kind: "fiction" }) | (NonfictionRecommendation & { kind: "nonfiction" });

/** The current read's full prediction: the band, blurb, why-this-score and
 *  every predicted component — read from the To-Read payload, never re-derived. */
function PredictionSheet({ slot, kind, onClose }: { slot: StatusSlot; kind: BookKind; onClose: () => void }) {
  const [rec, setRec] = useState<AnyRec | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const load: Promise<AnyRec | undefined> = kind === "fiction"
      ? fetchReadQueue(undefined, false).then((d) => {
          const r = d.recommendations.find((x) => x.title === slot.title);
          return r && { ...r, kind: "fiction" as const };
        })
      : fetchNonfictionReadQueue().then((d) => {
          const r = d.recommendations.find((x) => x.title === slot.title);
          return r && { ...r, kind: "nonfiction" as const };
        });
    load.then((r) => { if (live) setRec(r ?? null); }).catch(() => { if (live) setRec(null); });
    return () => { live = false; };
  }, [kind, slot.title]);
  const low = rec?.wa_low ?? slot.wa_low;
  const high = rec?.wa_high ?? slot.wa_high;
  const label = rec?.interval_label ?? slot.interval_label;
  return (
    <BookDetailSheet
      kind={kind}
      title={slot.title}
      author={slot.author}
      score={slot.wa != null ? slot.wa.toFixed(2) : "—"}
      scoreLabel="Predicted WA"
      kicker={slot.rank != null ? `Currently reading · predicted #${slot.rank} of ${slot.total}` : "Currently reading"}
      facts={[
        slot.genre,
        slot.series ? seriesLabel(slot.series, slot.series_number) : null,
        rec?.words ? `${Math.round(rec.words / 1000)}k words` : null,
        pagesLabel(rec?.pages),
      ]}
      onClose={onClose}
    >
      <div className="space-y-4">
        {low != null && high != null && (
          <p className="text-sm" style={{ color: "var(--color-muted)" }}>
            80% likely{" "}
            <strong className="tabular-nums" style={{ color: "var(--color-ink)" }}>
              {low.toFixed(2)}–{high.toFixed(2)}
            </strong>
            {label ? ` (${label})` : ""}
            {(rec?.kind === "fiction" ? rec.interval_stale : slot.interval_stale) ? " · stale" : ""}
          </p>
        )}
        {rec === undefined && (
          <p className="text-sm" style={{ color: "var(--color-faint)" }}>Loading the prediction…</p>
        )}
        {rec === null && slot.wa == null && (
          <p className="text-sm" style={{ color: "var(--color-faint)" }}>
            No prediction yet. <Link href="/predict" className="underline" style={{ color: "var(--color-sage)" }}>Predict it</Link>
          </p>
        )}
        {rec?.kind === "fiction" && <FictionPrediction rec={rec} />}
        {rec?.kind === "nonfiction" && (
          <>
            <BlurbBlock blurb={rec.blurb} />
            <NonfictionComponentScores components={rec.components} />
          </>
        )}
        <BuyLink title={slot.title} author={slot.author} />
      </div>
    </BookDetailSheet>
  );
}

function FictionPrediction({ rec }: { rec: Recommendation }) {
  const { blurb } = useLazyBlurb(rec.title, rec.blurb);
  return (
    <>
      <BlurbBlock blurb={blurb} />
      <WhyThisScore why={rec.why} genre={rec.genre} wa={rec.wa} />
      <ComponentScores components={rec.components} genre={rec.genre} />
    </>
  );
}

function StatusTab({ status, kind }: { status: ReadingStatusResponse; kind: BookKind }) {
  // Checkpoints are a private journal: hidden on read-only deploys and on
  // another reader's public profile (a write there would hit the VIEWER's account).
  const readOnly = useReadOnly();
  const router = useRouter();
  // Several books can be read at once: one hero card per book on Reading now
  // (older payloads carry just currently_reading).
  const [checkIn, setCheckIn] = useState<string | null>(null);
  const [open, setOpen] = useState<"last" | "next" | null>(null);
  const [openCurrent, setOpenCurrent] = useState<string | null>(null);
  // Stop reading: the book asked about, the save in flight, a refusal, and the
  // books already stopped (hidden at once, before the refreshed status lands).
  const [stopAsk, setStopAsk] = useState<string | null>(null);
  const [stopBusy, setStopBusy] = useState(false);
  const [stopError, setStopError] = useState<{ title: string; msg: string } | null>(null);
  const [stopped, setStopped] = useState<string[]>([]);
  const currents = (status.reading_now ?? (status.currently_reading ? [status.currently_reading] : []))
    .filter((c) => !stopped.includes(c.title));
  const last = status.last_read;
  const next = status.reading_next;
  const checkInSlot = currents.find((c) => c.title === checkIn);
  const predSlot = currents.find((c) => c.title === openCurrent);
  const dayOf = (c: StatusSlot) => ("days_reading" in c && typeof c.days_reading === "number" ? c.days_reading : null);
  // Only a book with a start day is on Reading now (a legacy slot has none).
  const canStop = (c: StatusSlot) => !readOnly && "started_on" in c && !!c.started_on;
  const stop = async (title: string) => {
    setStopBusy(true);
    setStopError(null);
    try {
      await stopReading(kind, title);
      noteReadingNow(kind, title, null);
      setStopped((s) => [...s, title]);
      setStopAsk(null);
      router.refresh();
    } catch (e) {
      setStopError({ title, msg: e instanceof Error ? e.message : "Could not stop reading." });
    } finally {
      setStopBusy(false);
    }
  };
  const actionsFor = (current: StatusSlot) => stopAsk === current.title ? (
    <>
      <span className="text-xs self-center" style={{ color: "var(--color-danger)" }}>
        Stop reading? The day count resets.
      </span>
      <button type="button" onClick={() => stop(current.title)} disabled={stopBusy}
              className={`${ACTION_BTN} disabled:opacity-40`} style={DANGER}>
        {stopBusy ? "Stopping…" : "Stop"}
      </button>
      <button type="button" onClick={() => setStopAsk(null)} disabled={stopBusy} className={ACTION_BTN} style={QUIET}>
        Keep reading
      </button>
    </>
  ) : (
    <>
      {!readOnly && (
        <button type="button" onClick={() => setCheckIn(current.title)} className={ACTION_BTN} style={QUIET}>
          Check in
        </button>
      )}
      <button type="button" onClick={() => setOpenCurrent(current.title)} className={ACTION_BTN} style={QUIET}>
        Prediction
      </button>
      {!readOnly && (
        <Link href={rankHref(current, kind)} className={ACTION_BTN} style={PRIMARY}>
          Rank it
        </Link>
      )}
      {canStop(current) && (
        <button type="button" onClick={() => { setStopError(null); setStopAsk(current.title); }}
                className={ACTION_BTN} style={QUIET}>
          Stop reading
        </button>
      )}
      {stopError?.title === current.title && (
        <span className="text-xs self-center w-full" style={{ color: "var(--color-danger)" }} role="alert">
          {stopError.msg}
        </span>
      )}
    </>
  );
  return (
    <div className="grid sm:grid-cols-3 gap-3">
      <SlotCard label="Last Read" slot={last} predicted={false} onTap={last ? () => setOpen("last") : undefined} />
      {currents.length > 1 ? (
        <SplitCurrentCard books={currents} dayOf={dayOf} actionsFor={actionsFor} />
      ) : currents.length === 1 ? (
        <SlotCard
          label={dayOf(currents[0]) ? `Currently Reading · day ${dayOf(currents[0])}` : "Currently Reading"}
          slot={currents[0]}
          predicted={true}
          hero
          actions={actionsFor(currents[0])}
        />
      ) : (
        <EmptyCurrentCard kind={kind} next={next} />
      )}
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
      {predSlot && (
        <PredictionSheet slot={predSlot} kind={kind} onClose={() => setOpenCurrent(null)} />
      )}
      {checkInSlot && (
        <BottomSheet label={`Check in on ${checkInSlot.title}`} onClose={() => setCheckIn(null)}>
          <MidBookReviews slot={checkInSlot} kind={kind} bare />
        </BottomSheet>
      )}
    </div>
  );
}

/* ── Reading status panel ─────────────────────────────────────────────────
   Last read / currently reading / reading next (the current read carries
   Check in / Prediction / Rank it buttons). It leads the Stats page; /reading redirects there. No Fiction /
   Nonfiction tabs: the fiction row always shows, and a nonfiction row joins
   it only while a nonfiction book is actually being read (or when nonfiction
   is the only track with anything to show). */

const hasAny = (s: ReadingStatusResponse | null) =>
  !!s && !!(s.last_read || s.currently_reading || s.reading_next || s.reading_now?.length);

export default function ReadingStatusPanel({
  fiction,
  nonfiction,
}: {
  fiction: ReadingStatusResponse | null;
  nonfiction: ReadingStatusResponse | null;
}) {
  const showFiction = hasAny(fiction);
  const showNon = !!nonfiction?.currently_reading || !!nonfiction?.reading_now?.length
    || (!showFiction && hasAny(nonfiction));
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
