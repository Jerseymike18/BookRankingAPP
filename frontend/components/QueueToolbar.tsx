"use client";

/**
 * TO-READ TOOLBAR — the controls above the To-Read list, shared by fiction and
 * nonfiction:
 *
 *  - `MoodPanel`: one summary line ("Mood · Action-Heavy 3 · Story-Heavy 1")
 *    that opens in place to the six mood dials, so the list stays in view and
 *    re-ranks while you dial.
 *  - `QueueFilterBar`: one search box (title, series, author or keyword tag)
 *    beside a Filters button. The button opens the rest of the filters as a
 *    dropdown on desktop and a bottom sheet on phones, like the nav's menus,
 *    and counts the filters that are on.
 *
 * Presentation only: the caller owns every value and does the filtering.
 */

import React, { useEffect, useState } from "react";
import BottomSheet from "@/components/BottomSheet";
import Glyph from "@/components/Glyph";

/* ── Mood ─────────────────────────────────────────────────────────────── */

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
        <span
          className="text-sm font-semibold leading-tight"
          style={{ color: active ? "var(--color-sage)" : "var(--color-ink)", fontFamily: "var(--font-display)" }}
        >
          {name}
        </span>
        <div className="flex items-center gap-1 flex-shrink-0">
          <button
            onClick={() => onChange(Math.max(0, value - 1))}
            disabled={value === 0}
            className="w-6 h-6 rounded flex items-center justify-center disabled:opacity-30"
            style={{ background: "var(--color-surface-2)", color: "var(--color-ink)", border: "1px solid var(--color-rule)" }}
            aria-label={`Decrease ${name}`}
          >
            <Glyph name="minus" size={12} />
          </button>
          <span className="mood-pips" role="img" aria-label={`${name}: ${value} of 5`}>
            {[1, 2, 3, 4, 5].map((n) => (
              <span key={n} className={`mood-pip${n <= value ? " is-on" : ""}`} />
            ))}
          </span>
          <button
            onClick={() => onChange(Math.min(5, value + 1))}
            disabled={value === 5}
            className="w-6 h-6 rounded flex items-center justify-center disabled:opacity-30"
            style={{ background: "var(--color-surface-2)", color: "var(--color-ink)", border: "1px solid var(--color-rule)" }}
            aria-label={`Increase ${name}`}
          >
            <Glyph name="plus" size={12} />
          </button>
        </div>
      </div>
      <p className="text-xs leading-tight" style={{ color: "var(--color-muted)" }}>
        {describe}
      </p>
    </div>
  );
}

export function MoodPanel({
  moods,
  weights,
  onChange,
  onReset,
}: {
  /** Each mood and the components it leans on, in display order. */
  moods: Record<string, string[]>;
  weights: Record<string, number>;
  onChange: (name: string, v: number) => void;
  onReset: () => void;
}) {
  const [open, setOpen] = useState(false);
  const set = Object.keys(moods).filter((m) => (weights[m] ?? 0) > 0);
  return (
    <section
      className="mb-4 rounded-xl px-4 py-3"
      style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
    >
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex-1 min-w-0 flex items-center gap-2 text-left text-sm"
        >
          <span className="font-semibold flex-shrink-0" style={{ color: "var(--color-ink)", fontFamily: "var(--font-display)" }}>
            Mood
          </span>
          <span className="truncate" style={{ color: set.length ? "var(--color-sage)" : "var(--color-muted)" }}>
            {set.length ? set.map((m) => `${m} ${weights[m]}`).join(" · ") : "Any — dial one up to re-rank"}
          </span>
          <Glyph name={open ? "chevron-up" : "chevron-down"} size={14} strokeWidth={2.5} />
        </button>
        {set.length > 0 && (
          <button
            type="button"
            onClick={onReset}
            className="btn-quiet text-xs px-2 py-1 rounded-lg flex-shrink-0"
            style={{ color: "var(--color-muted)" }}
          >
            Reset
          </button>
        )}
      </div>
      {open && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-3">
          {Object.entries(moods).map(([name, comps]) => (
            <MoodDial
              key={name}
              name={name}
              describe={comps.join(" · ")}
              value={weights[name] ?? 0}
              onChange={(v) => onChange(name, v)}
            />
          ))}
        </div>
      )}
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

export function QueueFilterBar({
  query,
  onQuery,
  activeCount,
  onClear,
  children,
}: {
  query: string;
  onQuery: (v: string) => void;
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
    <div className="flex items-center gap-2 mb-4">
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
          className="w-full pl-9 pr-3 py-2 rounded-lg text-sm focus:outline-none focus:ring-2"
          style={FIELD_STYLE}
        />
      </div>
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
            className="absolute right-0 top-full mt-2 w-72 rounded-xl p-4 z-40"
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
    </div>
  );
}
