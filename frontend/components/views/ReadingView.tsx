"use client";

import { OrderedCards, OptionalCard, useCards } from "@/components/PageCards";

import { tierCircleStyle } from "@/lib/tier-tint";
import { rankHref } from "@/lib/rank-href";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import BottomSheet from "@/components/BottomSheet";
import BookDetailSheet, { LibraryBookSheet } from "@/components/BookDetailSheet";
import Link from "next/link";
import type { Book, ReadingStatusResponse, StatusSlot, BookKind, Recommendation, NonfictionRecommendation } from "@/lib/types";
import { fetchReadQueue, fetchNonfictionReadQueue, stopReading } from "@/lib/api";
import ReadingNowButton, { noteReadingNow } from "@/components/ReadingNowButton";
import {
  BlurbBlock, BuyLink, ComponentScores, NonfictionComponentScores, WhyThisScore, useLazyBlurb,
} from "@/app/read-queue/queue-parts";
import { pagesLabel, seriesLabel } from "@/lib/format";
import { MidBookReviews } from "@/components/MidBookReviews";
import { useReadOnly } from "@/lib/readonly-context";
import { ViewModeButtons } from "@/components/Switches";
import BookCover, { CoverScore } from "@/components/BookCover";
import IntervalBar from "@/components/IntervalBar";
import { useCoverTint } from "@/lib/cover-tint";

/* ── Side cards ───────────────────────────────────────────────────────────
   Compact on purpose: cover, title, author · genre, series, rank. Each card
   is washed with its own cover's colour (the sanctioned cover tint). They sit
   in the column beside the featured card: Last Read, then Reading Next — or,
   while the featured card shows Up Next, the year's best book in gold (plain
   ivory, untinted, so its gold-ink label holds 4.9:1). */

function SlotCard({
  label,
  slot,
  predicted,
  accent,
  className = "",
  onTap,
}: {
  label: string;
  slot: StatusSlot | null;
  predicted: boolean;
  /** "gold": the year's best book — a gold keyline and gold-ink label (direction
   *  A keeps gold for exceptional things: S+, the #1, records). */
  accent?: "gold";
  className?: string;
  /** Makes the card tappable (opens the book's sheet). */
  onTap?: () => void;
}) {
  const coverTint = useCoverTint(slot?.title ?? "", slot?.author ?? "");
  const tint = accent === "gold" ? null : coverTint;
  const cardStyle = {
    background: tint
      ? `linear-gradient(90deg, color-mix(in srgb, ${tint} var(--tint-row), var(--color-surface)), var(--color-surface) 100%)`
      : "var(--color-surface)",
    boxShadow: accent === "gold" ? "0 0 0 1.5px var(--color-gold), var(--shadow-card)" : "var(--shadow-card)",
  };
  const kicker = (
    <div className="flex items-center gap-2">
      <span
        className="text-xs font-semibold uppercase tracking-widest"
        style={{ color: accent === "gold" ? "var(--color-gold-ink)" : "var(--color-muted)" }}
      >
        {label}
      </span>
      {predicted && slot?.wa != null && (
        <span className="text-xs font-medium" style={{ color: "var(--color-sage)" }}>predicted</span>
      )}
    </div>
  );

  if (!slot) {
    return (
      <div className={`rounded-xl p-4 flex flex-col gap-1.5 ${className}`} style={cardStyle}>
        {kicker}
        <p className="text-sm" style={{ color: "var(--color-faint)" }}>—</p>
      </div>
    );
  }

  return (
    <div
      className={`rounded-xl p-4 flex flex-col gap-2.5 min-w-0${onTap ? " book-tap-card" : ""} ${className}`}
      style={cardStyle}
      {...(onTap && {
        role: "button",
        tabIndex: 0,
        "aria-label": `${label}: ${slot.title}`,
        onClick: (e: React.MouseEvent) => { if (!(e.target as HTMLElement).closest("a")) onTap(); },
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onTap(); }
        },
      })}
    >
      {kicker}
      <div className="flex items-start gap-3">
        {slot.wa != null ? (
          <CoverScore title={slot.title} author={slot.author} series={slot.series} volume={slot.series_number} score={slot.wa.toFixed(2)} className="w-14" />
        ) : (
          <BookCover title={slot.title} author={slot.author} series={slot.series} volume={slot.series_number} className="w-14" />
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
    </div>
  );
}

/* ── The featured card ────────────────────────────────────────────────────
   Direction A's forest card, two columns wide: the book in your hands at full
   size — cover, title, its predicted score with the served 80% band, and its
   actions. Several books at once pick which one it shows with the shared
   view-mode pills. With nothing on the go it says so and features the head
   of Up Next, offering Start reading (the same write as the To-Read card's);
   with no Up Next either, it points at To-Read. Read-only pages (the
   showcase, a public profile) get no write buttons — a write there would hit
   the viewer. No cover tint: the forest is the card's colour. */

const ON_FOREST_MUTED = { color: "var(--color-on-forest-muted)" } as const;

function FeaturedCard({
  kind,
  books,
  next,
  dayOf,
  actionsFor,
  onOpenNext,
}: {
  kind: BookKind;
  /** The books on Reading now, earliest start first; empty = nothing on the go. */
  books: StatusSlot[];
  next: StatusSlot | null;
  dayOf: (s: StatusSlot) => number | null;
  actionsFor: (s: StatusSlot) => React.ReactNode;
  /** Opens the Up Next book's prediction. */
  onOpenNext: () => void;
}) {
  const readOnly = useReadOnly();
  const [picked, setPicked] = useState(0);
  const reading = books.length > 0;
  const at = Math.min(picked, books.length - 1);
  const slot = reading ? books[at] : next;
  const day = reading && slot ? dayOf(slot) : null;
  const queueHref = kind === "fiction" ? "/read-queue" : "/read-queue?type=nonfiction";
  const kicker = reading
    ? ["Currently reading", books.length > 1 ? `${books.length} books` : null, day ? `day ${day}` : null]
        .filter(Boolean).join(" · ")
    : next ? "Up next" : "Between books";
  return (
    <div
      className="hero-card featured-card sm:col-span-2"
      style={{ backgroundColor: "var(--color-forest)", color: "var(--color-on-forest)" }}
    >
      {books.length > 1 && (
        <ViewModeButtons
          className="featured-picker"
          ariaLabel="Books being read"
          modes={books.map((b, i) => ({ id: String(i), label: b.title }))}
          value={String(at)}
          onChange={(id) => setPicked(Number(id))}
        />
      )}
      {slot ? (
        <div className="featured-content flex gap-4 sm:gap-6 items-start">
          <BookCover title={slot.title} author={slot.author} series={slot.series} volume={slot.series_number} className="w-20 lg:w-28 flex-shrink-0" />
          <div className="featured-details min-w-0 flex-1 flex flex-col gap-3">
            <div className="min-w-0">
              <p className="hero-label">{kicker}</p>
              <p className="font-display text-xl sm:text-2xl lg:text-3xl font-semibold leading-tight mt-1.5 line-clamp-3">
                {slot.title}
              </p>
              <p className="text-sm mt-1 truncate" style={ON_FOREST_MUTED}>
                {[slot.author, slot.series ? seriesLabel(slot.series, slot.series_number) : null].filter(Boolean).join(" · ")}
              </p>
            </div>
            <FeaturedScore slot={slot} />
            <div className="flex flex-wrap items-center gap-2">
              {reading ? actionsFor(slot) : (
                <>
                  {!readOnly && <ReadingNowButton kind={kind} title={slot.title} tone="forest" />}
                  <button type="button" onClick={onOpenNext} className="featured-btn is-quiet">Prediction</button>
                  {!readOnly && <Link href={queueHref} className="featured-btn is-quiet">To-Read</Link>}
                </>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div>
          <p className="hero-label">{kicker}</p>
          <p className="font-display text-xl sm:text-2xl font-semibold leading-tight mt-1.5">
            What would you like to read next?
          </p>
          {!readOnly && (
            <div className="mt-3">
              <Link href={queueHref} className="featured-btn is-quiet">Browse To-Read</Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The featured book's predicted score, its place on Up Next's ranking and
 *  the served 80% band (fiction only; omitted, never invented, without one). */
function FeaturedScore({ slot }: { slot: StatusSlot }) {
  if (slot.wa == null) {
    return slot.has_prediction === false ? (
      <Link href="/predict" className="text-sm underline self-start" style={{ color: "var(--color-on-forest-accent)" }}>
        No prediction yet
      </Link>
    ) : null;
  }
  const lo = slot.wa_low;
  const hi = slot.wa_high;
  return (
    <div>
      <p className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span className="font-display text-4xl sm:text-5xl font-bold leading-none tabular-nums">{slot.wa.toFixed(2)}</span>
        <span className="text-sm tabular-nums" style={ON_FOREST_MUTED}>
          predicted{slot.rank != null ? ` · #${slot.rank} of ${slot.total}` : ""}
        </span>
      </p>
      {lo != null && hi != null && (
        <div className="mt-3 max-w-sm">
          {/* The shared bar (5–10, as on Predict), so a band looks the same everywhere. */}
          <IntervalBar point={slot.wa} low={lo} high={hi} tone="forest" />
          <p className="text-xs mt-1 tabular-nums" style={ON_FOREST_MUTED}>
            80% range {lo.toFixed(2)}–{hi.toFixed(2)}
            {slot.interval_label ? ` · ${slot.interval_label}` : ""}
            {slot.interval_stale ? " · stale" : ""}
          </p>
        </div>
      )}
    </div>
  );
}

/* ── The current read's actions ──────────────────────────────────────────
   Check in (the mid-book journal), Prediction (everything the engine said
   about it, as the To-Read panel shows it), Rank it (Add a Book, seeded
   with this book, for when it's finished) and Stop reading (off Reading now,
   back to plain To-Read; its start day is dropped, so starting it again
   counts from day 1 — confirmed first). Light buttons on the forest card. */

type AnyRec = (Recommendation & { kind: "fiction" }) | (NonfictionRecommendation & { kind: "nonfiction" });

/** The current read's full prediction: the band, blurb, why-this-score and
 *  every predicted component — read from the To-Read payload, never re-derived. */
function PredictionSheet({ slot, kind, lead, onClose }: {
  slot: StatusSlot;
  kind: BookKind;
  /** The sheet's kicker: "Currently reading" or "Up next". */
  lead: string;
  onClose: () => void;
}) {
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
  const badge = tierCircleStyle(rec);
  const label = rec?.interval_label ?? slot.interval_label;
  return (
    <BookDetailSheet
      kind={kind}
      title={slot.title}
      author={slot.author}
      series={slot.series}
      volume={slot.series_number}
      score={slot.wa != null ? slot.wa.toFixed(2) : "—"}
      predicted
      scoreLabel="Predicted WA"
      tier={rec?.tier}
      tierFill={typeof badge?.background === "string" ? badge.background : undefined}
      badgeStyle={badge}
      range={low != null && high != null ? {
        text: `${low.toFixed(2)}–${high.toFixed(2)}`, basis: label,
        stale: rec?.kind === "fiction" ? rec.interval_stale : slot.interval_stale,
        directional: kind === "nonfiction",
      } : undefined}
      kicker={slot.rank != null ? `${lead} · predicted #${slot.rank} of ${slot.total}` : lead}
      facts={[
        slot.genre,
        rec?.words ? `${Math.round(rec.words / 1000)}k words` : null,
        pagesLabel(rec?.pages),
      ]}
      onClose={onClose}
    >
      <div className="space-y-4">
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

function StatusTab({ status, kind, best }: { status: ReadingStatusResponse; kind: BookKind; best: YearBest | null }) {
  // Checkpoints are a private journal: hidden on read-only deploys and on
  // another reader's public profile (a write there would hit the VIEWER's account).
  const readOnly = useReadOnly();
  const router = useRouter();
  // Several books can be read at once: the featured card shows one at a time
  // (older payloads carry just currently_reading).
  const [checkIn, setCheckIn] = useState<string | null>(null);
  const [open, setOpen] = useState<"last" | "best" | null>(null);
  // The book whose prediction sheet is open: one on Reading now, or Up Next's.
  const [openPred, setOpenPred] = useState<string | null>(null);
  // Stop reading: the book asked about, the save in flight, a refusal, and the
  // books already stopped (hidden at once, before the refreshed status lands).
  const [stopAsk, setStopAsk] = useState<string | null>(null);
  const [stopBusy, setStopBusy] = useState(false);
  const [stopError, setStopError] = useState<{ title: string; msg: string } | null>(null);
  const [stopped, setStopped] = useState<string[]>([]);
  const currents = (status.reading_now?.length ? status.reading_now : (status.currently_reading ? [status.currently_reading] : []))
    .filter((c) => !stopped.includes(c.title));
  const last = status.last_read;
  const next = status.reading_next;
  const checkInSlot = currents.find((c) => c.title === checkIn);
  const predCurrent = currents.find((c) => c.title === openPred);
  const predSlot = predCurrent ?? (next && next.title === openPred ? next : undefined);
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
      <span className="text-xs self-center" style={{ color: "var(--color-on-forest)" }}>
        Stop reading? The day count resets.
      </span>
      <button type="button" onClick={() => stop(current.title)} disabled={stopBusy}
              className="featured-btn is-danger disabled:opacity-40">
        {stopBusy ? "Stopping…" : "Stop"}
      </button>
      <button type="button" onClick={() => setStopAsk(null)} disabled={stopBusy} className="featured-btn is-quiet">
        Keep reading
      </button>
    </>
  ) : (
    <>
      {!readOnly && (
        <button type="button" onClick={() => setCheckIn(current.title)} className="featured-btn is-quiet">
          Check in
        </button>
      )}
      <button type="button" onClick={() => setOpenPred(current.title)} className="featured-btn is-quiet">
        Prediction
      </button>
      {!readOnly && (
        <Link href={rankHref(current, kind)} className="featured-btn is-primary">
          Rank it
        </Link>
      )}
      {canStop(current) && (
        <button type="button" onClick={() => { setStopError(null); setStopAsk(current.title); }}
                className="featured-btn is-quiet">
          Stop reading
        </button>
      )}
      {stopError?.title === current.title && (
        <span className="text-xs self-center w-full" style={{ color: "var(--color-on-forest)" }} role="alert">
          {stopError.msg}
        </span>
      )}
    </>
  );
  // The year's best, as a side card and a library sheet.
  const bestSlot: StatusSlot | null = best && {
    title: best.book.title,
    author: best.book.author,
    genre: best.book.genre,
    series: best.book.series,
    series_number: best.book.series_number,
    has_prediction: true,
    wa: best.book.wa,
    rank: best.book.rank,
    total: best.total,
    category_avgs: best.book.category_avgs,
  };
  const { hidden, order } = useCards();
  const rearranged = order.some(id => id.startsWith(kind + "-"));
  const featured = !hidden.includes(kind + "-now");
  const lastVisible = !hidden.includes(kind + "-last");
  const otherVisible = currents.length > 0 ? !hidden.includes(kind + "-next") : !!bestSlot && !hidden.includes(kind + "-best");
  const side = lastVisible || otherVisible;
  if (!featured && !side) return null;
  const sheetBook = (b: StatusSlot) => ({
    kind, title: b.title, author: b.author, wa: b.wa, rank: b.rank,
    genre: b.genre, series: b.series || null, series_number: b.series_number,
  });
  const lead = featured && <OptionalCard id={`${kind}-now`}><FeaturedCard
      kind={kind}
      books={currents}
      next={next}
      dayOf={dayOf}
      actionsFor={actionsFor}
      onOpenNext={() => next && setOpenPred(next.title)}
    /></OptionalCard>;
  const previous = lastVisible && <OptionalCard id={`${kind}-last`}><SlotCard
      label="Last Read"
      slot={last}
      predicted={false}
      className="sm:flex-1"
      onTap={last ? () => setOpen("last") : undefined}
    /></OptionalCard>;
  const other = otherVisible && (currents.length > 0 ? (
    <OptionalCard id={`${kind}-next`}><SlotCard
      label="Reading Next"
      slot={next}
      predicted={true}
      className="sm:flex-1"
      onTap={next ? () => setOpenPred(next.title) : undefined}
    /></OptionalCard>
  ) : bestSlot ? (
    <OptionalCard id={`${kind}-best`}><SlotCard
      label={best!.label}
      slot={bestSlot}
      predicted={false}
      accent="gold"
      className="sm:flex-1"
      onTap={() => setOpen("best")}
    /></OptionalCard>
  ) : null);
  return (
    <div className={rearranged ? "grid gap-3 sm:grid-cols-2 custom-shelf" : featured && side ? "grid gap-3 sm:grid-cols-3" : "grid gap-3"}>
      {rearranged ? (
        <OrderedCards>{lead}{previous}{other}</OrderedCards>
      ) : (
        <>
          {lead}
          {side && <div className="flex flex-col gap-3 min-w-0">{previous}{other}</div>}
        </>
      )}
      {open === "last" && last && <LibraryBookSheet book={sheetBook(last)} onClose={() => setOpen(null)} />}
      {open === "best" && bestSlot && <LibraryBookSheet book={sheetBook(bestSlot)} onClose={() => setOpen(null)} />}
      {predSlot && (
        <PredictionSheet
          slot={predSlot}
          kind={kind}
          lead={predCurrent ? "Currently reading" : "Up next"}
          onClose={() => setOpenPred(null)}
        />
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
   The featured card (the current read, or Up Next) with Last Read and Reading
   Next — or the year's best — beside it. It leads the Stats page; /reading
   redirects there. No Fiction / Nonfiction tabs: the fiction row always
   shows, and a nonfiction row joins it only while a nonfiction book is
   actually being read (or when nonfiction is the only track with anything
   to show). With both rows up, each is named, and the track with a book on
   the go leads. */

/** The year's best book on one track, for the gold side card. */
export type YearBest = { label: string; book: Book; total: number };

const hasAny = (s: ReadingStatusResponse | null) =>
  !!s && !!(s.last_read || s.currently_reading || s.reading_next || s.reading_now?.length);
const isReading = (s: ReadingStatusResponse | null) =>
  !!s && !!(s.currently_reading || s.reading_now?.length);

export default function ReadingStatusPanel({
  fiction,
  nonfiction,
  best,
}: {
  fiction: ReadingStatusResponse | null;
  nonfiction: ReadingStatusResponse | null;
  best?: { fiction: YearBest | null; nonfiction: YearBest | null };
}) {
  const router = useRouter();
  const showFiction = hasAny(fiction) || (!!fiction && !hasAny(nonfiction));
  const showNon = isReading(nonfiction) || (!showFiction && hasAny(nonfiction));

  const rows: { kind: BookKind; status: ReadingStatusResponse }[] = [
    ...(showFiction ? [{ kind: "fiction" as const, status: fiction! }] : []),
    ...(showNon ? [{ kind: "nonfiction" as const, status: nonfiction! }] : []),
  ];
  if (rows.length === 2 && isReading(nonfiction) && !isReading(fiction)) rows.reverse();
  return (
    <section aria-label="Reading" className="mb-8 flex flex-col gap-4 reading-slots">
      {(!fiction || !nonfiction) && (
        <p role="status" className="text-sm" style={{ color: "var(--color-muted)" }}>
          Reading status unavailable for {!fiction && !nonfiction ? "both shelves" : !fiction ? "fiction" : "nonfiction"}.{" "}
          <button type="button" onClick={() => router.refresh()} className="underline">Retry</button>
        </p>
      )}
      {rows.map(({ kind, status }) => (
        <div key={kind} data-reading-shelf={kind} className="reading-shelf">
          {rows.length > 1 && (
            <p className="text-xs font-semibold uppercase tracking-widest mb-2" style={{ color: "var(--color-faint)" }}>
              {kind === "fiction" ? "Fiction" : "Nonfiction"}
            </p>
          )}
          <StatusTab status={status} kind={kind} best={best?.[kind] ?? null} />
        </div>
      ))}
    </section>
  );
}
