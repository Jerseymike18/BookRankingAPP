"use client";

/**
 * TO-READ TOOLBAR — the controls above the To-Read list, shared by fiction and
 * nonfiction:
 *
 * Search, mood dials and the advanced filter menu share the toolbar.
 * The caller keeps the dials outside the sticky row so they can scroll.
 *
 * Presentation only: the caller owns every value and does the filtering.
 */

import React, { useEffect, useRef, useState } from "react";
import { componentLabel } from "@/lib/format";
import BottomSheet from "@/components/BottomSheet";
import Glyph from "@/components/Glyph";

/* ── Mood ─────────────────────────────────────────────────────────────── */

const moodMarks: Record<string, string> = {
  "Action-Heavy": "M14 2 4 14h7l-1 8 10-12h-7z",
  "Emotion-Heavy": "M12 21 3 12C-2 4 8 1 12 7c4-6 14-3 9 5z",
  "Immersion-Heavy": "M2 19 10 5l4 7 3-4 5 11zM7 10l3 2 2-2",
  "Character-Heavy": "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0",
  "Story-Heavy": "M4 4h16v16H4zM12 4v16",
  "Well-Written": "M3 21l2-6L17 3l4 4L9 19zM14 6l4 4",
  Informative: "M12 21a9 9 0 1 1 0-18 9 9 0 1 1 0 18M12 11v5M12 7v.3",
  Rigorous: "M3 19h18M6 15V9m6 6V4m6 11v-4",
  Accessible: "M3 12h18M3 6h18M3 18h10",
  Entertaining: "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M8 14q4 5 8 0M9 9v1m6-1v1",
};

function MoodDial({
  name,
  describe,
  value,
  onChange,
}: {
  name: string;
  describe: string;
  value: number;
  onChange: (v: number) => void;
}) {
  const active = value > 0;
  return (
    <div
      className="rounded-xl p-3 flex flex-col gap-2"
      style={{
        background: active ? "var(--color-sage-light)" : "var(--color-surface)",
        border: `1px solid ${active ? "var(--color-sage)" : "var(--color-rule)"}`,
        transition: "background 150ms, border-color 150ms",
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="mood-select" aria-pressed={active} onClick={() => onChange(active ? 0 : 1)}>
          <svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
            <path d={moodMarks[name] ?? "M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z"} />
          </svg>
          <span>{name}</span>
          {active && <Glyph name="check" size={15} />}
        </button>
        <div className="flex items-center gap-1 flex-shrink-0">
          <button
            onClick={() => onChange(Math.max(0, value - 1))}
            disabled={value === 0}
            className="size-10 rounded-full flex items-center justify-center disabled:opacity-30"
            style={{ background: "var(--color-surface-2)", color: "var(--color-ink)", border: "1px solid var(--color-rule)" }}
            aria-label={`Decrease ${name}`}
          >
            <Glyph name="minus" size={12} />
          </button>
          <output className="w-6 text-center tabular-nums text-sm font-semibold">{value}</output>
          <button
            onClick={() => onChange(Math.min(5, value + 1))}
            disabled={value === 5}
            className="size-10 rounded-full flex items-center justify-center disabled:opacity-30"
            style={{ background: "var(--color-surface-2)", color: "var(--color-ink)", border: "1px solid var(--color-rule)" }}
            aria-label={`Increase ${name}`}
          >
            <Glyph name="plus" size={12} />
          </button>
        </div>
      </div>
      <input aria-label={`${name} weight`} type="range" min={0} max={5} step={1} value={value}
        className="w-full min-w-0 h-8 accent-(--color-sage)" onChange={e => onChange(e.currentTarget.valueAsNumber)} />
      <p className="text-xs leading-tight" style={{ color: "var(--color-muted)" }}>
        {describe}
      </p>
    </div>
  );
}

export function MoodPanel({
  open,
  moods,
  weights,
  onChange,
  onReset,
  moved,
  kind,
}: {
  kind: string;
  moved: number | null;
  open: boolean;
  /** Each mood and the components it leans on, in display order. */
  moods: Record<string, string[]>;
  weights: Record<string, number>;
  onChange: (name: string, v: number) => void;
  onReset: () => void;
}) {
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = grid.current;
    if (!open || !node) return;
    const observer = new IntersectionObserver(([entry]) => {
      node.toggleAttribute("data-in-view", entry.isIntersecting);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [open]);
  const active = Object.keys(moods).filter((name) => weights[name] > 0);
  if (!open && !active.length) return null;
  return (
    <section aria-label="Mood settings" className="mb-2">
      {active.length > 0 && (
        <div className="flex items-center gap-2 text-sm mb-2">
          <div className="flex-1">{active.map((m) => `${m} ${weights[m]}/5`).join(" · ")}
            <p role="status" className="text-xs mt-1 text-(--color-sage)">
              {moved == null ? "Mood scores updated. Choose Mood to sort by them." :
                moved ? `${moved} changed position with these moods.` : "Order unchanged with these moods."}
            </p>
          </div>
          <button type="button" onClick={onReset} className="btn-quiet text-xs px-3 py-2 rounded-lg">Reset</button>
        </div>
      )}
      {open && <div ref={grid} className="mood-grid grid grid-cols-1 min-[380px]:grid-cols-2 md:grid-cols-3 gap-2">
        {Object.entries(moods).map(([name, comps]) => (
          <MoodDial key={name} name={name} describe={comps.map(c => componentLabel(c, kind)).join(" · ")}
            value={weights[name] ?? 0} onChange={(v) => onChange(name, v)} />
        ))}
      </div>}
    </section>
  );
}

/* ── Search + Filters ─────────────────────────────────────────────────── */

const FIELD_STYLE: React.CSSProperties = {
  background: "var(--color-surface-2)",
  border: "1px solid transparent",
  color: "var(--color-ink)",
  fontFamily: "var(--font-body)",
};

/** One filter menu inside the Filters dropdown / sheet. */
export function FilterSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium" style={{ color: "var(--color-muted)" }}>
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-3 py-2 rounded-lg text-sm focus:outline-none focus:ring-2"
        style={FIELD_STYLE}
      >
        {children}
      </select>
    </label>
  );
}

export function QueueSearch({ query, onQuery }: { query: string; onQuery: (v: string) => void }) {
  return (
    <div className="relative flex-1 min-w-0">
      <span className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--color-muted)" }}>
        <Glyph name="search" size={15} strokeWidth={2.2} />
      </span>
      <input
        type="search"
        placeholder="Title, series, author or tag…"
        aria-label="Search your to-read list"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        className="w-full pl-9 pr-3 py-2 rounded-lg text-base focus:outline-none focus:ring-2"
        style={FIELD_STYLE}
      />
    </div>
  );
}

export function QueueFilterBar({
  activeCount,
  onClear,
  children,
}: {
  /** How many filters in the menu are narrowing the list (shown on the button). */
  activeCount: number;
  onClear: () => void;
  /** The `FilterSelect`s the menu holds. */
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState<null | "menu" | "sheet">(null);

  // The desktop dropdown closes on a click outside it or Escape (the sheet
  // handles its own).
  useEffect(() => {
    if (open !== "menu") return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest?.("[data-filter-menu]")) setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = () => {
    if (open) return setOpen(null);
    setOpen(window.matchMedia("(min-width: 768px)").matches ? "menu" : "sheet");
  };

  const body = (
    <div className="flex flex-col gap-3">
      {children}
      {activeCount > 0 && (
        <button
          type="button"
          onClick={onClear}
          className="btn-quiet self-start text-xs px-2 py-1 rounded-lg"
          style={{ color: "var(--color-muted)" }}
        >
          Clear filters
        </button>
      )}
    </div>
  );

  return (
    <>
      <div data-filter-menu className="relative flex-shrink-0">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open != null}
          aria-haspopup="dialog"
          className="sort-trigger"
          style={activeCount ? { color: "var(--color-sage)", background: "var(--color-sage-light)" } : undefined}
        >
          <span className="font-semibold">Filters{activeCount ? ` · ${activeCount}` : ""}</span>
          <Glyph name="chevron-down" size={14} strokeWidth={2.5} />
        </button>
        {open === "menu" && (
          <div
            role="dialog"
            aria-label="Filters"
            className="absolute left-0 top-full mt-2 w-72 rounded-xl p-4 z-40"
            style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card-hover)" }}
          >
            {body}
          </div>
        )}
      </div>
      {open === "sheet" && (
        <BottomSheet label="Filters" onClose={() => setOpen(null)}>
          <h2 className="section-title mb-4" style={{ color: "var(--color-ink)" }}>Filters</h2>
          {body}
        </BottomSheet>
      )}
    </>
  );
}
