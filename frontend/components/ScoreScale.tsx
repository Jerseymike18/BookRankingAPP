"use client";

import { useRef } from "react";
import Glyph from "@/components/Glyph";

/**
 * One component's score as a 0–10 scale: tap or drag along the track (snaps to
 * 0.5), − / + nudge by 0.1, the number can still be typed, and the arrow keys
 * work on the track (±0.1, Shift ±1). Value in / value out as the same string
 * the form keeps ("" = not scored yet), so the form's validation is unchanged.
 * Presentation only.
 */
export default function ScoreScale({
  label,
  value,
  onChange,
  optional = false,
  readOnly = false,
}: {
  label: string;
  value: string;
  onChange: (raw: string) => void;
  optional?: boolean;
  /** Display only: the scale and number show, nothing moves. */
  readOnly?: boolean;
}) {
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const v = parseFloat(value);
  const has = value.trim() !== "" && Number.isFinite(v);
  const n = has ? Math.min(10, Math.max(0, v)) : null;

  const set = (x: number) => onChange(fmt(Math.min(10, Math.max(0, Math.round(x * 10) / 10))));
  const fromPointer = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r || r.width === 0) return;
    const raw = ((clientX - r.left) / r.width) * 10;
    set(Math.round(raw * 2) / 2);   // snap to 0.5 while tapping/dragging
  };

  return (
    <div className={`score-scale${readOnly ? " is-readonly" : ""}`}>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="text-xs font-medium truncate" style={{ color: "var(--color-muted)" }}>
          {label}
          {optional && <span style={{ color: "var(--color-faint)" }}> · optional</span>}
        </span>
        <input
          type="text"
          inputMode="decimal"
          value={value}
          placeholder="—"
          readOnly={readOnly}
          tabIndex={readOnly ? -1 : undefined}
          aria-label={`${label} score`}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === "" || /^\d{0,2}(\.\d?)?$/.test(raw)) onChange(raw);
          }}
          onBlur={() => { if (has) set(v); }}
          className="score-scale-input"
        />
      </div>
      <div className="flex items-center gap-1.5">
        {!readOnly && <button
          type="button"
          className="score-scale-step"
          aria-label={`Lower ${label}`}
          onClick={() => set((n ?? 0) - 0.1)}
          disabled={n === 0}
        >
          <Glyph name="minus" size={12} />
        </button>}
        <div
          ref={track}
          role="slider"
          tabIndex={readOnly ? -1 : 0}
          aria-readonly={readOnly || undefined}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={10}
          aria-valuenow={n ?? undefined}
          aria-valuetext={n == null ? "not scored" : fmt(n)}
          className={`score-scale-track${n == null ? " is-empty" : ""}`}
          onPointerDown={(e) => {
            if (readOnly) return;
            dragging.current = true;
            (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
            fromPointer(e.clientX);
          }}
          onPointerMove={(e) => { if (dragging.current) fromPointer(e.clientX); }}
          onPointerUp={() => { dragging.current = false; }}
          onPointerCancel={() => { dragging.current = false; }}
          onKeyDown={(e) => {
            if (readOnly) return;
            const step = e.shiftKey ? 1 : 0.1;
            if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); set((n ?? 0) + step); }
            else if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); set((n ?? 0) - step); }
            else if (e.key === "Home") { e.preventDefault(); set(0); }
            else if (e.key === "End") { e.preventDefault(); set(10); }
          }}
        >
          <span className="score-scale-ticks" aria-hidden="true" />
          <span className="score-scale-fill" style={{ width: `${(n ?? 0) * 10}%` }} aria-hidden="true" />
          {n != null && <span className="score-scale-thumb" style={{ left: `${n * 10}%` }} aria-hidden="true" />}
        </div>
        {!readOnly && <button
          type="button"
          className="score-scale-step"
          aria-label={`Raise ${label}`}
          onClick={() => set((n ?? 0) + 0.1)}
          disabled={n === 10}
        >
          <Glyph name="plus" size={12} />
        </button>}
      </div>
    </div>
  );
}

/** 8 → "8", 8.5 → "8.5" (one decimal at most, like the typed scores). */
function fmt(x: number): string {
  return String(Math.round(x * 10) / 10);
}
