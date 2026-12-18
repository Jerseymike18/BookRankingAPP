"use client";

import { useFmtScore, useSetting } from "@/lib/use-appearance";
import { useEffect, useRef, useState } from "react";
import { knownCover, requestCover } from "@/lib/covers";

/**
 * A book's cover, 2:3, looked up lazily (lib/covers.ts) once it nears the
 * viewport. While the lookup or the image is in flight it shows a quiet
 * placeholder with the title's first letter, so rows keep their shape and never
 * jump. Once it's known there is no cover — none exists, the image failed, or
 * the static showcase (which never looks covers up) — it shows a designed
 * jacket instead (`CoverJacket`). The Appearance "Plain" cover style keeps the
 * initial placeholder and never looks a cover up.
 */
export default function BookCover({
  title,
  author,
  className = "",
  placeholder,
}: {
  title: string;
  author: string;
  /** Sizing utilities (width; height follows from the 2:3 ratio). */
  className?: string;
  /** What shows until (or instead of) the image — the title's initial by default. */
  placeholder?: React.ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const plain = useSetting("covers") === "plain";
  const [url, setUrl] = useState<string | null | undefined>(() => knownCover(title, author));
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  // The same cover element can be handed a different book (the detail sheet
  // switching to a book from its shelves): start over for the new one, during
  // render, so the old jacket never shows under the new title.
  const bookKey = `${title}\u0000${author}`;
  const [shownFor, setShownFor] = useState(bookKey);
  if (shownFor !== bookKey) {
    setShownFor(bookKey);
    setUrl(knownCover(title, author));
    setLoaded(false);
    setFailed(false);
  }

  useEffect(() => {
    if (plain || url !== undefined) return;
    const el = ref.current;
    if (!el) return;
    let live = true;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        requestCover(title, author).then((u) => live && setUrl(u));
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => {
      live = false;
      io.disconnect();
    };
  }, [title, author, url, plain]);

  const showImg = !plain && !!url && !failed;
  // "Plain" keeps its promise of no cover art at all: the quiet initial stays.
  const missing = !plain && (url === null || failed);
  return (
    <span ref={ref} className={`book-cover ${className}`} aria-hidden="true">
      {!(showImg && loaded) && (
        placeholder ?? (missing ? (
          <CoverJacket title={title} author={author} />
        ) : (
          <span className="book-cover-initial">{(title.trim()[0] ?? "").toUpperCase()}</span>
        ))
      )}
      {showImg && (
        // Plain <img>: covers are third-party, already sized (-M), and lazy; the
        // Next image optimizer would proxy every one through our server.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url!}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          style={{ opacity: loaded ? 1 : 0 }}
        />
      )}
    </span>
  );
}

/** One of the six jacket colours (`--cover-1`…`--cover-6`), picked from the
 *  author so a series — and an author's whole shelf — shares a colour. */
function jacketHue(author: string): number {
  let h = 0;
  for (const ch of author.trim().toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (h % 6) + 1;
}

/**
 * The cover a book gets when it has none: a typeset jacket in a deep palette
 * colour — ornament, title, rule, author — inside a thin frame. It scales with
 * the cover's width (container units in `.book-jacket`); below ~3.5rem wide,
 * where a title can't be read, it keeps just the title's initial on the colour.
 */
function CoverJacket({ title, author }: { title: string; author: string }) {
  // The head of the title ("Dune: Deluxe Edition" → "Dune") and the first
  // author of several ("Jordan & Sanderson" → "Jordan").
  const head = title.split(/:\s/)[0].trim() || title;
  const byline = author.split(/\s+(?:&|and)\s+|,\s*/)[0].trim();
  return (
    <span className="book-jacket" data-hue={jacketHue(author)}>
      <span className="book-jacket-frame">
        <span className="book-jacket-orn" />
        <span className="book-jacket-title">{head}</span>
        <span className="book-jacket-rule" />
        <span className="book-jacket-author">{byline}</span>
        <span className="book-jacket-initial">{(head[0] ?? "").toUpperCase()}</span>
      </span>
    </span>
  );
}

/**
 * The row's left anchor: the cover with the score badge pinned to its
 * bottom-right corner (Letterboxd/Beli style), replacing a separate circle.
 * `badgeStyle` is the caller's tier fill (tierBadgeFill / tierCircleStyle).
 */
export function CoverScore({
  title,
  author,
  score,
  badgeStyle,
  className = "w-11 sm:w-12",
}: {
  title: string;
  author: string;
  score: string;
  badgeStyle?: React.CSSProperties;
  className?: string;
}) {
  // The reader's Score format: a two-decimal score ("8.74") may show as
  // "8.7". Anything else the caller passes ("—", a one-decimal component
  // score) is shown as given.
  const fmt = useFmtScore();
  const shown = /^-?\d+\.\d\d$/.test(score) ? fmt(Number(score)) : score;
  return (
    <span className={`cover-score ${className}`}>
      <BookCover title={title} author={author} className="w-full" />
      {/* The caller's fill, but the ring shadow stays the class's (an inline
          boxShadow from tierCircleStyle would erase it). */}
      <span className="wa-badge cover-score-badge" style={{ ...badgeStyle, boxShadow: undefined }}>
        {shown}
      </span>
    </span>
  );
}

/** The tier label as a small pill in the tier's own fill (white text holds >= 3:1
 *  on every fill — see globals.css). Only for SERVER tiers; never a guessed band. */
export function TierTag({ tier, fill }: { tier: string; fill: string }) {
  return (
    <span className="tier-tag" style={{ background: fill }}>
      {tier}
    </span>
  );
}


/**
 * A series' first few volumes fanned out, volume one in front and the next two
 * peeking out behind it — the series equivalent of a single cover. `score`
 * (optional) is pinned to the front cover's corner like CoverScore.
 */
export function CoverStack({
  volumes,
  score,
  badgeStyle,
  className = "w-10 sm:w-11",
}: {
  volumes: { title: string; author: string }[];
  score?: string;
  badgeStyle?: React.CSSProperties;
  className?: string;
}) {
  const shown = volumes.slice(0, 3);
  const behind = shown.slice(1);
  const step = 7; // px each volume behind peeks out
  return (
    <span className="cover-stack">
      {behind.map((v, k) => (
        <span
          key={v.title}
          className={`cover-stack-back ${className}`}
          style={{ left: (behind.length - 1 - k) * step, zIndex: k }}
        >
          <BookCover title={v.title} author={v.author} className="w-full" placeholder={<span />} />
        </span>
      ))}
      <span className={`cover-stack-front ${className}`} style={{ marginLeft: behind.length * step }}>
        <BookCover title={shown[0]?.title ?? ""} author={shown[0]?.author ?? ""} className="w-full" />
        {score && (
          <span className="wa-badge cover-score-badge" style={{ ...badgeStyle, boxShadow: undefined }}>
            {score}
          </span>
        )}
      </span>
    </span>
  );
}
