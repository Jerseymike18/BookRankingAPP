"use client";

import StatTile from "@/components/StatTile";
import { readingPace } from "@/lib/reading-pace";
import type { Book } from "@/lib/types";

const fmt = (n: number) => (n >= 10 ? Math.round(n).toLocaleString() : n.toFixed(1));

/** Reading pace for a year (or all time): average days per book, words per
 *  day, and the fastest and slowest reads — over books with exact start and
 *  finish days only. Renders nothing when no book has both. */
export default function ReadingPaceTiles({
  books,
  year,
  className = "",
}: {
  books: Book[];
  year: number | null;
  className?: string;
}) {
  const p = readingPace(books, year);
  if (!p) return null;
  const days = (n: number | null | undefined) => `${n} ${n === 1 ? "day" : "days"}`;
  return (
    <section className={className}>
      <h2 className="section-title mb-3">Reading pace</h2>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile label="Days per book" value={fmt(p.avgDays)} note={`${p.books} timed ${p.books === 1 ? "book" : "books"}`} />
        <StatTile label="Words per day" value={p.wordsPerDay != null ? fmt(p.wordsPerDay) : "—"} />
        <StatTile label="Fastest" value={days(p.fastest.reading_days)} note={p.fastest.title} />
        <StatTile label="Slowest" value={days(p.slowest.reading_days)} note={p.slowest.title} />
      </div>
    </section>
  );
}
