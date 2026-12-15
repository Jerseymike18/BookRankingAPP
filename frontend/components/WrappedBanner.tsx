"use client";

import Link from "next/link";
import { useToday } from "@/lib/use-today";
import { wrappedSeason } from "@/lib/wrapped";

/** "Your 2026 Wrapped is here" — shown on Stats from December 31 through
 *  January, and only when the reader read something that year. The date is
 *  the reader's own clock, so it is decided after mount. */
export default function WrappedBanner({ years }: { years: number[] }) {
  const today = useToday();
  const year = today ? wrappedSeason(today) : null;
  if (year == null || !years.includes(year)) return null;
  return (
    <Link
      href={`/wrapped?year=${year}`}
      className="hero-card mb-6 min-h-0!"
      style={{ background: "var(--color-spine-sp)", color: "var(--color-on-accent)", textShadow: "0 1px 2px rgba(0, 0, 0, 0.3)" }}
    >
      <span className="hero-label">Reading Wrapped</span>
      <span className="font-display text-2xl font-bold leading-tight">Your {year} is wrapped →</span>
      <span className="text-sm opacity-90">Your year in books: top picks, pace, streaks and more.</span>
    </Link>
  );
}
