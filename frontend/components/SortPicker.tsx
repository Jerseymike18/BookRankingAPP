"use client";

/**
 * SORT PICKER — one tap opens a sheet listing every way the list can sort:
 * the overall scores first, then each category with its components beneath it
 * (Story → Plot, Entertainment, Action, Ending …), plus High → Low / Low → High.
 * Replaces the long single <select>, where component sorts were buried or
 * missing. Shared by Rankings, To-Read and Series. Presentation only: the
 * caller owns the sort; this only picks a key and a direction.
 */

import { useEffect, useState } from "react";
import Glyph from "@/components/Glyph";

export type SortOption = { key: string; label: string };
/** A category: its own sort key (the category score) plus its components. */
export type SortCategory = { key: string; label: string; components: SortOption[] };
export type SortValue = { key: string; dir: "asc" | "desc" };

export default function SortPicker({
  overall,
  categories = [],
  value,
  onChange,
  categoryNote,
  className = "mb-3",
}: {
  overall: SortOption[];
  categories?: SortCategory[];
  value: SortValue;
  onChange: (next: SortValue) => void;
  /** A line under the category heading, e.g. what a series' score means. */
  categoryNote?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);

  const all = [
    ...overall,
    ...categories.flatMap((c) => [{ key: c.key, label: c.label }, ...c.components]),
  ];
  const current = all.find((o) => o.key === value.key)?.label ?? "Sort";

  const close = () => {
    setClosing(true);
    window.setTimeout(() => { setOpen(false); setClosing(false); }, 200);
  };
  const pick = (key: string) => {
    // A new key starts high-to-low (best first); the same key keeps its direction.
    onChange({ key, dir: key === value.key ? value.dir : "desc" });
    close();
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [open]);

  return (
    <div className={`flex items-center gap-2 text-sm ${className}`}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="sort-trigger"
      >
        <span style={{ color: "var(--color-muted)" }}>Sort</span>
        <span className="font-semibold" style={{ color: "var(--color-ink)" }}>{current}</span>
        <Glyph name="chevron-down" size={14} strokeWidth={2.5} />
      </button>
      <button
        type="button"
        onClick={() => onChange({ key: value.key, dir: value.dir === "desc" ? "asc" : "desc" })}
        aria-label={value.dir === "desc" ? "Highest first — tap for lowest first" : "Lowest first — tap for highest first"}
        className="inline-flex items-center justify-center w-9 self-stretch rounded-lg"
        style={{ background: "var(--color-surface-2)", color: "var(--color-sage)" }}
      >
        <Glyph name={value.dir === "desc" ? "arrow-down" : "arrow-up"} size={16} strokeWidth={2.25} />
      </button>

      {open && (
        // z-[70], like the Add a Book sheet: above the phone tab bar (56), the
        // "+" button (50) and the Predict job pill (60), which overlapped it at 50.
        <div className="fixed inset-0 z-[70] flex items-end justify-center" role="dialog" aria-modal="true" aria-label="Sort by">
          <div
            className={`sheet-backdrop absolute inset-0${closing ? " is-closing" : ""}`}
            style={{ background: "rgba(26, 23, 20, 0.4)" }}
            onClick={close}
          />
          <div
            className={`sheet-panel relative w-full max-w-xl max-h-[80vh] overflow-y-auto rounded-t-2xl px-5 pt-4 pb-8${closing ? " is-closing" : ""}`}
            style={{ background: "var(--color-surface)", boxShadow: "0 -4px 24px rgba(26, 23, 20, 0.15)" }}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="section-title">Sort by</h2>
              <button type="button" onClick={close} aria-label="Close" className="w-8 h-8 inline-flex items-center justify-center rounded-lg"
                style={{ background: "var(--color-surface-2)", color: "var(--color-muted)" }}>
                <Glyph name="close" size={14} />
              </button>
            </div>

            {/* Direction */}
            <div className="sort-dir mb-5" role="radiogroup" aria-label="Direction">
              {(["desc", "asc"] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  role="radio"
                  aria-checked={value.dir === d}
                  onClick={() => onChange({ key: value.key, dir: d })}
                  className={value.dir === d ? "is-on" : ""}
                >
                  {d === "desc" ? "Highest first" : "Lowest first"}
                </button>
              ))}
            </div>

            {/* Overall */}
            <p className="sort-group-label">Overall</p>
            <div className="flex flex-wrap gap-2 mb-5">
              {overall.map((o) => (
                <button key={o.key} type="button" onClick={() => pick(o.key)}
                  className={`sort-chip${o.key === value.key ? " is-on" : ""}`}>
                  {o.label}
                </button>
              ))}
            </div>

            {/* Categories, each with its components */}
            {categories.length > 0 && (
              <>
                <p className="sort-group-label">Categories &amp; components</p>
                {categoryNote && (
                  <p className="text-xs -mt-1 mb-3" style={{ color: "var(--color-faint)" }}>{categoryNote}</p>
                )}
                <div className="flex flex-col gap-3">
                  {categories.map((c) => (
                    <div key={c.key} className="sort-category">
                      <button type="button" onClick={() => pick(c.key)}
                        className={`sort-chip is-category${c.key === value.key ? " is-on" : ""}`}>
                        {c.label}
                      </button>
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {c.components.map((o) => (
                          <button key={o.key} type="button" onClick={() => pick(o.key)}
                            className={`sort-chip is-small${o.key === value.key ? " is-on" : ""}`}>
                            {o.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
