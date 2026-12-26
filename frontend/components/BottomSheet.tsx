"use client";

/**
 * BOTTOM SHEET — a native-style modal that slides up from the bottom of the
 * screen. Used by intercepted routes (app/@modal/…), so the URL reflects the
 * sheet: Back closes it, and a reload lands on the full page instead.
 *
 * Closes on: the ✕ button, a tap on the dimmed backdrop, Escape, or dragging
 * the grab handle down. Closing plays the slide-down, then `router.back()`
 * and a `router.refresh()` so the page underneath shows anything just saved.
 *
 * On wide screens it is a bottom-anchored panel capped at max-w-3xl. Fable
 * tokens only.
 */

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const EXIT_MS = 220;

export default function BottomSheet({
  children,
  label,
  onClose,
}: {
  children: React.ReactNode;
  /** Accessible name for the dialog. */
  label: string;
  /** For a sheet opened from page state rather than a route (the book detail
   *  sheet): called after the slide-down instead of `router.back()`. */
  onClose?: () => void;
}) {
  const router = useRouter();
  const [closing, setClosing] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragStart = useRef<number | null>(null);
  const closingRef = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    window.setTimeout(() => {
      if (onClose) {
        onClose();
        return;
      }
      router.back();
      // The page underneath may have changed (a book was just added).
      window.setTimeout(() => router.refresh(), 0);
    }, EXIT_MS);
  }, [router, onClose]);

  // The sheet must open fully below the app's top bar, never with its top
  // edge tucked behind it. Measure the visible sticky header(s) once on open
  // (the page is scroll-locked, so it can't move) and cap the sheet there.
  const [topGap, setTopGap] = useState<number | null>(null);
  useEffect(() => {
    let bottom = 0;
    document.querySelectorAll<HTMLElement>("header.app-chrome").forEach((h) => {
      const r = h.getBoundingClientRect();
      if (r.height > 0) bottom = Math.max(bottom, r.bottom);
    });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot layout measurement
    if (bottom > 0) setTopGap(Math.round(bottom + 8));
  }, []);

  // Escape closes; lock the page behind the sheet from scrolling.
  useEffect(() => {
    // With one sheet open over another, Escape closes only the top one.
    const onKey = (e: KeyboardEvent) => {
      const all = document.querySelectorAll(".sheet-panel");
      if (e.key === "Escape" && all[all.length - 1] === panelRef.current) close();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [close]);

  // Drag-to-dismiss, on the handle only (so it never fights the form's scroll).
  const onPointerDown = (e: React.PointerEvent) => {
    dragStart.current = e.clientY;
    setDragging(true);
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (dragStart.current == null) return;
    setDragY(Math.max(0, e.clientY - dragStart.current));
  };
  const onPointerUp = () => {
    if (dragStart.current == null) return;
    dragStart.current = null;
    setDragging(false);
    if (dragY > 110) close();
    else setDragY(0);
  };

  // Portalled to <body>: a page-state sheet is rendered from inside a list row,
  // and an ancestor with a transform (row entrance animation) or overflow
  // would otherwise trap a position:fixed overlay.
  const sheet = (
    <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label={label}>
      <button
        type="button"
        aria-label="Close"
        onClick={close}
        className={`sheet-backdrop absolute inset-0 w-full h-full cursor-default ${closing ? "is-closing" : ""}`}
        style={{ background: "var(--backdrop)" }}
      />
      <div
        ref={panelRef}
        className={`sheet-panel absolute inset-x-0 bottom-0 mx-auto w-full max-w-3xl rounded-t-2xl flex flex-col ${
          closing ? "is-closing" : ""
        }`}
        style={{
          background: "var(--color-ground)",
          boxShadow: "var(--shadow-sheet)",
          // Start below the top bar (measured above); before measuring / with no
          // header, leave a strip that clears the status bar on notched phones.
          maxHeight:
            topGap != null
              ? `calc(100dvh - ${topGap}px)`
              : "calc(100dvh - max(2.5rem, env(safe-area-inset-top) + 1rem))",
          transform: dragY ? `translateY(${dragY}px)` : undefined,
          transition: !dragging && !closing ? "transform 180ms ease" : undefined,
        }}
      >
        {/* Header: grab handle (drag down to dismiss) + close button */}
        <div
          className="app-chrome relative shrink-0 h-12 touch-none cursor-grab"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <div className="absolute left-1/2 top-2 -translate-x-1/2 h-1.5 w-10 rounded-full" style={{ background: "var(--color-rule)" }} />
          <button
            type="button"
            onClick={close}
            onPointerDown={(e) => e.stopPropagation()}
            aria-label="Close"
            // Fully inside the 3rem header (it used to hang out of a 1.1rem one).
            className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center"
            style={{ background: "var(--color-surface-2)", color: "var(--color-muted)" }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div
          className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 sm:px-6 pt-2"
          style={{ paddingBottom: "calc(1.5rem + env(safe-area-inset-bottom))" }}
        >
          {children}
        </div>
      </div>
    </div>
  );
  // (Only ever rendered client-side — the intercepted Add-a-Book route opens on
  // soft navigation, the detail sheet on a tap — but stay SSR-safe.)
  return typeof document === "undefined" ? sheet : createPortal(sheet, document.body);
}
