"use client";

import { useMemo, useState } from "react";
import { setReadingDates } from "@/lib/api";
import { finishBounds, readingPace, readingTimeLabel } from "@/lib/reading-pace";
import { useReadOnly } from "@/lib/readonly-context";
import type { Book, BookKind } from "@/lib/types";
import BookCover from "@/components/BookCover";
import EmptyState from "@/components/EmptyState";
import { YearBars } from "@/components/Switches";
import { dateField, dateFieldStyle } from "@/components/ReadingDatesEditor";

type Row = { kind: BookKind; book: Book };
type Dates = { s: string; f: string; days: number | null };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const keyOf = (r: Row) => `${r.kind}:${r.book.title}`;

export default function ReadingDatesClient({ fiction, nonfiction }: { fiction: Book[]; nonfiction: Book[] }) {
  const ro = useReadOnly();
  const rows = useMemo<Row[]>(
    () => [...fiction.map((book) => ({ kind: "fiction" as const, book })),
      ...nonfiction.map((book) => ({ kind: "nonfiction" as const, book }))],
    [fiction, nonfiction],
  );
  const years = useMemo(() => {
    const m = new Map<number, number>();
    for (const r of rows) if (r.book.year_read != null) m.set(r.book.year_read, (m.get(r.book.year_read) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([y, n]) => ({ id: String(y), label: String(y), count: n }));
  }, [rows]);
  const [year, setYear] = useState(years.length ? years[years.length - 1].id : "");
  // What is saved on the server, as edited on this page.
  const [saved, setSaved] = useState<Record<string, Dates>>(() =>
    Object.fromEntries(rows.map((r) => [keyOf(r), {
      s: r.book.started_on ?? "", f: r.book.finished_on ?? "", days: r.book.reading_days ?? null,
    }])));
  const [draft, setDraft] = useState<Record<string, { s: string; f: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  if (ro) return <EmptyState title="Reading dates are edited in your own library" />;
  if (!rows.length) {
    return <EmptyState title="No books yet" body="Rate a book you've read, then come back to date it." action={{ label: "Add a book", href: "/add-book" }} />;
  }

  const inYear = rows
    .filter((r) => String(r.book.year_read) === year)
    .sort((a, b) => (a.book.read_month ?? 13) - (b.book.read_month ?? 13) || a.book.title.localeCompare(b.book.title));
  const dated = inYear.filter((r) => saved[keyOf(r)]?.days != null).length;
  const pace = readingPace(
    inYear.map((r) => ({ ...r.book, finished_on: saved[keyOf(r)].f || null, reading_days: saved[keyOf(r)].days })),
    Number(year),
  );

  const save = async (r: Row) => {
    const k = keyOf(r);
    const d = draft[k] ?? saved[k];
    setBusy(k);
    setErrors((e) => ({ ...e, [k]: "" }));
    try {
      const res = await setReadingDates(r.kind, r.book.title, d.s || null, d.f || null);
      setSaved((p) => ({ ...p, [k]: { s: d.s, f: d.f, days: res.reading_days } }));
      setDraft((p) => { const n = { ...p }; delete n[k]; return n; });
    } catch (e) {
      setErrors((x) => ({ ...x, [k]: e instanceof Error ? e.message : "Could not save." }));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <h1 className="font-display text-3xl font-bold leading-tight mb-1" style={{ color: "var(--color-ink)" }}>
        Reading Dates
      </h1>
      <p className="text-sm mb-6" style={{ color: "var(--color-muted)" }}>
        When you started and finished each book. New reads are dated automatically; fill in the rest here and they
        count toward your reading pace in Stats and Year in Review.
      </p>
      {years.length > 1 && <YearBars years={years} value={year} onChange={setYear} />}
      <p className="text-sm mb-4" style={{ color: "var(--color-muted)" }}>
        {dated} of {inYear.length} dated in {year}
        {pace ? ` · ${pace.avgDays.toFixed(1)} days per book` : ""}
      </p>
      {inYear.map((r) => {
        const k = keyOf(r);
        const s = saved[k];
        const d = draft[k] ?? s;
        const dirty = d.s !== s.s || d.f !== s.f;
        const bounds = finishBounds(r.book.year_read, r.book.read_month);
        const set = (patch: Partial<{ s: string; f: string }>) =>
          setDraft((p) => ({ ...p, [k]: { s: d.s, f: d.f, ...patch } }));
        return (
          <div key={k} className="rounded-xl mb-2 px-4 py-3" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}>
            <div className="flex flex-wrap items-center gap-3">
              <BookCover title={r.book.title} author={r.book.author} className="w-9" />
              <div className="min-w-0 flex-1 basis-40">
                <p className="font-display font-semibold leading-tight truncate" style={{ color: "var(--color-ink)" }}>{r.book.title}</p>
                <p className="text-xs mt-0.5" style={{ color: "var(--color-faint)" }}>
                  {[r.book.author, r.book.read_month ? `Read ${MONTHS[r.book.read_month - 1]}` : null,
                    !dirty ? readingTimeLabel(s.days) : null].filter(Boolean).join(" · ")}
                </p>
              </div>
              <label className="text-[11px]" style={{ color: "var(--color-muted)" }}>
                Started
                <input type="date" value={d.s} max={d.f || bounds.max} onChange={(e) => set({ s: e.target.value })}
                  className={`${dateField} block mt-0.5`} style={dateFieldStyle} aria-label={`Started ${r.book.title}`} />
              </label>
              <label className="text-[11px]" style={{ color: "var(--color-muted)" }}>
                Finished
                <input type="date" value={d.f} min={d.s && bounds.min && d.s > bounds.min ? d.s : bounds.min}
                  max={bounds.max} onChange={(e) => set({ f: e.target.value })}
                  className={`${dateField} block mt-0.5`} style={dateFieldStyle} aria-label={`Finished ${r.book.title}`} />
              </label>
              {dirty && (
                <button type="button" onClick={() => save(r)} disabled={busy === k}
                  className="text-xs px-3 py-1.5 rounded-lg font-semibold disabled:opacity-40 self-end"
                  style={{ background: "var(--color-sage)", color: "var(--color-on-accent)" }}>
                  {busy === k ? "Saving…" : "Save"}
                </button>
              )}
            </div>
            {errors[k] && <p className="text-xs mt-2" style={{ color: "var(--color-danger)" }} role="alert">{errors[k]}</p>}
          </div>
        );
      })}
    </div>
  );
}
