"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { fetchDnf } from "@/lib/api";
import { dnfIn } from "@/lib/dnf";
import { useReadOnly } from "@/lib/readonly-context";
import type { DnfBook } from "@/lib/types";

/** "2 books not finished in 2026 →" — DNFs counted apart from books read.
 *  Own library only; renders nothing on read-only views or when there are none. */
export default function DnfYearCount({ year, className = "" }: { year: number | null; className?: string }) {
  const ro = useReadOnly();
  const [books, setBooks] = useState<DnfBook[]>([]);
  useEffect(() => {
    if (ro) return;
    let live = true;
    fetchDnf().then((b) => live && setBooks(b)).catch(() => {});
    return () => { live = false; };
  }, [ro]);
  const n = dnfIn(books, year).length;
  if (ro || n === 0) return null;
  return (
    <Link href="/dnf" className={`inline-block text-sm ${className}`} style={{ color: "var(--color-muted)" }}>
      {n} {n === 1 ? "book" : "books"} not finished{year != null ? ` in ${year}` : ""} →
    </Link>
  );
}
