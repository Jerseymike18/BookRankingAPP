"use client";

import { useFmtScore } from "@/lib/use-appearance";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import BookCover from "@/components/BookCover";
import BookDetailSheet, { LibraryBookSheet, type SheetBook } from "@/components/BookDetailSheet";
import Glyph from "@/components/Glyph";
import { CoverTintWash } from "@/lib/cover-tint";
import { fetchBooks, fetchNonfictionReadQueue, fetchReadQueue } from "@/lib/api";
import { isChromeless } from "@/components/nav-config";
import { searchItems } from "@/lib/search";
import { seriesLabel } from "@/lib/format";
import type { Book, BookKind } from "@/lib/types";

/**
 * SEARCH — find any book from anywhere: ⌘K / Ctrl-K, "/" or a search button
 * (they dispatch OPEN_SEARCH_EVENT). Searches what you've read and your
 * To-Read list together, covers as you type; picking one opens its detail
 * sheet. The library loads on first open and is kept for the visit.
 * Presentation only — scores shown are the server's.
 */
export const OPEN_SEARCH_EVENT = "ledger:open-search";

export function openSearch() {
  window.dispatchEvent(new Event(OPEN_SEARCH_EVENT));
}

type Hit =
  | { type: "read"; kind: BookKind; title: string; author: string; series: string | null; book: Book }
  | { type: "toread"; kind: BookKind; title: string; author: string; series: string | null;
      genre: string; wa: number | null; series_number: number | null };

let libraryPromise: Promise<Hit[]> | null = null;
function loadLibrary(): Promise<Hit[]> {
  if (!libraryPromise) {
    const read = (kind: BookKind) =>
      fetchBooks(kind).then((r) => r.books.map((book): Hit => ({
        type: "read", kind, title: book.title, author: book.author, series: book.series || null, book,
      }))).catch(() => [] as Hit[]);
    const toRead = (kind: BookKind) =>
      (kind === "fiction"
        ? fetchReadQueue(undefined, false).then((r) => r.recommendations)
        : fetchNonfictionReadQueue().then((r) => r.recommendations)
      ).then((recs) => recs.map((r): Hit => ({
        type: "toread", kind, title: r.title, author: r.author, series: r.series || null,
        genre: r.genre, wa: r.wa ?? null, series_number: r.series_number,
      }))).catch(() => [] as Hit[]);
    libraryPromise = Promise.all([read("fiction"), read("nonfiction"), toRead("fiction"), toRead("nonfiction")])
      .then((parts) => parts.flat());
    libraryPromise.then((all) => { if (!all.length) libraryPromise = null; });
  }
  return libraryPromise;
}

export default function SearchOverlay() {
  const path = usePathname();
  const enabled = !isChromeless(path);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Hit[] | null>(null);
  const [active, setActive] = useState(0);
  const [sheet, setSheet] = useState<SheetBook | null>(null);
  const [toReadSheet, setToReadSheet] = useState<Extract<Hit, { type: "toread" }> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const show = useCallback(() => {
    if (!enabled) return;
    setOpen(true);
    setActive(0);
    loadLibrary().then(setItems);
  }, [enabled]);
  const hide = useCallback(() => { setOpen(false); setQuery(""); }, []);

  // ⌘K / Ctrl-K anywhere; "/" when not typing in a field; the buttons' event.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]");
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (open) hide(); else show();
      } else if (e.key === "/" && !typing && !open) {
        e.preventDefault();
        show();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_SEARCH_EVENT, show);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_SEARCH_EVENT, show);
    };
  }, [open, show, hide]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  const results = useMemo(() => {
    if (!items || !query.trim()) return { read: [] as Hit[], toread: [] as Hit[] };
    return {
      read: searchItems(query, items.filter((h) => h.type === "read"), 6),
      toread: searchItems(query, items.filter((h) => h.type === "toread"), 6),
    };
  }, [items, query]);
  const flat = [...results.read, ...results.toread];

  const pick = (h: Hit) => {
    hide();
    if (h.type === "read") {
      const b = h.book;
      setSheet({
        kind: h.kind, title: b.title, author: b.author, wa: b.wa, rank: b.rank, genre: b.genre,
        series: b.series, series_number: b.series_number, words: b.words, pages: b.pages, year_read: b.year_read,
        components: b.components,
      });
    } else {
      setToReadSheet(h);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") hide();
    else if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(i + 1, Math.max(flat.length - 1, 0))); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter" && flat[active]) { e.preventDefault(); pick(flat[active]); }
  };

  const fmt = useFmtScore();
  const row = (h: Hit, i: number) => (
    <li key={`${h.type}:${h.kind}:${h.title}`}>
      <button
        type="button"
        onClick={() => pick(h)}
        onMouseEnter={() => setActive(i)}
        className={`search-row${i === active ? " is-active" : ""}`}
      >
        <CoverTintWash title={h.title} author={h.author} under />
        <BookCover title={h.title} author={h.author} className="w-8" />
        <span className="min-w-0 flex-1">
          <span className="block font-display font-semibold text-sm leading-snug truncate" style={{ color: "var(--color-ink)" }}>
            {h.title}
          </span>
          <span className="block text-xs truncate" style={{ color: "var(--color-muted)" }}>
            {h.author}
            {h.series ? ` · ${h.series}` : ""}
            {h.kind === "nonfiction" ? " · Nonfiction" : ""}
          </span>
        </span>
        {(h.type === "read" ? h.book.wa : h.wa) != null && (
          <span className="shrink-0 text-sm font-semibold tabular-nums" style={{ color: h.type === "read" ? "var(--color-ink)" : "var(--color-muted)" }}>
            {fmt(h.type === "read" ? h.book.wa : (h.wa as number))}
          </span>
        )}
      </button>
    </li>
  );

  const overlay = open && (
    <div className="fixed inset-0 z-[75] flex justify-center items-start" role="dialog" aria-modal="true" aria-label="Search your books">
      <button type="button" aria-label="Close" onClick={hide} className="sheet-backdrop absolute inset-0 w-full h-full cursor-default" style={{ background: "var(--backdrop)" }} />
      <div className="search-panel" onKeyDown={onKeyDown}>
        <div className="flex items-center gap-2 px-4 h-14" style={{ borderBottom: "1px solid var(--color-rule)" }}>
          <span style={{ color: "var(--color-faint)" }}><Glyph name="search" size={18} strokeWidth={2} /></span>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0); }}
            placeholder="Search your books and To-Read list…"
            className="flex-1 min-w-0 bg-transparent text-base focus:outline-none"
            style={{ color: "var(--color-ink)" }}
            aria-label="Search"
            autoComplete="off"
          />
          <button type="button" onClick={hide} className="text-xs font-semibold px-2 py-1 rounded-md" style={{ background: "var(--color-surface-2)", color: "var(--color-muted)" }}>
            Esc
          </button>
        </div>
        <div className="overflow-y-auto overscroll-contain" style={{ maxHeight: "min(65vh, 32rem)" }}>
          {!query.trim() ? (
            <p className="px-4 py-6 text-sm" style={{ color: "var(--color-faint)" }}>
              Type a title, author or series. <span className="hidden md:inline">↑ ↓ to move, Enter to open.</span>
            </p>
          ) : items == null ? (
            <p className="px-4 py-6 text-sm" style={{ color: "var(--color-faint)" }}>Loading your library…</p>
          ) : flat.length === 0 ? (
            <p className="px-4 py-6 text-sm" style={{ color: "var(--color-muted)" }}>Nothing matches &ldquo;{query.trim()}&rdquo;.</p>
          ) : (
            <>
              {results.read.length > 0 && (
                <>
                  <p className="search-group">Read</p>
                  <ul>{results.read.map((h, i) => row(h, i))}</ul>
                </>
              )}
              {results.toread.length > 0 && (
                <>
                  <p className="search-group">To-Read</p>
                  <ul>{results.toread.map((h, i) => row(h, results.read.length + i))}</ul>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {overlay && createPortal(overlay, document.body)}
      {sheet && <LibraryBookSheet book={sheet} onClose={() => setSheet(null)} />}
      {toReadSheet && (
        <BookDetailSheet
          kind={toReadSheet.kind}
          title={toReadSheet.title}
          author={toReadSheet.author}
          score={toReadSheet.wa != null ? toReadSheet.wa.toFixed(2) : "—"}
          predicted
          scoreLabel="Predicted WA"
          kicker="To read"
          facts={[
            toReadSheet.genre,
            toReadSheet.series ? seriesLabel(toReadSheet.series, toReadSheet.series_number) : null,
          ]}
          onClose={() => setToReadSheet(null)}
        />
      )}
    </>
  );
}

/** The magnifier button that opens search (top bars, the Stats header). */
export function SearchButton({ className = "", label = false, tone }: {
  className?: string;
  label?: boolean;
  /** "forest": in the desktop bar, coloured by its .app-bar-tab class. */
  tone?: "forest";
}) {
  return (
    <button
      type="button"
      onClick={openSearch}
      aria-label="Search your books"
      title="Search (⌘K)"
      className={`${tone === "forest" ? "app-bar-tab " : ""}inline-flex items-center justify-center gap-1.5 h-9 rounded-lg text-sm font-medium ${label ? "px-3" : "w-9"} ${className}`}
      style={tone === "forest" ? undefined : { color: "var(--color-muted)" }}
    >
      <Glyph name="search" size={18} strokeWidth={2} />
      {label && <span className="hidden lg:inline">Search</span>}
    </button>
  );
}
