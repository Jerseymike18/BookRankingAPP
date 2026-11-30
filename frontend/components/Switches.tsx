"use client";

import { createContext, useContext, useEffect, useId, useRef, useState } from "react";
import BookCover from "@/components/BookCover";
import Glyph, { type GlyphName } from "@/components/Glyph";
import { libraryBooks } from "@/components/BookDetailSheet";
import type { BookKind } from "@/lib/types";

/**
 * SWITCHES — the app's choice controls, one per kind of choice, in place of
 * the old underline tabs (SegmentedTabs):
 *
 *   KindTitle        the page title is the Fiction / Nonfiction dropdown
 *                    (kicker "FICTION" above "Tier List ⌄"), browsing views.
 *   ShelfSwitch      two shelf buttons with the shelf's count and covers, where
 *                    the choice matters before you act (Add a Book, Predict).
 *   YearBars         a year picker drawn as tiny bars sized by books read.
 *   ToggleSwitch     an on/off setting (Methodology's technical detail).
 *   ViewModeButtons  icon + word view modes (Ranked / Tiers, profile sections).
 *
 * Presentation only; Fable tokens, styles in globals.css (".kind-switch" …).
 */

/* ── KindSwitch ──────────────────────────────────────────────────────────── */

export type KindValue = "fiction" | "nonfiction" | "all";
const KIND_LABEL: Record<KindValue, string> = { all: "All books", fiction: "Fiction", nonfiction: "Nonfiction" };

type KindCtx = {
  value: KindValue;
  onChange: (v: KindValue) => void;
  options: KindValue[];
  counts?: Partial<Record<KindValue, number>>;
};
const KindSwitchContext = createContext<KindCtx | null>(null);

/** Wraps a view whose page title (somewhere inside) is a <KindTitle>. */
export function KindSwitchProvider({
  value,
  onChange,
  includeAll = false,
  counts,
  children,
}: {
  value: KindValue;
  onChange: (v: KindValue) => void;
  includeAll?: boolean;
  counts?: Partial<Record<KindValue, number>>;
  children: React.ReactNode;
}) {
  const options: KindValue[] = includeAll ? ["all", "fiction", "nonfiction"] : ["fiction", "nonfiction"];
  return <KindSwitchContext.Provider value={{ value, onChange, options, counts }}>{children}</KindSwitchContext.Provider>;
}

/** A page (or section) title that IS the shelf dropdown: the whole title is
 *  the button, a chevron beside it, and a small kicker above naming the shelf
 *  shown. Tap → a menu of shelves with their counts. Reads the nearest
 *  KindSwitchProvider or takes explicit props; with neither it renders a plain
 *  title, so a view reused elsewhere keeps its heading. */
export function KindTitle({
  as: Tag = "h1",
  className,
  style,
  children,
  ...props
}: Partial<KindCtx> & {
  as?: "h1" | "h2" | "h3";
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}) {
  const ctx = useContext(KindSwitchContext);
  const value = props.value ?? ctx?.value;
  const onChange = props.onChange ?? ctx?.onChange;
  const options = props.options ?? ctx?.options ?? ["fiction", "nonfiction"];
  const counts = props.counts ?? ctx?.counts;
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  if (value == null || !onChange) return <Tag className={className} style={style}>{children}</Tag>;
  return (
    <div ref={root} className="kind-title">
      <span className="kind-title-kicker">{KIND_LABEL[value]}</span>
      <Tag className={className} style={style}>
        <button
          type="button"
          className="kind-title-btn"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => setOpen((o) => !o)}
        >
          <span>{children}</span>
          <span className={`kind-title-chev${open ? " is-open" : ""}`} aria-hidden="true">
            <Glyph name="chevron-down" size={18} strokeWidth={2.5} />
          </span>
          <span className="sr-only">, showing {KIND_LABEL[value]} — change</span>
        </button>
      </Tag>
      {open && (
        <div id={menuId} role="menu" className="kind-switch-menu">
          {options.map((o) => (
            <button
              key={o}
              type="button"
              role="menuitemradio"
              aria-checked={o === value}
              className={`kind-switch-item${o === value ? " is-on" : ""}`}
              onClick={() => { onChange(o); setOpen(false); }}
            >
              <span className="flex-1">{KIND_LABEL[o]}</span>
              {counts?.[o] != null && <span className="kind-switch-count">{counts[o]!.toLocaleString()}</span>}
              <span className="kind-switch-tick">{o === value && <Glyph name="check" size={14} />}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── ShelfSwitch ─────────────────────────────────────────────────────────── */

type Shelf = { count: number; covers: { title: string; author: string }[] };

/** Fiction / Nonfiction as two shelf buttons, each showing how many books that
 *  shelf holds and its three best covers (loaded from the library). */
export function ShelfSwitch({
  value,
  onChange,
  className = "mb-8",
}: {
  value: BookKind;
  onChange: (k: BookKind) => void;
  className?: string;
}) {
  const [shelves, setShelves] = useState<Partial<Record<BookKind, Shelf>>>({});
  useEffect(() => {
    let live = true;
    (["fiction", "nonfiction"] as const).forEach((k) =>
      libraryBooks(k)
        .then((bs) => {
          if (!live) return;
          const best = [...bs].sort((a, b) => (b.wa ?? -1) - (a.wa ?? -1)).slice(0, 3);
          setShelves((s) => ({ ...s, [k]: { count: bs.length, covers: best.map((b) => ({ title: b.title, author: b.author })) } }));
        })
        .catch(() => {}),
    );
    return () => { live = false; };
  }, []);

  return (
    <div role="radiogroup" aria-label="Shelf" className={`shelf-switch ${className}`}>
      {(["fiction", "nonfiction"] as const).map((k) => {
        const s = shelves[k];
        const on = k === value;
        return (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={on}
            className={`shelf-switch-btn${on ? " is-on" : ""}`}
            onClick={() => onChange(k)}
          >
            <span className="shelf-switch-stack" aria-hidden="true">
              {s?.covers.length
                ? s.covers.map((c) => <BookCover key={c.title} title={c.title} author={c.author} className="w-6" />)
                : <span className="shelf-switch-blank" />}
            </span>
            <span className="min-w-0 text-left">
              <span className="block text-sm font-semibold" style={{ color: "var(--color-ink)" }}>{KIND_LABEL[k]}</span>
              <span className="block text-xs tabular-nums" style={{ color: "var(--color-muted)" }}>
                {s ? `${s.count.toLocaleString()} book${s.count === 1 ? "" : "s"}` : " "}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ── YearBars ────────────────────────────────────────────────────────────── */

/** A year picker: one tiny bar per year, its height the books read that year.
 *  An optional leading "All" chip. Scrolls sideways when there are many. */
export function YearBars<T extends string>({
  years,
  value,
  onChange,
  all,
  className = "mb-6",
  ariaLabel = "Year",
}: {
  years: { id: T; label: string; count: number }[];
  value: T;
  onChange: (id: T) => void;
  /** A leading "All" option (its id + label). */
  all?: { id: T; label: string; count?: number };
  className?: string;
  ariaLabel?: string;
}) {
  const max = Math.max(1, ...years.map((y) => y.count));
  const activeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { activeRef.current?.scrollIntoView({ inline: "nearest", block: "nearest" }); }, [value]);
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={`year-bars ${className}`}>
      {all && (
        <button
          type="button"
          role="radio"
          aria-checked={value === all.id}
          ref={value === all.id ? activeRef : undefined}
          className={`year-bars-all${value === all.id ? " is-on" : ""}`}
          onClick={() => onChange(all.id)}
        >
          {all.label}
          {all.count != null && <span className="year-bars-n">{all.count}</span>}
        </button>
      )}
      {years.map((y) => {
        const on = y.id === value;
        return (
          <button
            key={y.id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={`${y.label}, ${y.count} book${y.count === 1 ? "" : "s"}`}
            ref={on ? activeRef : undefined}
            className={`year-bars-item${on ? " is-on" : ""}`}
            onClick={() => onChange(y.id)}
          >
            <span className="year-bars-track" aria-hidden="true">
              <span className="year-bars-bar" style={{ height: `${Math.max(12, (y.count / max) * 100)}%` }} />
            </span>
            <span className="year-bars-label">{y.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ── ToggleSwitch ────────────────────────────────────────────────────────── */

/** An on/off setting, label on the left. */
export function ToggleSwitch({
  label,
  hint,
  checked,
  onChange,
  className = "mb-6",
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  className?: string;
}) {
  return (
    <label className={`toggle-switch-row ${className}`}>
      <span className="min-w-0">
        <span className="block text-sm font-medium" style={{ color: "var(--color-ink)" }}>{label}</span>
        {hint && <span className="block text-xs mt-0.5" style={{ color: "var(--color-muted)" }}>{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={`toggle-switch${checked ? " is-on" : ""}`}
        onClick={() => onChange(!checked)}
      />
    </label>
  );
}

/* ── ViewModeButtons ─────────────────────────────────────────────────────── */

/** Icon + word view modes, like a list / grid toggle. */
export function ViewModeButtons<T extends string>({
  modes,
  value,
  onChange,
  className = "mb-6",
  ariaLabel = "View",
}: {
  modes: readonly { id: T; label: string; icon: GlyphName }[];
  value: T;
  onChange: (id: T) => void;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={`view-modes ${className}`}>
      {modes.map((m) => {
        const on = m.id === value;
        return (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={on}
            className={`view-mode${on ? " is-on" : ""}`}
            onClick={() => onChange(m.id)}
          >
            <Glyph name={m.icon} size={15} strokeWidth={2.2} />
            {m.label}
          </button>
        );
      })}
    </div>
  );
}
