"use client";

/* Cover backdrops. Since 2026-12-14 (owner) the wash behind a book is a faded,
 * softly blurred image of its own cover (CoverTintWash); useCoverTint, the
 * sampled colour, remains for anything that needs a single colour.
 * Cover-colour tinting (owner-approved 2026-11-29). Samples a cover's dominant
 * colour in the browser (Open Library / archive.org / Apple covers are served
 * with Access-Control-Allow-Origin: *) and hands it back as an rgb() string
 * for a gentle wash behind the book, mixed into the theme's own surface so it
 * works in light and dark. Strength comes from the --tint-* tokens in
 * globals.css. Presentation only; a cover that can't be read gets no tint. */

import { useEffect, useState } from "react";
import { watchCover } from "@/lib/covers";
import { useSetting } from "@/lib/use-appearance";

const cache = new Map<string, Promise<string | null>>();

/** A saturation-weighted average of the cover, ignoring near-white and
 *  near-black pixels (page edges, text), so a mostly-dark jacket with a red
 *  title reads red rather than mud. */
function sample(url: string): Promise<string | null> {
  let p = cache.get(url);
  if (p) return p;
  p = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      try {
        const w = 24, h = 36;
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        const ctx = c.getContext("2d", { willReadFrequently: true });
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, w, h);
        const d = ctx.getImageData(0, 0, w, h).data;
        let r = 0, g = 0, b = 0, wt = 0;
        for (let i = 0; i < d.length; i += 4) {
          const R = d[i], G = d[i + 1], B = d[i + 2];
          const max = Math.max(R, G, B), min = Math.min(R, G, B);
          if (max < 28 || min > 232) continue;
          const sat = max === 0 ? 0 : (max - min) / max;
          const weight = 0.15 + sat * sat * 2;
          r += R * weight; g += G * weight; b += B * weight; wt += weight;
        }
        if (!wt) return resolve(null);
        resolve(`rgb(${Math.round(r / wt)}, ${Math.round(g / wt)}, ${Math.round(b / wt)})`);
      } catch {
        resolve(null); // tainted canvas (no CORS) → no tint
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
  cache.set(url, p);
  return p;
}

/** The cover's colour, or null until (or unless) it can be read. */
export function useCoverTint(title: string, author: string): string | null {
  const [tint, setTint] = useState<string | null>(null);
  // Plain cover style: no cover art, so nothing to sample (and no image fetch).
  const plain = useSetting("covers") === "plain";
  useEffect(() => {
    if (plain) return;
    let live = true;
    // Wait for the cover to be known (BookCover asks for it when it's on
    // screen); never queue a lookup of our own — that starved visible covers.
    const stop = watchCover(title, author, (u) => {
      if (u) sample(u).then((t) => live && setTint(t));
    });
    return () => { live = false; stop(); };
  }, [title, author, plain]);
  return plain ? null : tint;
}

/** The cover's image URL once known (null until then, or with plain covers). */
export function useCoverUrl(title: string, author: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const plain = useSetting("covers") === "plain";
  useEffect(() => {
    if (plain) return;
    let live = true;
    const stop = watchCover(title, author, (u) => { if (live) setUrl(u ?? null); });
    return () => { live = false; stop(); };
  }, [title, author, plain]);
  return plain ? null : url;
}

/** An absolutely-positioned wash for a card (put it first inside a
 *  `relative overflow-hidden` parent): the cover's colour fading out
 *  left-to-right across the row, mixed into the card surface so it works in
 *  both themes. With `image`, it is instead the book's own cover, softly
 *  blurred and fading out — only for near-cover-shaped cards (the top-3
 *  podium, owner 2026-12-14); on a wide row an image is a cropped or smeared
 *  slice, so rows keep the colour. Strength is the --tint-row token. */
export function CoverTintWash({ image = false, ...rest }: {
  title: string;
  author: string;
  under?: boolean;
  fade?: "right" | "down";
  image?: boolean;
}) {
  return image ? <CoverArtWash {...rest} /> : <CoverColourWash {...rest} />;
}

function CoverColourWash({ title, author, under = false, fade = "right" }: {
  title: string; author: string; under?: boolean; fade?: "right" | "down";
}) {
  const tint = useCoverTint(title, author);
  return (
    <span
      aria-hidden="true"
      className={`cover-tint-wash${under ? " is-under" : ""}`}
      style={{
        background: tint
          ? `linear-gradient(${fade === "down" ? 180 : 90}deg, color-mix(in srgb, ${tint} var(--tint-row), transparent), transparent 100%)`
          : undefined,
        opacity: tint ? 1 : 0,
      }}
    />
  );
}

function CoverArtWash({ title, author, under = false, fade = "right" }: {
  title: string;
  author: string;
  /** Paint beneath the card's content (parent: `relative isolate`) instead of
   *  lifting the next sibling over it — for cards with several children. */
  under?: boolean;
  /** Which way the image fades out. */
  fade?: "right" | "down";
}) {
  const url = useCoverUrl(title, author);
  const [loaded, setLoaded] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return;
    let live = true;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => { if (live) setLoaded(url); };
    img.src = url;
    return () => { live = false; };
  }, [url]);
  const shown = url && loaded === url;
  return (
    <span
      aria-hidden="true"
      className={`cover-tint-wash cover-art-wash is-${fade}${under ? " is-under" : ""}`}
      style={{ opacity: shown ? 1 : 0 }}
    >
      {shown && <span className="cover-art-wash-img" style={{ backgroundImage: `url("${url}")` }} />}
    </span>
  );
}
