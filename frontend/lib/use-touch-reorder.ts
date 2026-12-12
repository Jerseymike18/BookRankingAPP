"use client";

import { useCallback, useEffect, useRef } from "react";
import { autoScrollStep, bottomEdge, topEdge } from "@/lib/use-drag-autoscroll";

/**
 * Touch (and pen) dragging for a reorderable list, on a grip handle. Phones
 * can't pick up the cards with the browser's native drag-and-drop (desktop
 * mice still use it), so this does it with pointer events: press the grip and
 * slide; the row under the finger becomes the drop target; let go to drop.
 * Holding near the top or bottom of the screen keeps the page scrolling
 * (the same zones and speeds as useDragAutoScroll).
 *
 * The list's rows must carry `data-reorder-idx={i}`. The handle needs
 * `touch-action: none` so the page doesn't scroll instead.
 */
export function useTouchReorder(opts: {
  /** A drag began on row `i`. */
  onStart: (i: number) => void;
  /** The finger is over row `i`. */
  onOver: (i: number) => void;
  /** Dropped on row `i` (may be the starting row). */
  onDrop: (i: number) => void;
  /** Cancelled (the system took the touch). */
  onCancel: () => void;
}): (i: number) => { onPointerDown: (e: React.PointerEvent) => void } {
  const latest = useRef(opts);
  useEffect(() => {
    latest.current = opts;
  });
  const stopRef = useRef<(() => void) | null>(null);
  useEffect(() => () => stopRef.current?.(), []);

  return useCallback(
    (i: number) => ({
      onPointerDown: (e: React.PointerEvent) => {
        if (e.pointerType === "mouse" || stopRef.current) return; // mice use native drag
        e.preventDefault();
        e.stopPropagation();
        const id = e.pointerId;
        let y = e.clientY;
        let over = i;
        const top = topEdge();
        const bottom = bottomEdge();

        const indexAt = (py: number): number => {
          const rows = [...document.querySelectorAll<HTMLElement>("[data-reorder-idx]")];
          if (!rows.length) return over;
          for (const row of rows) {
            const r = row.getBoundingClientRect();
            if (py >= r.top && py <= r.bottom) return Number(row.dataset.reorderIdx);
          }
          const first = rows[0].getBoundingClientRect();
          return py < first.top ? Number(rows[0].dataset.reorderIdx) : Number(rows[rows.length - 1].dataset.reorderIdx);
        };
        const track = () => {
          const at = indexAt(y);
          if (at !== over) {
            over = at;
            latest.current.onOver(at);
          }
        };

        let raf = 0;
        const tick = () => {
          const step = autoScrollStep(y, top, bottom);
          if (step) {
            window.scrollBy(0, step);
            track(); // the rows moved under a still finger
          }
          raf = requestAnimationFrame(tick);
        };

        const move = (ev: PointerEvent) => {
          if (ev.pointerId !== id) return;
          ev.preventDefault();
          y = ev.clientY;
          track();
        };
        const stop = () => {
          cancelAnimationFrame(raf);
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
          window.removeEventListener("pointercancel", cancel);
          stopRef.current = null;
        };
        const up = (ev: PointerEvent) => {
          if (ev.pointerId !== id) return;
          stop();
          latest.current.onDrop(over);
        };
        const cancel = (ev: PointerEvent) => {
          if (ev.pointerId !== id) return;
          stop();
          latest.current.onCancel();
        };

        window.addEventListener("pointermove", move, { passive: false });
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", cancel);
        stopRef.current = stop;
        raf = requestAnimationFrame(tick);
        latest.current.onStart(i);
        latest.current.onOver(i);
      },
    }),
    [],
  );
}
