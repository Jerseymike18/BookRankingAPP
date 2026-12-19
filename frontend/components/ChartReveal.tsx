"use client";

import { reducedMotion } from "@/lib/appearance";
import { useEffect, useRef } from "react";

/**
 * CHART REVEAL — wrap a page (or a chart) and each chart inside it plays its
 * entrance the first time it scrolls into view: lines draw on, dots pop in
 * one after another, bars and cells grow up, the radar opens out. Every
 * `<svg>` and every `.chart-anim` element below is watched separately.
 *
 * Presentation only — it adds classes and a stagger index, never touches a
 * value. Server-rendered charts are fully drawn; the hide-then-reveal starts
 * only after hydration, and not at all for readers who ask for reduced motion.
 */
const SELECTOR = "svg[role='img'], svg.chart, .chart-anim";
const STEP_MS = 10;
const MAX_STEPS = 24;

export default function ChartReveal({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root || reducedMotion()) return;
    const charts = [...root.querySelectorAll<HTMLElement | SVGElement>(SELECTOR)];
    if (!charts.length) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const el = e.target as HTMLElement;
          io.unobserve(el);
          // Stagger the marks left to right in document order.
          el.querySelectorAll<HTMLElement | SVGElement>("circle, rect, .year-col").forEach((m, i) =>
            m.style.setProperty("--d", String(Math.min(i, MAX_STEPS) * STEP_MS)),
          );
          el.classList.remove("chart-pending");
          el.classList.add("chart-in");
        }
      },
      { threshold: 0.05 },
    );
    for (const c of charts) {
      c.classList.add("chart-pending");
      io.observe(c);
    }
    return () => io.disconnect();
  }, []);
  return <div ref={ref} className={className}>{children}</div>;
}
