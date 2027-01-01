"use client";

import ReadingCalendar from "@/components/ReadingCalendar";
import type { Finish } from "@/lib/reading-calendar";
import { OptionalCard } from "@/components/PageCards";
import { pagesLabel } from "@/lib/format";
import EmptyState from "@/components/EmptyState";
import { Fragment, useMemo, useState } from "react";
import { LibraryBookSheet, type SheetBook } from "@/components/BookDetailSheet";
import type { TimelineResponse, TimelineRow, TimelineMonthRow, TimelineMonthBook, BookKind } from "@/lib/types";
import { parseTypeScope, type TypeScope } from "@/lib/scope";
import { mergeTimelines } from "@/lib/timeline-merge";
import { useSearchParams } from "next/navigation";
import HistoryControls from "@/components/HistoryControls";
import { historyTimeline, historyYear, historyYearChoices, timelineHistoryView, type HistoryBook } from "@/lib/reading-history";
import { useReadOnly } from "@/lib/readonly-context";
import BookCover, { CoverScore } from "@/components/BookCover";
import { CoverTintWash } from "@/lib/cover-tint";

/** Open a book's detail sheet (TimelineSingle owns the sheet). */
type OpenBook = (b: { title: string; author: string; wa?: number | null; kind?: BookKind }) => void;

/* ── Year chapter cards ───────────────────────────────────────────────────
   Newest year first: the year as the headline, how many books and their
   average WA (both straight off the timeline row), the year's best book, and
   every cover read that year, best first. The card takes its best book's
   cover colour. */
const STRIP_MAX = 14;

function YearCards({ rows, booksByYear, onOpen, latestYear }: { rows: TimelineRow[]; booksByYear: Record<number, HistoryBook[]>; onOpen: OpenBook; latestYear: number | null }) {
  const years = [...rows].sort((a, b) => b.year - a.year);
  return (
    <div className="flex flex-col gap-3 mb-10">
      {years.map((r) => {
        const books = booksByYear[r.year] ?? [];
        const best = books[0];
        const extra = books.length - STRIP_MAX;
        return (
          <section key={r.year} className={`year-card${r.year === latestYear ? " is-current" : ""}`}>
            {best && <CoverTintWash title={best.title} author={best.author} under />}
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="year-card-year">{r.year}</p>
                <p className="text-sm mt-1 tabular-nums" style={{ color: "var(--color-muted)" }}>
                  <strong style={{ color: "var(--color-ink)" }}>{r.books}</strong> book{r.books === 1 ? "" : "s"}
                  {r.avg_wa != null && (
                    <>
                      {" · avg WA "}
                      <strong style={{ color: "var(--color-ink)" }}>{r.avg_wa.toFixed(2)}</strong>
                    </>
                  )}
                </p>
              </div>
              {best && (
                <div className="flex items-center gap-3 min-w-0 max-w-[55%]">
                  <div className="min-w-0 text-right">
                    <p className="hero-label" style={{ color: "var(--color-sage)" }}>Best of {r.year}</p>
                    <p className="font-display font-semibold text-sm leading-tight line-clamp-2" style={{ color: "var(--color-ink)" }}>
                      {best.title}
                    </p>
                  </div>
                  <button type="button" className="book-tap" aria-label={`${best.title}, details`} onClick={() => onOpen(best)}>
                    <CoverScore title={best.title} author={best.author} score={best.wa.toFixed(2)} className="w-12 sm:w-14" />
                  </button>
                </div>
              )}
            </div>
            {books.length > 1 && (
              <div className="year-strip" aria-label={`Books read in ${r.year}, best first`}>
                {books.slice(0, STRIP_MAX).map((b) => (
                  <button
                    type="button"
                    key={`${b.kind}:${b.title}`}
                    className="year-strip-item book-tap"
                    title={`${b.title} · ${b.wa.toFixed(2)}`}
                    aria-label={`${b.title}, details`}
                    onClick={() => onOpen(b)}
                  >
                    <BookCover title={b.title} author={b.author} className="w-full" />
                  </button>
                ))}
                {extra > 0 && <span className="year-strip-more">+{extra}</span>}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Jul 2026" — full label for tables. */
function monthLabel(m: TimelineMonthRow): string {
  return `${MONTHS[m.month - 1] ?? m.month} ${m.year}`;
}

/** "Jul '26" — compact label for chart axes. */
function monthAxis(m: TimelineMonthRow): string {
  return `${MONTHS[m.month - 1] ?? m.month} '${String(m.year).slice(2)}`;
}


/* ── Mini line chart (SVG) ────────────────────────────────────────────────── */

const CAT_COLORS: Record<string, string> = {
  Story:        "var(--color-sage)",
  Character:    "var(--color-spine-b)",
  Aesthetics:   "var(--color-spine-c)",
  Theme:        "var(--color-spine-d)",
  Worldbuilding:"var(--color-spine-a)",
  Quality:      "var(--color-sage)",  // nonfiction
};

type LinePoint = { label: string; [key: string]: number | string | null };

function LineChart({
  points,
  categories,
  title,
}: {
  points: LinePoint[];
  categories: string[];
  title: string;
}) {
  if (points.length < 2) return null;

  const w = Math.max(500, points.length * 80);
  const h = 140;
  const padL = 36;
  const padR = 16;
  const padT = 12;
  const padB = 24;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const allVals = categories.flatMap((cat) =>
    points.map((p) => (p[cat.toLowerCase()] as number | null) ?? null)
  ).filter((v): v is number => v !== null);
  const minV = Math.min(...allVals, 0);
  const maxV = Math.max(...allVals, 10);

  function xOf(i: number) {
    return padL + (i / (points.length - 1)) * plotW;
  }
  function yOf(v: number) {
    return padT + ((maxV - v) / (maxV - minV)) * plotH;
  }

  return (
    <div className="mb-8 rounded-xl p-4" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}>
      <h3
        className="font-display font-semibold text-base mb-3"
        style={{ color: "var(--color-ink)" }}
      >
        {title}
      </h3>
      {/* Legend */}
      <div className="flex flex-wrap gap-3 mb-3">
        {categories.map((cat) => (
          <div key={cat} className="flex items-center gap-1.5">
            <span
              className="inline-block w-3 h-3 rounded-full"
              style={{ background: CAT_COLORS[cat] ?? "var(--color-muted)" }}
            />
            <span className="text-xs" style={{ color: "var(--color-muted)" }}>{cat}</span>
          </div>
        ))}
      </div>
      <div style={{ overflowX: "auto" }}>
        <svg className="chart" width={w} height={h} style={{ display: "block" }}>
          {/* Y grid lines */}
          {[...Array(5)].map((_, i) => {
            const v = minV + ((maxV - minV) * i) / 4;
            const y = yOf(v);
            return (
              <g key={i}>
                <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="var(--color-rule)" strokeWidth={1} />
                <text x={padL - 4} y={y + 4} textAnchor="end" fontSize={9} fill="var(--color-faint)">
                  {v.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* Category lines */}
          {categories.map((cat) => {
            const key = cat.toLowerCase();
            const pts = points
              .map((p, i) => {
                const v = p[key] as number | null;
                return v != null ? `${xOf(i)},${yOf(v)}` : null;
              })
              .filter(Boolean);
            if (pts.length < 2) return null;
            return (
              <g key={cat}>
                <polyline
                  points={pts.join(" ")}
                  fill="none"
                  stroke={CAT_COLORS[cat] ?? "var(--color-muted)"}
                  strokeWidth={2.5}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {points.map((p, i) => {
                  const v = p[key] as number | null;
                  return v == null ? null : (
                    <circle
                      key={i}
                      cx={xOf(i)}
                      cy={yOf(v)}
                      r={3.5}
                      fill={CAT_COLORS[cat] ?? "var(--color-muted)"}
                      stroke="var(--color-surface)"
                      strokeWidth={1.5}
                    >
                      <title>{`${cat} · ${p.label}: ${v.toFixed(2)}`}</title>
                    </circle>
                  );
                })}
              </g>
            );
          })}

          {/* X labels */}
          {points.map((p, i) => (
            <text
              key={`${p.label}-${i}`}
              x={xOf(i)}
              y={h - 4}
              textAnchor="middle"
              fontSize={10}
              fill="var(--color-faint)"
            >
              {p.label}
            </text>
          ))}
        </svg>
      </div>
    </div>
  );
}

/* ── Table view ───────────────────────────────────────────────────────────── */

function TimelineTable({ rows, categories, booksByYear = {} }: {
  rows: TimelineRow[]; categories: string[]; booksByYear?: Record<number, HistoryBook[]>;
}) {
  // Books + avg WA live on the year cards above; the table carries the rest.
  const headers = ["Year", ...categories, "Avg Words", "Avg Pages"];
  // Average over the year's books that have a page count (display only).
  const avgPages = (year: number) => {
    const ps = (booksByYear[year] ?? []).map((b) => b.pages ?? 0).filter((p) => p > 0);
    return ps.length ? Math.round(ps.reduce((n, p) => n + p, 0) / ps.length).toLocaleString() : "—";
  };
  return (
    <div className="mb-8 rounded-xl overflow-hidden" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}>
      <div role="region" aria-label="Annual averages" tabIndex={0} style={{ overflowX: "auto" }}>
        <table className="w-full text-sm">
          <thead>
            <tr style={{ background: "var(--color-surface-2)" }}>
              {headers.map((h) => (
                <th
                  key={h}
                  className="px-3 py-2.5 text-left font-semibold text-xs uppercase tracking-wider whitespace-nowrap"
                  style={{ color: "var(--color-muted)" }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const catVals = categories.map((cat) => {
                const v = r[cat.toLowerCase() as keyof TimelineRow] as number | null;
                return v?.toFixed(2) ?? "—";
              });
              const avgWords = r.avg_words != null
                ? r.avg_words >= 1_000_000
                  ? `${(r.avg_words / 1_000_000).toFixed(1)}M`
                  : r.avg_words >= 1_000
                  ? `${Math.round(r.avg_words / 1_000)}K`
                  : `${r.avg_words}`
                : "—";
              return (
                <tr key={r.year} style={{ borderTop: i === 0 ? "none" : "1px solid var(--color-rule)" }}>
                  <td className="px-3 py-2.5 font-display font-bold text-base" style={{ color: "var(--color-ink)" }}>{r.year}</td>
                  {catVals.map((v, j) => (
                    <td key={j} className="px-3 py-2.5" style={{ color: "var(--color-muted)" }}>{v}</td>
                  ))}
                  <td className="px-3 py-2.5" style={{ color: "var(--color-muted)" }}>{avgWords}</td>
                  <td className="px-3 py-2.5" style={{ color: "var(--color-muted)" }}>{avgPages(r.year)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ── By-month table ───────────────────────────────────────────────────────── */

function fmtWords(w: number | null): string {
  if (w == null) return "—";
  if (w >= 1_000_000) return `${(w / 1_000_000).toFixed(1)}M`;
  if (w >= 1_000) return `${Math.round(w / 1_000)}K`;
  return `${w}`;
}

function num(v: number | string | null | undefined): string {
  return typeof v === "number" ? v.toFixed(2) : "—";
}

function MonthlyTable({
  months,
  categories,
  monthBooks = {},
  onOpen,
}: {
  months: TimelineMonthRow[];
  categories: string[];
  monthBooks?: Record<string, (TimelineMonthBook & { kind?: BookKind })[]>;
  onOpen: OpenBook;
}) {
  const headers = [
    "Month", "Books", "Total Words", "Pages", "Avg Words", "Avg WA", "Total Avg",
    ...categories, "Standout",
  ];
  // Newest month first (data arrives oldest→newest).
  const rows = [...months].reverse();
  // Which months are open — tap a month's row to see every book read in it.
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  return (
    <div className="mb-8 rounded-xl overflow-hidden" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}>
      <div role="region" aria-label="Monthly averages" tabIndex={0} style={{ overflowX: "auto" }}>
        <table className="w-full text-sm">
          <thead>
            <tr style={{ background: "var(--color-surface-2)" }}>
              {headers.map((h) => (
                <th
                  key={h}
                  className="px-3 py-2.5 text-left font-semibold text-xs uppercase tracking-wider whitespace-nowrap"
                  style={{ color: "var(--color-muted)" }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const key = `${r.year}-${r.month}`;
              const books = monthBooks[key] ?? [];
              const isOpen = open.has(key);
              const canOpen = books.length > 0;
              return (
              <Fragment key={key}>
              <tr
                className={canOpen ? "app-row cursor-pointer" : undefined}
                onClick={canOpen ? () => toggle(key) : undefined}
                style={{ borderTop: i === 0 ? "none" : "1px solid var(--color-rule)" }}
              >
                <td className="px-3 py-2.5 font-semibold whitespace-nowrap" style={{ color: "var(--color-ink)" }}>
                  <span className="inline-flex items-center gap-1.5">
                    {canOpen && (
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true"
                        style={{ color: "var(--color-faint)", transform: isOpen ? "rotate(90deg)" : "none", transition: "transform 150ms" }}>
                        <path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    )}
                    {canOpen ? <button type="button" aria-expanded={isOpen} onClick={event => { event.stopPropagation(); toggle(key); }}>{monthLabel(r)}</button> : monthLabel(r)}
                  </span>
                </td>
                <td className="px-3 py-2.5" style={{ color: "var(--color-ink)" }}>{r.books}</td>
                <td className="px-3 py-2.5" style={{ color: "var(--color-muted)" }}>{fmtWords(r.total_words)}</td>
                <td className="px-3 py-2.5" style={{ color: "var(--color-muted)" }}>
                  {books.some((b) => b.pages) ? books.reduce((n, b) => n + (b.pages ?? 0), 0).toLocaleString() : "—"}
                </td>
                <td className="px-3 py-2.5" style={{ color: "var(--color-muted)" }}>{fmtWords(r.avg_words)}</td>
                <td className="px-3 py-2.5" style={{ color: "var(--color-sage)", fontWeight: 600 }}>{num(r.avg_wa)}</td>
                <td className="px-3 py-2.5" style={{ color: "var(--color-muted)" }}>{num(r.avg_total_average)}</td>
                {categories.map((cat) => (
                  <td key={cat} className="px-3 py-2.5" style={{ color: "var(--color-muted)" }}>{num(r[cat.toLowerCase()])}</td>
                ))}
                <td className="px-3 py-2.5 whitespace-nowrap" style={{ color: "var(--color-ink)" }}>
                  {typeof r.top_book === "string" ? (
                    <span className="inline-flex items-center gap-2">
                      <BookCover title={r.top_book} author="" className="w-6" />
                      <span>
                        {r.top_book}
                        {typeof r.top_wa === "number" && <span style={{ color: "var(--color-sage)" }}> {r.top_wa.toFixed(2)}</span>}
                      </span>
                    </span>
                  ) : "—"}
                </td>
              </tr>
              {isOpen && (
                <tr style={{ background: "var(--color-surface-2)" }}>
                  <td colSpan={headers.length} className="px-3 py-4">
                    {/* Sticky to the table's left edge so the shelf stays in view
                        when the wide table is scrolled sideways. */}
                    <div className="month-shelf sticky left-3" aria-label={`Books read in ${monthLabel(r)}`}>
                      {books.map((b, i) => (
                        <button
                          type="button"
                          key={`${b.title}:${i}`}
                          className="month-shelf-item book-tap text-left"
                          aria-label={`${b.title}, details`}
                          onClick={() => onOpen(b)}
                        >
                          {b.wa != null ? (
                            <CoverScore title={b.title} author={b.author} score={b.wa.toFixed(2)} className="w-full" />
                          ) : (
                            <BookCover title={b.title} author={b.author} className="w-full" />
                          )}
                          <span className="month-shelf-title">{b.title}</span>
                          {b.reread && (
                            <span className="block text-[11px] font-semibold" style={{ color: "var(--color-sage)" }}>Reread</span>
                          )}
                          {b.pages ? (
                            <span className="block text-[11px] tabular-nums" style={{ color: "var(--color-faint)" }}>
                              {pagesLabel(b.pages)}
                            </span>
                          ) : null}
                          {b.reading_days != null && (
                            <span className="block text-[11px]" style={{ color: "var(--color-faint)" }}>
                              {b.reading_days} {b.reading_days === 1 ? "day" : "days"}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              )}
              </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ── Main export ──────────────────────────────────────────────────────────── */

function TimelineSingle({
  reads,
  data,
  kind = "fiction",
  booksByYear = {},
  calendarYear,
  latestYear,
  calendarOnly = false,
}: {
  data: TimelineResponse;
  /** "all" = both tracks combined (mergeTimelines): no category breakdowns. */
  kind?: TypeScope;
  reads?: Finish[];
  booksByYear?: Record<number, HistoryBook[]>;
  calendarYear: number | null;
  latestYear: number | null;
  calendarOnly?: boolean;
}) {
  const readOnly = useReadOnly();
  const [sheet, setSheet] = useState<SheetBook | null>(null);
  const all = kind === "all";
  const openBook: OpenBook = (b) => setSheet({
    kind: b.kind ?? (kind === "nonfiction" ? "nonfiction" : "fiction"),
    title: b.title, author: b.author, wa: b.wa ?? undefined,
  });
  if (calendarOnly) {
    return (
      <div>
        {calendarYear != null ? (
          <ReadingCalendar key={calendarYear} year={calendarYear} reads={reads ?? []} open={openBook} />
        ) : (
          <EmptyState title="No reading dates yet" body="Record a reading date to see your finishes by month."
            action={readOnly ? undefined : { label: "Add a book", href: "/add-book" }} />
        )}
        {sheet && <LibraryBookSheet book={sheet} onClose={() => setSheet(null)} />}
      </div>
    );
  }
  if (data.rows.length === 0) {
    return <EmptyState
      title="No reading dates for this selection"
      body={readOnly ? "Choose another year or shelf to see more of your history." : "Choose another year or shelf, or add a book with a reading date."}
      action={readOnly ? undefined : { label: "Add a book", href: "/add-book" }}
    />;
  }

  const months = data.months ?? [];
  const hasMonths = months.length > 0;

  return (
    <div>
      <OptionalCard id="calendar">
        {calendarYear != null && !!reads?.some((r) => r.year === calendarYear) && (
          <ReadingCalendar key={calendarYear} year={calendarYear} reads={reads} open={openBook} />
        )}
      </OptionalCard>
      <OptionalCard id="years">
        <YearCards rows={data.rows} booksByYear={booksByYear} onOpen={openBook} latestYear={latestYear} />
      </OptionalCard>
      {sheet && <LibraryBookSheet book={sheet} onClose={() => setSheet(null)} />}

      {/* By year — per track only: fiction and nonfiction score different
          categories, so All books has no category table or chart. */}
      {all ? (
        <p className="text-sm -mt-6 mb-10" style={{ color: "var(--color-muted)" }}>
          Category trends by year and month are on the Fiction and Nonfiction shelves.
        </p>
      ) : (
        <>
          <h2 className="section-title mb-4" style={{ color: "var(--color-ink)" }}>
            By year
          </h2>
          {/* The table carries the exact figures (category averages, words);
              the line chart is the one picture of how the categories trend. */}
          <TimelineTable rows={data.rows} categories={data.categories} booksByYear={booksByYear} />
          <OptionalCard id="annual">
            <LineChart
              points={data.rows.map((r) => ({ ...r, label: String(r.year) }))}
              categories={data.categories}
              title="Category averages per year"
            />
          </OptionalCard>
        </>
      )}

      {/* By month */}
      <h2 className={`section-title mb-1 ${all ? "" : "mt-12"}`} style={{ color: "var(--color-ink)" }}>
        By month
      </h2>
      {hasMonths ? (
        <>
          <MonthlyTable months={months} categories={data.categories} monthBooks={data.month_books} onOpen={openBook} />
          {!all && (
            <OptionalCard id="monthly">
              <LineChart
                points={months.map((m) => ({ ...m, label: monthAxis(m) }))}
                categories={data.categories}
                title="Category averages per month"
              />
            </OptionalCard>
          )}
        </>
      ) : (
        <p className="text-sm mt-1" style={{ color: "var(--color-muted)" }}>
          No month-level read dates recorded yet — the by-month breakdown appears once
          books have a read month.
        </p>
      )}
    </div>
  );
}

/* ── Timeline view (wrapper) ──────────────────────────────────────────────
   All books / Fiction / Nonfiction. All books (the default) combines both
   tracks — counts add, averages are book-weighted means of each track's own
   (lib/timeline-merge.ts) — and leaves out the category breakdowns, which use
   each track's own schema and live on the two single-track shelves. */

export default function TimelineView({
  reads = [],
  fiction,
  nonfiction,
  initialType = "all",
  booksByYear,
}: {
  fiction: TimelineResponse;
  nonfiction: TimelineResponse;
  initialType?: TypeScope;
  reads?: Finish[];
  booksByYear?: { fiction: Record<number, HistoryBook[]>; nonfiction: Record<number, HistoryBook[]>; all?: Record<number, HistoryBook[]> };
}) {
  const params = useSearchParams();
  const type = parseTypeScope(params.get("type") ?? undefined, initialType);
  const view = timelineHistoryView(params.get("view"));
  const merged = useMemo(() => {
    const m = mergeTimelines(fiction, nonfiction);
    return { ...m, categories: [] as string[] };
  }, [fiction, nonfiction]);
  const fCount = fiction.rows.reduce((n, r) => n + r.books, 0);
  const nCount = nonfiction.rows.reduce((n, r) => n + r.books, 0);
  const years = merged.rows.map((r) => r.year);
  const scopedReads = reads.filter((r) => type === "all" || type === r.kind);
  const latestCalendarYear = scopedReads.length ? Math.max(...scopedReads.map((r) => r.year)) : undefined;
  const year = historyYear(params.get("year"), years, view, view === "calendar" ? latestCalendarYear : undefined);
  const data = type === "all" ? merged : type === "nonfiction" ? nonfiction : fiction;
  return (
    <div>
      <HistoryControls
        view={view} year={year} years={historyYearChoices(merged.rows)}
        type={type} counts={{ all: fCount + nCount, fiction: fCount, nonfiction: nCount }}
      />
      <TimelineSingle
        reads={scopedReads}
        key={type + ":" + view}
        data={historyTimeline(data, year)}
        kind={type}
        booksByYear={booksByYear?.[type]}
        calendarYear={year ?? latestCalendarYear ?? null}
        latestYear={data.rows.length ? Math.max(...data.rows.map((row) => row.year)) : null}
        calendarOnly={view === "calendar"}
      />
    </div>
  );
}
