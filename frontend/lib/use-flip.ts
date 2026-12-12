"use client";

import { reducedMotion } from "@/lib/appearance";
import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * FLIP: when the children of `container` that carry `data-flip="<key>"` change
 * position between renders (a list re-sorting), each one slides from where it
 * was to where it is now instead of jumping. Positions are offsets within the
 * container, so scrolling between renders never reads as movement. Reduced
 * motion: no animation. Presentation only.
 */
export function useFlip(container: RefObject<HTMLElement | null>) {
  const last = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const el = container.current;
    if (!el) return;
    const reduce = reducedMotion();
    const next = new Map<string, number>();
    el.querySelectorAll<HTMLElement>("[data-flip]").forEach((item) => {
      const key = item.dataset.flip!;
      const top = item.offsetTop;
      next.set(key, top);
      const was = last.current.get(key);
      if (!reduce && was != null && Math.abs(was - top) > 1) {
        item.animate(
          [{ transform: `translateY(${was - top}px)` }, { transform: "translateY(0)" }],
          { duration: 420, easing: "cubic-bezier(0.32, 0.72, 0, 1)" },
        );
      }
    });
    last.current = next;
  });
}
