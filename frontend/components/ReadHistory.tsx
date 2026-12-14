"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchBookReads } from "@/lib/api";
import { compareBooks, EVEN } from "@/lib/compare";
import { componentLabel } from "@/lib/format";
import { asOfLabel } from "@/lib/rank-breakdowns";
import type { Book, BookKind, BookRead } from "@/lib/types";

const when = (r: { year_read: number | null; read_month: number | null }) =>
  r.year_read == null ? "Undated" : asOfLabel(r.year_read * 100 + (r.read_month ?? 13));

/**
 * EARLIER READS — on the book sheet of a reread book: each earlier read with its
 * WA (its own scores under today's genre weights, from the server) and how the
 * latest read differs. Presentation only (lib/compare diffs the two).
 */
export default function ReadHistory({ kind, book }: { kind: BookKind; book: Book }) {
  const [reads, setReads] = useState<BookRead[] | null>(null);
  const count = book.earlier_reads?.length ?? 0;
  useEffect(() => {
    if (!count) return;
    let live = true;
    fetchBookReads(kind, book.title).then((r) => live && setReads(r)).catch(() => live && setReads([]));
    return () => { live = false; };
  }, [kind, book.title, count]);
  const order = useMemo(() => Object.keys(book.components ?? {}), [book.components]);
  if (!count || !reads || reads.length === 0) return null;

  return (
    <section className="detail-body px-4 py-4" style={{ background: "var(--color-surface)" }}>
      <h3 className="text-xs font-semibold mb-2" style={{ color: "var(--color-muted)" }}>
        Read {reads.length + 1} times
      </h3>
      <ul className="flex flex-col gap-2">
        <li className="flex items-baseline justify-between gap-3 text-sm">
          <span style={{ color: "var(--color-ink)" }}>
            {when({ year_read: book.year_read, read_month: book.read_month ?? null })} · latest
          </span>
          <span className="font-semibold tabular-nums" style={{ color: "var(--color-ink)" }}>{book.wa.toFixed(2)}</span>
        </li>
        {[...reads].reverse().map((r, i) => {
          const then: Book = { ...book, wa: r.wa ?? 0, components: r.components, category_avgs: r.category_avgs as Record<string, number> };
          const c = compareBooks(book, then, order, () => true, 2);
          const d = r.wa != null ? book.wa - r.wa : null;
          return (
            <li key={`${r.recorded_at}:${i}`} className="text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span style={{ color: "var(--color-ink)" }}>{when(r)}</span>
                <span className="tabular-nums" style={{ color: "var(--color-muted)" }}>
                  {r.wa != null ? r.wa.toFixed(2) : "—"}
                  {d != null && Math.abs(d) >= EVEN && (
                    <span className="ml-2 text-xs">({d > 0 ? "+" : "−"}{Math.abs(d).toFixed(2)} since)</span>
                  )}
                </span>
              </div>
              {c.biggest.length > 0 && (
                <p className="text-xs mt-0.5" style={{ color: "var(--color-muted)" }}>
                  Biggest changes since:{" "}
                  {c.biggest.map((g) => `${componentLabel(g.comp, kind)} ${g.diff! > 0 ? "+" : "−"}${Math.abs(g.diff!).toFixed(1)}`).join(", ")}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-[11px] mt-2" style={{ color: "var(--color-faint)" }}>
        Earlier reads are scored with today&rsquo;s genre weights.
      </p>
    </section>
  );
}
