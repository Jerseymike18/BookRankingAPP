"use client";

import { reducedMotion } from "@/lib/appearance";
import { useEffect, useRef, useState } from "react";
import { formatFrame, parseCountable } from "@/lib/count-up";

/**
 * A stat card's big number, counted up from zero when it first scrolls into
 * view. Presentation only: `text` is the caller's already-formatted value
 * ("7.42", "1,204", "81.4%") and the count ALWAYS lands on that exact string.
 * Only the in-between frames are synthesised, using the same decimals and
 * thousands grouping. Text with no leading number ("—", "S+") renders as is,
 * and readers who ask for reduced motion get the final value immediately.
 */
const DURATION_MS = 700;
export default function CountUp({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(text);

  useEffect(() => {
    const p = parseCountable(text);
    const el = ref.current;
    if (!p || !el || p.value === 0) return;
    if (reducedMotion()) return;
    let raf = 0;
    let done = false;
    const io = new IntersectionObserver((entries) => {
      if (done || !entries.some((e) => e.isIntersecting)) return;
      done = true;
      io.disconnect();
      const t0 = performance.now();
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / DURATION_MS);
        const eased = 1 - Math.pow(1 - k, 3);
        // The last frame is the caller's own string, never a re-format of it.
        setShown(k >= 1 ? text : formatFrame(p, p.value * eased));
        if (k < 1) raf = requestAnimationFrame(step);
      };
      setShown(formatFrame(p, 0));
      raf = requestAnimationFrame(step);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
      setShown(text);
    };
  }, [text]);

  return (
    <span ref={ref} aria-label={text}>
      <span aria-hidden="true">{shown}</span>
    </span>
  );
}
