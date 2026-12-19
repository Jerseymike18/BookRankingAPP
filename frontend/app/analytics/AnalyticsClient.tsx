"use client";

import { useMemo, useRef, useState } from "react";
import type { Book } from "@/lib/types";
import { componentLabel } from "@/lib/format";
import { SortableTable } from "@/components/SortableTable";
import type { ColDef } from "@/components/SortableTable";
import {
  componentTrend,
  headerStats,
  libraryMeanWA,
  tasteFingerprint,
  discriminationProfile,
  categoryRadar,
  genreAffinity,
  authorLeaderboard,
  lengthSweetSpot,
  coMovement,
  type CorrRow,
  type SdRow,
  type RadarPoint,
  type GenreAffinity,
  type AuthorStat,
  type LengthSweetSpot,
  type CoMovement,
} from "@/lib/analytics";

/* ── Small formatters (match existing pages) ───────────────────────────────── */

const f2 = (v: number) => v.toFixed(2);

function fmtWords(w: number | null | undefined) {
  if (!w) return "—";
  if (w >= 1_000_000) return `${(w / 1_000_000).toFixed(1)}M`;
  if (w >= 1_000) return `${Math.round(w / 1_000)}K`;
  return `${w}`;
}

/* ── Shared primitives ─────────────────────────────────────────────────── */


function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="section-title mt-10 mb-1" style={{ color: "var(--color-ink)" }}>
      {children}
    </h3>
  );
}

function Caption({ children }: { children: React.ReactNode }) {
  return (
    <details className="taste-method">
      <summary>How to read this</summary>
      <p>{children}</p>
    </details>
  );
}

function Panel({ children, label }: { children: React.ReactNode; label?: string }) {
  return (
    <div
      className="rounded-xl p-4"
      style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
      role={label ? "img" : undefined}
      aria-label={label}
    >
      {children}
    </div>
  );
}

function NotEnough({ n }: { n: number }) {
  return (
    <div
      className="rounded-xl p-4 text-sm"
      style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)", color: "var(--color-muted)" }}
    >
      Not enough data for correlations — this slice has {n} book{n !== 1 ? "s" : ""} (need at least 4).
    </div>
  );
}

/* ── Tooltip (plain absolutely-positioned div, no library) ─────────────────── */

interface Tip { x: number; y: number; lines: string[]; flip: boolean }

function useChartTip() {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  function show(e: React.MouseEvent, lines: string[]) {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setTip({ x, y, lines, flip: x > rect.width * 0.6 });
  }
  const hide = () => setTip(null);
  return { ref, tip, show, hide };
}

function TipBox({ tip }: { tip: Tip | null }) {
  if (!tip) return null;
  return (
    <div
      style={{
        position: "absolute",
        top: tip.y + 14,
        left: tip.x + (tip.flip ? -14 : 14),
        transform: tip.flip ? "translateX(-100%)" : "none",
        pointerEvents: "none",
        background: "var(--color-ink)",
        color: "var(--color-surface)",
        padding: "5px 8px",
        borderRadius: 6,
        fontSize: 11,
        lineHeight: 1.35,
        whiteSpace: "nowrap",
        zIndex: 30,
        boxShadow: "0 2px 8px rgba(0,0,0,0.2)",
      }}
    >
      {tip.lines.map((l, i) => (
        <div key={i} style={{ fontVariantNumeric: "tabular-nums" }}>{l}</div>
      ))}
    </div>
  );
}

/* ── 1 & 2. Horizontal bar ranking (fingerprint / discrimination) ──────────── */

function HBarRanking({
  rows,
  color,
  format,
}: {
  rows: { label: string; value: number | null }[];
  color: string;
  format: (v: number) => string;
}) {
  const W = 720, rowH = 30, padT = 6, labelW = 178, valW = 52;
  const trackX = labelW, trackW = W - labelW - valW;
  const H = padT * 2 + rows.length * rowH;

  const vals = rows.map((r) => r.value).filter((v): v is number => v != null);
  const lo = Math.min(0, ...vals);
  const hi = Math.max(0.0001, ...vals);
  const xOf = (v: number) => trackX + ((v - lo) / (hi - lo)) * trackW;
  const x0 = xOf(0);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img">
      {rows.map((r, i) => {
        const cy = padT + i * rowH + rowH / 2;
        const barY = padT + i * rowH + 6;
        const barH = rowH - 12;
        const has = r.value != null;
        const xv = has ? xOf(r.value as number) : x0;
        const x1 = Math.min(x0, xv);
        const x2 = Math.max(x0, xv);
        const neg = has && (r.value as number) < 0;
        return (
          <g key={r.label}>
            <text x={labelW - 10} y={cy} textAnchor="end" dominantBaseline="middle" fontSize={11.5} fill="var(--color-ink)">
              {r.label}
            </text>
            {has && (
              <rect
                x={x1}
                y={barY}
                width={Math.max(1.5, x2 - x1)}
                height={barH}
                rx={3}
                fill={neg ? "var(--color-spine-c)" : color}
                opacity={0.9}
              />
            )}
            <text
              x={W - 8}
              y={cy}
              textAnchor="end"
              dominantBaseline="middle"
              fontSize={11.5}
              fontWeight={600}
              fill="var(--color-muted)"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {has ? format(r.value as number) : "—"}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/* ── 3. Category radar (pentagon) ──────────────────────────────────────────── */

function RadarChart({ points }: { points: RadarPoint[] }) {
  const size = 360, cx = 180, cy = 176, R = 116, MAX = 10;
  const n = points.length;
  const ang = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
  const pt = (i: number, radius: number): [number, number] => [
    cx + radius * Math.cos(ang(i)),
    cy + radius * Math.sin(ang(i)),
  ];
  const ringPoly = (frac: number) =>
    points.map((_, i) => pt(i, R * frac).join(",")).join(" ");
  const dataPoly = points
    .map((p, i) => pt(i, p.mean != null ? R * (Math.max(0, Math.min(MAX, p.mean)) / MAX) : 0).join(","))
    .join(" ");
  const rings = [2, 4, 6, 8, 10];

  return (
    <svg viewBox={`0 0 ${size} ${size - 20}`} style={{ width: "100%", maxWidth: 460, height: "auto", display: "block", margin: "0 auto" }} role="img" aria-label="Category radar">
      {/* grid rings */}
      {rings.map((r) => (
        <polygon key={r} points={ringPoly(r / MAX)} fill="none" stroke="var(--color-rule)" strokeWidth={1} />
      ))}
      {/* spokes */}
      {points.map((_, i) => {
        const [x, y] = pt(i, R);
        return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="var(--color-rule)" strokeWidth={1} />;
      })}
      {/* data polygon */}
      <polygon points={dataPoly} fill="var(--color-sage)" fillOpacity={0.22} stroke="var(--color-sage)" strokeWidth={2} strokeLinejoin="round" />
      {points.map((p, i) => {
        const [x, y] = pt(i, p.mean != null ? R * (Math.max(0, Math.min(MAX, p.mean)) / MAX) : 0);
        return <circle key={i} cx={x} cy={y} r={3} fill="var(--color-sage)" />;
      })}
      {/* axis labels */}
      {points.map((p, i) => {
        const [lx, ly] = pt(i, R + 20);
        const c = Math.cos(ang(i));
        const anchor = c > 0.25 ? "start" : c < -0.25 ? "end" : "middle";
        return (
          <g key={i}>
            <text x={lx} y={ly} textAnchor={anchor} dominantBaseline="middle" fontSize={11.5} fontWeight={600} fill="var(--color-ink)">
              {p.category}
            </text>
            <text x={lx} y={ly + 13} textAnchor={anchor} dominantBaseline="middle" fontSize={11} fill="var(--color-sage)" style={{ fontVariantNumeric: "tabular-nums" }}>
              {p.mean != null ? f2(p.mean) : "—"}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/* ── 4. Genre affinity scatter ─────────────────────────────────────────────── */

function GenreScatter({ genres, meanWA }: { genres: GenreAffinity[]; meanWA: number | null }) {
  const { ref, tip, show, hide } = useChartTip();
  if (!genres.length) return <p>Rate a book to see genre affinity.</p>;
  const W = 720, H = 380, padL = 46, padR = 20, padT = 18, padB = 40;
  const plotW = W - padL - padR, plotH = H - padT - padB;

  const maxCount = Math.max(1, ...genres.map((g) => g.count));
  const was = genres.map((g) => g.avgWA);
  const yMin = Math.max(0, Math.floor((Math.min(...was) - 0.4) * 2) / 2);
  const yMax = Math.min(10, Math.ceil((Math.max(...was) + 0.4) * 2) / 2);
  const xOf = (c: number) => padL + (c / (maxCount * 1.08)) * plotW;
  const yOf = (w: number) => padT + ((yMax - w) / (yMax - yMin || 1)) * plotH;

  const cMin = Math.min(...genres.map((g) => g.count));
  const rOf = (c: number) => {
    if (maxCount === cMin) return 14;
    const t = (Math.sqrt(c) - Math.sqrt(cMin)) / (Math.sqrt(maxCount) - Math.sqrt(cMin));
    return 7 + t * 19;
  };

  const xTicks = Array.from({ length: 5 }, (_, i) => Math.round((maxCount * 1.08 * i) / 4));
  const yTicks = Array.from({ length: 5 }, (_, i) => yMin + ((yMax - yMin) * i) / 4);

  return (
    <div ref={ref} style={{ position: "relative" }} onMouseLeave={hide}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Genre affinity scatter">
        {/* y grid + labels */}
        {yTicks.map((v, i) => (
          <g key={i}>
            <line x1={padL} y1={yOf(v)} x2={W - padR} y2={yOf(v)} stroke="var(--color-rule)" strokeWidth={1} />
            <text x={padL - 6} y={yOf(v) + 3.5} textAnchor="end" fontSize={10} fill="var(--color-faint)" style={{ fontVariantNumeric: "tabular-nums" }}>
              {v.toFixed(1)}
            </text>
          </g>
        ))}
        {/* x ticks */}
        {xTicks.map((v, i) => (
          <text key={i} x={xOf(v)} y={H - padB + 16} textAnchor="middle" fontSize={10} fill="var(--color-faint)">
            {v}
          </text>
        ))}
        <text x={padL + plotW / 2} y={H - 4} textAnchor="middle" fontSize={11} fill="var(--color-muted)">
          books in genre →
        </text>
        {/* library mean WA rule */}
        {meanWA != null && meanWA >= yMin && meanWA <= yMax && (
          <g>
            <line x1={padL} y1={yOf(meanWA)} x2={W - padR} y2={yOf(meanWA)} stroke="var(--color-sage)" strokeWidth={1} strokeDasharray="4 4" opacity={0.6} />
            <text x={W - padR} y={yOf(meanWA) - 4} textAnchor="end" fontSize={10} fill="var(--color-sage)" style={{ fontVariantNumeric: "tabular-nums" }}>
              avg WA {f2(meanWA)}
            </text>
          </g>
        )}
        {/* bubbles */}
        {genres.map((g) => {
          const x = xOf(g.count), y = yOf(g.avgWA), r = rOf(g.count);
          const labelLeft = x > W * 0.62;
          return (
            <g key={g.genre}>
              <circle
                cx={x}
                cy={y}
                r={r}
                fill="var(--color-sage)"
                fillOpacity={0.32}
                stroke="var(--color-sage)"
                strokeWidth={1.5}
                onMouseMove={(e) => show(e, [g.genre, `${g.count} books`, `avg WA ${f2(g.avgWA)}`])}
              />
              <text
                x={labelLeft ? x - r - 5 : x + r + 5}
                y={y + 3.5}
                textAnchor={labelLeft ? "end" : "start"}
                fontSize={10.5}
                fill="var(--color-muted)"
              >
                {g.genre}
              </text>
            </g>
          );
        })}
      </svg>
      <TipBox tip={tip} />
    </div>
  );
}

/* ── 6. Length sweet-spot scatter ──────────────────────────────────────────── */

function LengthScatter({ data }: { data: LengthSweetSpot }) {
  const { ref, tip, show, hide } = useChartTip();
  const { points, bins } = data;
  const W = 720, H = 380, padL = 46, padR = 18, padT = 18, padB = 40;
  const plotW = W - padL - padR, plotH = H - padT - padB;

  const words = points.map((p) => p.words);
  const wMin = Math.min(...words), wMax = Math.max(...words);
  const lgMin = Math.log(wMin), lgMax = Math.log(wMax);
  // Math.log can differ by a few ulps between Node and the browser.
  // Round only the SVG coordinate so the server and client markup agree.
  const xOf = (w: number) => {
    const fraction = lgMax === lgMin ? 0.5 : (Math.log(w) - lgMin) / (lgMax - lgMin);
    return Number((padL + fraction * plotW).toFixed(4));
  };

  const was = points.map((p) => p.wa);
  const yMin = Math.max(0, Math.floor((Math.min(...was) - 0.3) * 2) / 2);
  const yMax = Math.min(10, Math.ceil((Math.max(...was) + 0.3) * 2) / 2);
  const yOf = (w: number) => padT + ((yMax - w) / (yMax - yMin || 1)) * plotH;

  const xTicks = Array.from({ length: 5 }, (_, i) => Math.exp(lgMin + ((lgMax - lgMin) * i) / 4));
  const yTicks = Array.from({ length: 5 }, (_, i) => yMin + ((yMax - yMin) * i) / 4);

  // Step line through quartile means (contiguous ranges read as steps).
  const stepPts = bins.flatMap((b) => [`${xOf(b.loWords)},${yOf(b.avgWA)}`, `${xOf(b.hiWords)},${yOf(b.avgWA)}`]);

  return (
    <div ref={ref} style={{ position: "relative" }} onMouseLeave={hide}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="WA versus word count scatter">
        {yTicks.map((v, i) => (
          <g key={i}>
            <line x1={padL} y1={yOf(v)} x2={W - padR} y2={yOf(v)} stroke="var(--color-rule)" strokeWidth={1} />
            <text x={padL - 6} y={yOf(v) + 3.5} textAnchor="end" fontSize={10} fill="var(--color-faint)" style={{ fontVariantNumeric: "tabular-nums" }}>
              {v.toFixed(1)}
            </text>
          </g>
        ))}
        {xTicks.map((v, i) => (
          <text key={i} x={xOf(v)} y={H - padB + 16} textAnchor="middle" fontSize={10} fill="var(--color-faint)">
            {fmtWords(Math.round(v))}
          </text>
        ))}
        <text x={padL + plotW / 2} y={H - 4} textAnchor="middle" fontSize={11} fill="var(--color-muted)">
          word count (log) →
        </text>
        {/* points */}
        {points.map((p, i) => (
          <circle
            key={i}
            cx={xOf(p.words)}
            cy={yOf(p.wa)}
            r={3.5}
            fill="var(--color-sage)"
            fillOpacity={0.45}
            onMouseMove={(e) => show(e, [p.title, `${fmtWords(p.words)} words`, `WA ${f2(p.wa)}`])}
          />
        ))}
        {/* quartile trend */}
        {stepPts.length > 0 && (
          <polyline points={stepPts.join(" ")} fill="none" stroke="var(--color-sage)" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        )}
        {bins.map((b, i) => {
          const mx = (xOf(b.loWords) + xOf(b.hiWords)) / 2;
          return (
            <text key={i} x={mx} y={yOf(b.avgWA) - 8} textAnchor="middle" fontSize={10} fontWeight={600} fill="var(--color-sage)" style={{ fontVariantNumeric: "tabular-nums" }}>
              {f2(b.avgWA)}
            </text>
          );
        })}
      </svg>
      <TipBox tip={tip} />
    </div>
  );
}

/* ── 7. Component co-movement heatmap ──────────────────────────────────────── */

// Colours are mixed in CSS (color-mix over the tokens) rather than in JS hex
// math, so the heatmap follows light/dark mode like everything else.
const SURFACE2 = "var(--color-surface-2)", SAGE = "var(--color-sage)", SPINEC = "var(--color-spine-c)";
function mixColor(a: string, b: string, t: number) {
  return `color-mix(in srgb, ${b} ${Math.round(t * 100)}%, ${a})`;
}
function cellColor(r: number | null) {
  if (r == null) return "var(--color-surface-2)";
  const t = Math.min(1, Math.abs(r));
  return r >= 0 ? mixColor(SURFACE2, SAGE, t) : mixColor(SURFACE2, SPINEC, t);
}

function Heatmap({ data }: { data: CoMovement }) {
  const { ref, tip, show, hide } = useChartTip();
  const { labels, matrix } = data;
  const N = labels.length;
  const cell = 22, gutterL = 46, gutterT = 48, pad = 8;
  const W = gutterL + N * cell + pad;
  const H = gutterT + N * cell + pad;

  return (
    <div ref={ref} style={{ position: "relative" }} onMouseLeave={hide}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Component co-movement heatmap">
        {/* top labels (angled) */}
        {labels.map((c, j) => (
          <text
            key={`t${j}`}
            x={gutterL + j * cell + cell / 2}
            y={gutterT - 6}
            fontSize={9}
            fill="var(--color-muted)"
            textAnchor="start"
            transform={`rotate(-45 ${gutterL + j * cell + cell / 2} ${gutterT - 6})`}
          >
            {c.abbr}
          </text>
        ))}
        {/* left labels */}
        {labels.map((c, i) => (
          <text key={`l${i}`} x={gutterL - 6} y={gutterT + i * cell + cell / 2 + 3} fontSize={9} fill="var(--color-muted)" textAnchor="end">
            {c.abbr}
          </text>
        ))}
        {/* cells */}
        {matrix.map((row, i) =>
          row.map((r, j) => (
            <rect
              key={`${i}-${j}`}
              x={gutterL + j * cell}
              y={gutterT + i * cell}
              width={cell - 1}
              height={cell - 1}
              style={{ fill: cellColor(r) }}
              onMouseMove={(e) =>
                show(e, [
                  `${componentLabel(labels[i].name)} × ${componentLabel(labels[j].name)}`,
                  i === j ? "self" : r != null ? `r = ${f2(r)}` : "r = —",
                ])
              }
            />
          ))
        )}
      </svg>
      {/* legend */}
      <div className="flex items-center gap-2 mt-3 text-xs" style={{ color: "var(--color-muted)" }}>
        <span>−1</span>
        <span
          style={{
            display: "inline-block",
            width: 140,
            height: 10,
            borderRadius: 3,
            background: `linear-gradient(to right, ${SPINEC}, ${SURFACE2}, ${SAGE})`,
          }}
        />
        <span>+1</span>
        <span className="ml-1" style={{ color: "var(--color-faint)" }}>terracotta = move apart · sage = move together</span>
      </div>
      <TipBox tip={tip} />
    </div>
  );
}

/* ── 5. Author leaderboard columns ─────────────────────────────────────────── */

const AUTHOR_COLS: ColDef<AuthorStat>[] = [
  { key: "rank", label: "#", type: "numeric", getValue: () => 0, align: "left", autoRank: true, sortable: false },
  { key: "author", label: "Author", type: "string", getValue: (r) => r.author, align: "left" },
  { key: "books", label: "Books", type: "numeric", getValue: (r) => r.books },
  { key: "avgWA", label: "Avg WA", type: "numeric", getValue: (r) => r.avgWA, formatter: (v) => (v != null ? Number(v).toFixed(2) : "—") },
  {
    key: "favorite",
    label: "Favorite",
    type: "numeric",
    getValue: (r) => r.favoriteScore,
    defaultDir: "desc", // best work first
    formatter: (v) => (v != null ? Number(v).toFixed(2) : "—"),
  },
  {
    key: "consistency",
    label: "Consistency (σ)",
    type: "numeric",
    getValue: (r) => r.consistency,
    defaultDir: "asc", // lower spread = more reliable
    formatter: (v) => (v != null ? Number(v).toFixed(2) : "—"),
  },
];

function GenrePicker({ genres, selected, onSelect }: {
  genres: GenreAffinity[];
  selected: string | null;
  onSelect: (genre: string | null) => void;
}) {
  const [query, setQuery] = useState("");
  const more = useRef<HTMLDetailsElement>(null);
  const matches = genres.filter(g => g.genre.toLowerCase().includes(query.trim().toLowerCase()));
  const frequent = genres.slice(0, 3).map(g => g.genre);
  if (selected && !frequent.includes(selected)) frequent.push(selected);
  function choose(name: string | null) {
    if (more.current) more.current.open = false;
    setQuery("");
    onSelect(name);
  }
  return (
    <section className="taste-filter" aria-label="Filter by genre">
      <div className="taste-chips">
        {[null, ...frequent].map(name => (
          <button key={name ?? "all-genres"} type="button" aria-pressed={selected === name}
            onClick={() => choose(name)}>{name ?? "All fiction"}</button>
        ))}
      </div>
      <details ref={more} onKeyDown={event => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.currentTarget.open = false;
          event.currentTarget.querySelector("summary")?.focus();
        }
      }}>
        <summary>Find a genre ({genres.length})</summary>
        <input type="search" aria-label="Search genres" placeholder="Search genres" value={query}
          onChange={e => setQuery(e.target.value)} />
        <div className="taste-options">
          {matches.map(({ genre, count }) => (
            <button key={genre} type="button" aria-pressed={genre === selected} onClick={() => choose(genre)}>
              {genre}<span>{count} {count === 1 ? "book" : "books"}</span>
            </button>
          ))}
          {!matches.length && <p role="status">No matching genres. Try a shorter name.</p>}
        </div>
      </details>
    </section>
  );
}

/* ── Page ──────────────────────────────────────────────────────────────────── */

export default function AnalyticsClient({ books }: { books: Book[] }) {
  const [genre, setGenre] = useState<string | null>(null);
  const profile = useRef<HTMLElement>(null);
  const allGenres = useMemo(() => genreAffinity(books), [books]);

  const filtered = useMemo(
    () => (genre ? books.filter((b) => b.genre === genre) : books),
    [books, genre]
  );
  const enoughForCorr = filtered.length >= 4;

  const header = useMemo(() => headerStats(filtered), [filtered]);
  const meanWA = useMemo(() => libraryMeanWA(filtered), [filtered]);
  const fingerprint: CorrRow[] = useMemo(() => tasteFingerprint(filtered), [filtered]);
  const discrimination: SdRow[] = useMemo(() => discriminationProfile(filtered), [filtered]);
  const radar = useMemo(() => categoryRadar(filtered), [filtered]);
  const genres = useMemo(() => genreAffinity(filtered), [filtered]);
  const authors = useMemo(() => authorLeaderboard(filtered), [filtered]);
  const lengths: LengthSweetSpot = useMemo(() => lengthSweetSpot(filtered), [filtered]);
  const strongest = fingerprint.filter(row => row.n >= 4 && row.r != null && row.r > 0).slice(0, 3);
  const leading = strongest[0];
  const trend = leading ? componentTrend(filtered, leading.comp) : [];
  const repeat = authors.filter(a => a.author && a.books >= 2).sort((a, b) => b.avgWA - a.avgWA)[0];
  const heat: CoMovement = useMemo(() => coMovement(filtered), [filtered]);

  return (
    <div>
      <h1 className="font-display text-3xl font-bold mb-4">Taste Lab</h1>
      <section className="taste-profile" tabIndex={-1} ref={profile} aria-labelledby="profile-heading">
        <p className="detail-kicker">{genre ?? "All fiction"}</p>
        <h2 id="profile-heading" className="font-display text-2xl font-bold">Your reading profile</h2>
        <p className="taste-summary">
          {header.books === 0 ? "Rate a fiction book to start your profile." : <>
            {leading ? <><strong>{componentLabel(leading.comp.name)}</strong> tracks most closely with your overall ratings. </>
              : !enoughForCorr ? "At least four rated books are needed to compare preferences. "
              : "No clear positive correlation stands out in these ratings. "}
            {!genre && genres.length > 1 && genres[0].count > genres[1].count &&
              <>You read <strong>{genres[0].genre}</strong> most often ({genres[0].count} books). </>}
            {repeat && <><strong>{repeat.author}</strong> leads repeat authors with an average of {f2(repeat.avgWA)} across {repeat.books} books.</>}
          </>}
        </p>
        <dl className="taste-totals">
          <div><dt>Rated books</dt><dd>{header.books}</dd></div>
          <div><dt>Authors</dt><dd>{header.authors}</dd></div>
          <div><dt>Genres</dt><dd>{header.genres}</dd></div>
          <div><dt>Avg WA</dt><dd>{header.avgWA != null ? f2(header.avgWA) : "—"}</dd></div>
        </dl>
        {leading && <div className="taste-findings">
          <div>
            <h3>Strongest links to your ratings</h3>
            {strongest.map(({ comp, r, n }) => (
              <div key={comp.name} className="taste-link">
                <strong>{componentLabel(comp.name)}</strong>
                <span>{n} books</span><b>r = {f2(r!)}</b>
              </div>
            ))}
          </div>
          <div>
            <h3>{componentLabel(leading.comp.name)} by year</h3>
            {trend.length === 2 ? trend.map(year => (
              <div className="taste-link" key={year.year}>
                <strong>{year.year}</strong><span>{year.count} books</span><b>{f2(year.average)} / 10</b>
              </div>
            )) : <p>Yearly averages appear when two years each have at least four scores.</p>}
          </div>
        </div>}
        {leading && <details className="taste-method">
          <summary>How the profile works</summary>
          <p>WA is your weighted average. Pearson’s r measures how closely a component moves with WA.
            These components contribute to WA, so the links don’t prove cause and effect.
            We show up to three positive correlations with at least four paired scores.
            The two latest qualifying years use each book’s latest read year and positive component scores.</p>
        </details>}
      </section>
      {allGenres.length > 0 && <GenrePicker genres={allGenres} selected={genre} onSelect={name => {
        setGenre(name);
        profile.current?.focus({ preventScroll: true });
        profile.current?.scrollIntoView({ block: "start" });
      }} />}

      {/* 1. Fingerprint */}
      <SectionHeading>What drives a favorite</SectionHeading>
      <Caption>
        Pearson correlation between each component and a book&apos;s overall WA. Longer bars are the
        qualities that most reliably separate your favorites from the rest.
      </Caption>
      {enoughForCorr ? (
        <Panel label="Component correlation with WA">
          <HBarRanking rows={fingerprint.map((r) => ({ label: componentLabel(r.comp.name), value: r.r }))} color="var(--color-sage)" format={f2} />
        </Panel>
      ) : (
        <NotEnough n={filtered.length} />
      )}

      {/* 2. Discrimination */}
      <SectionHeading>Where you rate sharply</SectionHeading>
      <Caption>
        Standard deviation of each component across the library. Tall bars are where your scores
        swing widely. Short bars are where you rate almost everything the same.
      </Caption>
      {enoughForCorr ? (
        <>
          <Panel label="Component standard deviation">
            <HBarRanking rows={discrimination.map((r) => ({ label: componentLabel(r.comp.name), value: r.sd }))} color="var(--color-spine-d)" format={f2} />
          </Panel>
          <p className="text-xs mt-2" style={{ color: "var(--color-faint)" }}>
            The three Worldbuilding components (World Depth / Integration / Originality) sit high partly
            because Worldbuilding is only scored for some genres — so their spread is genre-mix, not
            just opinion.
          </p>
        </>
      ) : (
        <NotEnough n={filtered.length} />
      )}

      {/* 3. Radar */}
      <SectionHeading>Your taste in five dimensions</SectionHeading>
      <Caption>
        Mean weighted score per category. Worldbuilding is averaged over only the books that
        actually scored it, so realist reads don&apos;t drag it down.
      </Caption>
      <Panel>
        <RadarChart points={radar} />
      </Panel>

      {/* 4. Genre affinity */}
      <SectionHeading>Genre affinity</SectionHeading>
      <Caption>
        Each bubble compares how much you read a genre (x and size) with how highly you rate it (y).
        The dashed line shows the average WA for the current selection.
      </Caption>
      <Panel>
        <GenreScatter genres={genres} meanWA={meanWA} />
      </Panel>

      {/* 5. Author leaderboard */}
      <SectionHeading>Favorite authors and consistency</SectionHeading>
      <Caption>
        Favorite score weights an author&apos;s best work far above their weakest, so one dud
        doesn&apos;t sink a great catalog — with a small nudge toward steadier authors as a
        tie-breaker. Consistency (σ) is the spread of their ratings — lower is steadier. Shown
        for each author with at least one book.
      </Caption>
      <SortableTable
        columns={AUTHOR_COLS}
        data={authors}
        defaultSort={{ key: "favorite", dir: "desc" }}
        getRowKey={(r) => r.author}
        emptyMessage="No authors in this slice."
      />

      {/* 6. Length sweet-spot */}
      <SectionHeading>Do you reward length?</SectionHeading>
      <Caption>
        Each dot compares a book’s word count (x, log scale) with WA (y). The sage steps are your
        average WA per word-count quartile. Books with no word count are omitted here.
      </Caption>
      {lengths.points.length > 0 ? (
        <Panel>
          <LengthScatter data={lengths} />
        </Panel>
      ) : (
        <div className="rounded-xl p-4 text-sm" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)", color: "var(--color-muted)" }}>
          No books in this slice have a word count.
        </div>
      )}

      {/* 7. Co-movement */}
      <SectionHeading>What travels together</SectionHeading>
      <Caption>
        Pairwise correlation between components. Sage cells are qualities that rise together.
        Terracotta cells are where one rises as the other falls. Hover any cell for the exact r.
      </Caption>
      {enoughForCorr ? (
        <Panel>
          <Heatmap data={heat} />
        </Panel>
      ) : (
        <NotEnough n={filtered.length} />
      )}
    </div>
  );
}
