"use client";

import { useFmtScore, useSetting } from "@/lib/use-appearance";
import { useEffect, useRef, useState } from "react";
import { jacketDesign, largeCover, volumeLabel } from "@/lib/jacket";
import { knownCover, requestCover } from "@/lib/covers";

export type JacketInfo = {
  series?: string | null;
  volume?: string | number | null;
};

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
  series,
  volume,
  className = "",
  placeholder,
}: JacketInfo & {
  title: string;
  author: string;
  /** Sizing utilities (width; height follows from the 2:3 ratio). */
  className?: string;
  /** What shows until (or instead of) the image — the title's initial by default. */
  placeholder?: React.ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const plain = useSetting("covers") === "plain";
  // A second copy of a book (e.g. in the streamed top three) can reach
  // hydration after the first one has populated the browser cache. Start
  // with the same initial as the server. requestCover reuses cached results.
  const [url, setUrl] = useState<string | null>();
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [originalOnly, setOriginalOnly] = useState(false);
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
    setOriginalOnly(false);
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

  const image = !plain && !failed ? url : null;
  const large = image && !originalOnly ? largeCover(image) : null;
  // "Plain" keeps its promise of no cover art at all: the quiet initial stays.
  const missing = !plain && (url === null || failed);
  return (
    <span ref={ref} className={`book-cover ${className}`} aria-hidden="true">
      {!(image && loaded) && (
        placeholder ?? (missing ? (
          <CoverJacket title={title} author={author} series={series} volume={volume} />
        ) : (
          <span className="book-cover-initial">{(title.trim()[0] ?? "").toUpperCase()}</span>
        ))
      )}
      {image && (
        // The browser picks a size from the actual lazy image width and DPR.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={image}
          src={image}
          srcSet={large ? `${image} 180w, ${large} 500w` : undefined}
          sizes={large ? "auto, 80px" : undefined}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={(event) => {
            // Some providers return a one-pixel placeholder with HTTP 200.
            if (event.currentTarget.naturalWidth <= 1) setFailed(true);
            else setLoaded(true);
          }}
          onError={(event) => {
            if (large && event.currentTarget.currentSrc === large) setOriginalOnly(true);
            else setFailed(true);
          }}
          style={{ opacity: loaded ? 1 : 0 }}
        />
      )}
    </span>
  );
}

/**
 * The cover a book gets when it has none: a typeset jacket in a deep palette
 * colour — ornament, title, rule, author — inside a thin frame. It scales with
 * the cover's width (container units in `.book-jacket`); below ~3.5rem wide,
 * where a title can't be read, it keeps just the title's initial on the colour.
 */
function CoverJacket({ title, author, series, volume }: JacketInfo & { title: string; author: string }) {
  const number = series && volumeLabel(volume);
  // The head of the title ("Dune: Deluxe Edition" → "Dune") and the first
  // author of several ("Jordan & Sanderson" → "Jordan").
  const head = title.split(/:\s/)[0].trim() || title;
  const byline = author.split(/\s+(?:&|and)\s+|,\s*/)[0].trim();
  return (
    <span className="book-jacket" data-hue={jacketDesign(title, author, series)}>
      <span className="book-jacket-frame">
        {number ? <span className="book-jacket-volume">{number}</span> : <span className="book-jacket-orn" />}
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
  series,
  volume,
  score,
  badgeStyle,
  className = "w-12 sm:w-14",
}: JacketInfo & {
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
      <BookCover title={title} author={author} series={series} volume={volume} className="w-full" />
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
    <span className="tier-tag" data-tier={tier} style={{ background: fill }}>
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
  series,
  score,
  badgeStyle,
  className = "w-10 sm:w-11",
}: {
  series?: string;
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
        <BookCover series={series} title={shown[0]?.title ?? ""} author={shown[0]?.author ?? ""} className="w-full" />
        {score && (
          <span className="wa-badge cover-score-badge" style={{ ...badgeStyle, boxShadow: undefined }}>
            {score}
          </span>
        )}
      </span>
    </span>
  );
}
