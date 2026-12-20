"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import BookCover from "@/components/BookCover";
import ForecastHistory from "@/components/ForecastHistory";
import { LandingLadder } from "@/components/LandingLadder";
import NotesEditor from "@/components/NotesEditor";
import type { BookStanding } from "@/lib/api";
import { finishReflection } from "@/lib/finish-reflection";
import type { BookKind } from "@/lib/types";
import { useFmtScore } from "@/lib/use-appearance";

export type SavedBook = {
  title: string;
  author: string;
  kind: BookKind;
  standing: BookStanding | null;
  scores: Record<string, number>;
};

export default function FinishedBook({ book, onAnother, children }: {
  book: SavedBook; onAnother: () => void; children: React.ReactNode;
}) {
  const { title, author, kind, standing, scores } = book;
  const { highlight, prompt } = finishReflection(kind, scores);
  const fmt = useFmtScore();
  const heading = useRef<HTMLHeadingElement>(null);
  const [notesOpened, setNotesOpened] = useState(false);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "start" });
  }, []);

  const milestone = standing?.of === 1 ? `Your first ${kind} book in the ledger`
    : standing?.rank === 1 ? `Your new #1 in ${kind}`
    : standing?.tier === "S+" ? "A new S+ read" : "Book finished";
  return (
    <article className="finished-book page-enter mx-auto max-w-2xl pb-16">
      <header className="finish-cover">
        <BookCover title={title} author={author} className="w-20 sm:w-28 shrink-0 shadow-lg" />
        <div className="min-w-0">
          <h1 ref={heading} tabIndex={-1} className="entry-step">
            <span className="detail-kicker block">{milestone}</span>
            <span className="font-display font-bold block my-2 text-2xl sm:text-4xl">{title}</span>
          </h1>
          <p>{author}</p>
          <p className="mt-4 text-sm">✓ Saved to your ledger</p>
        </div>
      </header>
      <section className="finish-memory">
        {highlight && <p className="text-sm mb-2">
          Your highest marks · <strong>{highlight.label} {fmt(highlight.score)}</strong>
        </p>}
        <h2 className="font-display text-xl font-semibold">{prompt}</h2>
        <details onToggle={event => { if (event.currentTarget.open) setNotesOpened(true); }}>
          <summary className="py-3 text-sm font-semibold cursor-pointer">Leave a private note</summary>
          {notesOpened && <NotesEditor kind={kind} title={title} />}
        </details>
      </section>
      {standing && <section className="my-5">
        <h2 className="font-display font-semibold text-lg mb-2">Where it landed</h2>
        <p className="tabular-nums mb-3">
          <strong>{fmt(standing.wa)}</strong> · #{standing.rank} of {standing.of} in {kind}
          {standing.tier && <> · {standing.tier} tier</>}
        </p>
        <LandingLadder title={title} author={author} standing={standing} neighboursOnly />
        {kind === "fiction" && <ForecastHistory book={{ title, wa: standing.wa }} />}
      </section>}
      <nav className="flex flex-wrap items-center gap-x-5 gap-y-2 my-5 text-sm font-semibold" aria-label="After finishing">
        <Link href={`/read-queue?type=${kind}`} className="px-4 py-3 rounded-xl bg-(--color-action) text-(--color-on-accent)">
          Choose your next read
        </Link>
        {kind === "fiction" && <Link className="py-3 underline" href="/analytics">Explore your Reading DNA</Link>}
        <button type="button" className="btn-quiet py-3" onClick={onAnother}>Add another book</button>
      </nav>
      {children}
    </article>
  );
}
