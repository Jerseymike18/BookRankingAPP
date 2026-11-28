"use client";

import { useEffect, useRef, useState } from "react";
import { knownCover, requestCover } from "@/lib/covers";

/**
 * A book's cover, 2:3, looked up lazily (lib/covers.ts) once it nears the
 * viewport. Until a cover arrives — or when none exists, or in the static
 * showcase — it shows a quiet placeholder with the title's first letter, so rows
 * keep their shape and never jump.
 */
export default function BookCover({
  title,
  author,
  className = "",
}: {
  title: string;
  author: string;
  /** Sizing utilities (width; height follows from the 2:3 ratio). */
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState<string | null | undefined>(() => knownCover(title, author));
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (url !== undefined) return;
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
  }, [title, author, url]);

  const showImg = !!url && !failed;
  return (
    <span ref={ref} className={`book-cover ${className}`} aria-hidden="true">
      {!(showImg && loaded) && (
        <span className="book-cover-initial">{(title.trim()[0] ?? "").toUpperCase()}</span>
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
