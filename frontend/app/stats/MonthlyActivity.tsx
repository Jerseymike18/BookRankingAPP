import { useMemo } from "react";
import { yearOverview } from "@/lib/year-overview";
import type { Book } from "@/lib/types";
import { useFmtScore } from "@/lib/use-appearance";
import Glyph from "@/components/Glyph";
import Link from "next/link";
import { fmtWords } from "./StatsClient";

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default function MonthlyActivity({ books, year, period, rankings }: {
  books: Book[];
  year: number;
  period: { year: number; month: number };
  /** The year's books on /rankings. */
  rankings: string;
}) {
  const score = useFmtScore();
  const now = useMemo(() => yearOverview(books, year, period), [books, year, period]);
  const peak = Math.max(1, ...now.months.map(m => m.reads));
  const pace = (n: number | null) => n == null ? "—" : n.toFixed(1);
  const avg = (n: number | null) => n == null ? "—" : score(n);
  return (
    <section className="mb-5 rounded-card bg-(--color-surface) shadow-(--shadow-card) p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-lg font-semibold">
          {year} · {pace(now.pace)} books per month
        </h3>
        <Link href={rankings} className="text-sm font-semibold text-(--color-sage) py-2">
          See {year} rankings →
        </Link>
      </div>
      {now.genres > 0 && (
        <p className="text-sm text-(--color-muted)">
          {now.genres} {now.genres === 1 ? "genre" : "genres"} across shelves
          {now.leader && <> · Most read <strong className="text-(--color-ink)">{now.leader[0]}</strong> ({now.leader[1]})</>}
        </p>
      )}
      {now.worded < now.reads && <p className="text-xs text-(--color-muted) mt-1">Word counts available for {now.worded} of {now.reads} reads.</p>}
      <details className="group mt-3 border-t border-(--color-rule) pt-2">
        <summary className="cursor-pointer flex flex-wrap items-center justify-between gap-2 text-sm font-medium py-1">
          <span>Monthly activity</span>
          {now.undated < now.reads && (
            <span aria-hidden className="flex items-end gap-1 h-7">
              {now.months.map((m, i) => (
                <span key={i} className={`w-1.5 rounded-sm ${m.reads ? "bg-(--color-sage)" : "bg-(--color-rule)"}`} style={{ height: Math.max(2, 28 * m.reads / peak) }} />
              ))}
            </span>
          )}
          <span className="group-open:rotate-180"><Glyph name="chevron-down" size={16} /></span>
        </summary>
        <p className="text-xs text-(--color-muted) my-2">Monthly figures count every finish, including rereads, across both shelves. Scores use the latest weighted average for each book.
          {year === period.year && " Pace includes the current month."}
          {now.undated > 0 && ` No month recorded for ${now.undated} of ${now.reads} reads.`}
        </p>
        {now.undated < now.reads && (
          <table className="w-full text-right text-sm tabular-nums">
            <thead><tr><th className="text-left">Month</th><th>Books</th><th>Words</th><th>Avg WA</th></tr></thead>
            <tbody>{now.months.map((m, i) => m.reads > 0 && (
              <tr key={i} className="border-t border-(--color-rule)">
                <th scope="row" className="text-left py-1">{months[i]}</th>
                <td>{m.reads}</td><td>{fmtWords(m.words)}</td><td>{avg(m.average)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </details>
    </section>
  );
}
