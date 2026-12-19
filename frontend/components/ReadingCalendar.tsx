"use client";
import { useState } from "react";
import type { Finish } from "@/lib/reading-calendar";

export default function ReadingCalendar({
  reads,
  open,
}: {
  reads: Finish[];
  open: (read: Finish) => void;
}) {
  const years = [...new Set(reads.map((r) => r.year))].sort((a, b) => b - a);
  const [year, setYear] = useState(years[0]);
  const months = Array.from({ length: 12 }, (_, i) =>
    reads.filter((r) => r.year === year && r.month === i + 1),
  );
  const [month, setMonth] = useState(() =>
    months.findLastIndex((m) => m.length > 0),
  );
  if (!years.length) return null;
  const name = (i: number) =>
    new Date(year, i, 1).toLocaleDateString("en-US", { month: "long" });
  const selected = months[month]
    .slice()
    .sort((a, b) => (a.day ?? 32) - (b.day ?? 32));
  return (
    <section
      className="rounded-2xl p-4 mb-10 bg-(--color-surface) shadow-(--shadow-card)"
      aria-label="Reading calendar"
    >
      <div className="flex flex-wrap items-center gap-3 mb-2">
        <h2 className="section-title">Reading calendar</h2>
        <select
          aria-label="Calendar year"
          value={year}
          onChange={(e) => {
            const next = Number(e.target.value);
            setYear(next);
            setMonth(
              Math.max(
                ...reads.filter((r) => r.year === next).map((r) => r.month),
              ) - 1,
            );
          }}
        >
          {years.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
      </div>
      <p className="text-xs text-(--color-muted)">
        Finishes by month, including rereads. Reads with only a year are
        omitted.
      </p>
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 my-4">
        {months.map((rows, i) => (
          <button
            key={i}
            aria-pressed={month === i}
            aria-label={name(i) + ", " + rows.length + " finished"}
            onClick={() => setMonth(i)}
            className="rounded-xl border p-2 text-sm aria-pressed:bg-(--color-ink) aria-pressed:text-(--color-surface)"
          >
            {name(i).slice(0, 3)}
            <strong className="block text-xl font-display">
              {rows.length}
            </strong>
          </button>
        ))}
      </div>
      <h3 aria-live="polite" className="font-semibold">
        {name(month)} {year} · {selected.length} finished
      </h3>
      {selected.map((r, i) => (
        <button
          key={i}
          onClick={() => open(r)}
          className="block w-full text-left py-2 text-sm wrap-anywhere"
        >
          {r.day && (
            <strong>
              {name(month).slice(0, 3)} {r.day} ·{" "}
            </strong>
          )}
          {r.title} <span className="text-(--color-muted)">· {r.author}</span>
        </button>
      ))}
    </section>
  );
}
