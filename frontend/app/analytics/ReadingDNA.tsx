"use client";

import { useState } from "react";
import BookCover from "@/components/BookCover";
import { ViewModeButtons } from "@/components/Switches";
import { componentTrend, type CorrRow } from "@/lib/analytics";
import { componentLabel } from "@/lib/format";
import { traitExamples } from "@/lib/reading-dna";
import type { Book } from "@/lib/types";

function Example({ caption, book, score, label }: {
  caption: string; book: Book; score: number; label: string;
}) {
  return (
    <div className="dna-example">
      <BookCover title={book.title} author={book.author} className="w-12 shrink-0" />
      <div className="min-w-0">
        <p className="detail-kicker">{caption}</p>
        <p className="font-display text-lg font-semibold leading-tight my-1">{book.title}</p>
        <p className="text-xs" style={{ color: "var(--color-muted)" }}>{book.author}</p>
        <p className="text-xs mt-2 tabular-nums">{label} <strong>{score.toFixed(1)}</strong> · Overall <strong>{book.wa.toFixed(2)}</strong></p>
      </div>
    </div>
  );
}

export default function ReadingDNA({ books, traits }: { books: Book[]; traits: CorrRow[] }) {
  const [selected, select] = useState("");
  const active = traits.find(t => t.comp.name === selected) ?? traits[0];
  if (!active) return null;
  const { comp, r, n } = active;
  const label = componentLabel(comp.name);
  const years = componentTrend(books, comp);
  const { example, exception, runnerUp, count } = traitExamples(books, comp);
  return (
    <div className="mt-4">
      <h3 className="font-display font-semibold text-lg mb-2">What your favorites have in common</h3>
      <ViewModeButtons ariaLabel="Explore a reading trait" value={comp.name} onChange={select}
        className="dna-modes" modes={traits.map(t => ({ id: t.comp.name, label: componentLabel(t.comp.name) }))} />
      <div aria-live="polite" aria-atomic="true">
        <p className="taste-summary">
          {label} and your overall score tend to rise together{r! < .3 ? ", though the link is slight" : ""}.
          {exception ? <> Even so, <em>{exception.book.title}</em> made your top quarter with a {label} score in the lower half.</> :
            example && <> Among your top quarter, you gave <em>{example.book.title}</em> the highest {label} score.</>}
        </p>
        <div className="dna-examples">
          {example && <Example caption="Among your favorites" label={label} {...example} />}
          {exception ? <Example caption="A different kind of favorite" label={label} {...exception} /> :
            runnerUp && <Example caption="Another to revisit" label={label} {...runnerUp} />}
        </div>
        <p className="mt-3 text-sm">
          {years.length === 2 ? <>Your average for {label} went from <strong>{years[0].average.toFixed(2)}</strong> in {years[0].year} ({years[0].count} books) to <strong>{years[1].average.toFixed(2)}</strong> in {years[1].year} ({years[1].count} books).</>
            : "Yearly averages appear when two years each have at least four scores."}
        </p>
        <p className="text-xs mt-2" style={{ color: "var(--color-muted)" }}>
          {count} scored books · r = {r!.toFixed(2)} across {n} books
        </p>
      </div>
      <details className="taste-method">
        <summary>How the profile works</summary>
        <p>These are up to three positive links between individual scores and your weighted average (WA).
          Pearson’s r measures how closely the two move together. Components contribute to WA, so a link alone cannot tell us why you enjoyed a book.</p>
        <p>Your reader title is a playful description of this shelf. It follows the leading category when r reaches 0.30.
          Two different categories can share a title if their top two traits both reach 0.30 and are within 0.10.
          Worldbuilding gets its own title only when it leads. Under ten scored books for a defining trait, the title is an early impression.</p>
        <p>Examples use books with a score for this trait. Favorites are the top quarter by WA, rounded up.
          The first example has the highest trait score in that group. A contrasting favorite scores below the middle for this trait.
          The trend uses the latest two qualifying years and each book’s latest read.</p>
        <p>The Lab includes unscored worldbuilding as zero in correlations, so genre mix can affect those links. Examples and yearly averages exclude unscored books.</p>
      </details>
    </div>
  );
}
