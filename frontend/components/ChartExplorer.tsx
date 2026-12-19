"use client";

import { useEffect, useRef, useState } from "react";

/** Resize the coordinate system, keeping label sizes independent of screen width. */
export function usePlotWidth(max = 720) {
  const svg = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(max);
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.max(256, Math.min(max, Math.round(entry.contentRect.width))));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [max]);
  return { svg, width };
}

/** One focusable picker instead of tab stops for every point in a dense plot.
 * The readout stays outside the plot so long titles never obscure its marks. */
export default function ChartExplorer({ children, labels, name, compact = false }: {
  children: React.ReactNode;
  labels: string[];
  name: string;
  compact?: boolean;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState<number | null>(null);
  const current = index != null && index < labels.length ? index : null;

  function inspect(next: number | null, pan = false) {
    setIndex(next);
    const root = viewport.current;
    if (!root) return;
    root.querySelector("[data-inspected]")?.removeAttribute("data-inspected");
    if (next == null) return;
    const mark = root.querySelector(`[data-point="${next}"]`);
    mark?.setAttribute("data-inspected", "");
    if (mark && pan) {
      const box = mark.getBoundingClientRect();
      const frame = root.getBoundingClientRect();
      if (box.left < frame.left || box.right > frame.right)
        root.scrollLeft += box.left + box.width / 2 - frame.left - frame.width / 2;
    }
  }

  return (
    <div className="chart-explorer" data-compact={compact || undefined}
      onKeyDown={e => { if (e.key === "Escape") inspect(null); }}>
      <div className="chart-viewport" ref={viewport}
        onPointerOver={e => {
          const point = (e.target as Element).getAttribute("data-point");
          if (point != null) inspect(Number(point));
        }}
        onClick={e => {
          const point = (e.target as Element).getAttribute("data-point");
          inspect(point == null ? null : Number(point));
        }}>
        {children}
      </div>
      {labels.length > 0 && <>
        <div className="chart-controls">
          <button type="button" aria-label="Previous point" onClick={() => inspect(((current ?? 0) + labels.length - 1) % labels.length, true)}>←</button>
          <select aria-label={name} value={current ?? ""}
            onChange={e => inspect(e.target.value === "" ? null : Number(e.target.value), true)}>
            <option value="">Explore {labels.length} {labels.length === 1 ? "point" : "points"}</option>
            {labels.map((label, i) => <option key={i} value={i}>{label}</option>)}
          </select>
          <button type="button" aria-label="Next point" onClick={() => inspect(((current ?? -1) + 1) % labels.length, true)}>→</button>
        </div>
        <p className="chart-readout" role="status">{current == null
          ? "Tap a mark or choose a point for exact values." : labels[current]}</p>
      </>}
    </div>
  );
}
