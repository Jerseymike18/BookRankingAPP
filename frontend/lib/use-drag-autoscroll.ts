"use client";

import { useEffect } from "react";

/**
 * While `active` (a list item is being dragged with native drag-and-drop),
 * scroll the page whenever the dragged item is held near the top or bottom of
 * the visible area — and keep scrolling for as long as it is held there, or
 * pulled past the edge, until the drag ends. Used by the Up Next queues.
 *
 * The browser's own drag auto-scroll is slow and fires only at the very edge
 * of the window, which the sticky top bar and the phone tab bar cover. So the
 * zones start at the bottom of the visible top bar and the top of the bottom
 * tab bar, and the speed ramps up the deeper into a zone the pointer goes.
 */

const ZONE_PX = 90;     // how far into the list the zone reaches
const MIN_STEP = 3;     // px per frame at the zone's inner edge
const MAX_STEP = 22;    // px per frame at (or past) the screen edge

/** The bottom of the visible sticky header(s) — the top zone starts here. */
export function topEdge(): number {
  let bottom = 0;
  document.querySelectorAll<HTMLElement>("header.app-chrome").forEach((h) => {
    const r = h.getBoundingClientRect();
    if (r.height > 0 && r.top <= 1) bottom = Math.max(bottom, r.bottom);
  });
  return bottom;
}

/** The top of the fixed bottom tab bar (phones), else the window's bottom. */
export function bottomEdge(): number {
  let top = window.innerHeight;
  document.querySelectorAll<HTMLElement>("nav.app-chrome").forEach((n) => {
    const r = n.getBoundingClientRect();
    if (r.height > 0 && r.bottom >= window.innerHeight - 1 && r.top > window.innerHeight / 2) top = Math.min(top, r.top);
  });
  return top;
}

/** Pixels to scroll this frame for a pointer at `y`: negative = up. */
export function autoScrollStep(y: number, top: number, bottom: number): number {
  const ramp = (depth: number) => {
    const k = Math.min(1, Math.max(0, depth / ZONE_PX));
    return MIN_STEP + (MAX_STEP - MIN_STEP) * k * k;
  };
  if (y < top + ZONE_PX) return -ramp(top + ZONE_PX - y);
  if (y > bottom - ZONE_PX) return ramp(y - (bottom - ZONE_PX));
  return 0;
}

export function useDragAutoScroll(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    let y: number | null = null;
    let raf = 0;
    const top = topEdge();
    const bottom = bottomEdge();

    // dragover keeps firing while the item is held still, and its clientY is
    // the pointer's. When the pointer leaves the window (pulled past the top),
    // the events stop and the last position — at the edge — keeps it scrolling.
    const onOver = (e: DragEvent) => {
      if (e.clientY || e.clientX) y = e.clientY;
    };
    const tick = () => {
      if (y != null) {
        const step = autoScrollStep(y, top, bottom);
        if (step) window.scrollBy(0, step);
      }
      raf = requestAnimationFrame(tick);
    };
    document.addEventListener("dragover", onOver);
    raf = requestAnimationFrame(tick);
    return () => {
      document.removeEventListener("dragover", onOver);
      cancelAnimationFrame(raf);
    };
  }, [active]);
}
