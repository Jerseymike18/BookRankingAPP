import { componentLabel } from "@/lib/format";
import { readerPortrait } from "@/lib/reading-dna";
import type { CorrRow } from "@/lib/analytics";
import type { Book } from "@/lib/types";

export default function ReaderPortrait({ books, traits, genre }: {
  books: Book[]; traits: CorrRow[]; genre: string | null;
}) {
  const profile = readerPortrait(books, traits);
  const remaining = 4 - books.length;
  return (
    <header className="dna-portrait">
      <div>
        <p className="detail-kicker">Your Reading DNA · {genre ?? "All fiction"}{profile?.early && " · Early impression"}</p>
        <h2 id="profile-heading" className="font-display font-bold">
          {profile?.name ?? (remaining > 0 ? "Your story is taking shape" : "An open book")}
        </h2>
        <p className="leading-relaxed max-w-prose">{profile?.description ?? (remaining > 0
          ? `Rate ${remaining} more ${remaining === 1 ? "book" : "books"} on this shelf to start looking for a pattern.`
          : "No single style stands out yet. Your portrait will take shape as you rate more books.")}</p>
        {profile && <p className="mt-3 text-sm">
          {profile.evidence.length === 2 ? "Your two closest links" : "Your closest link"} to overall ratings
          {" · "}<strong>{profile.evidence.map(t => componentLabel(t.comp.name)).join(" and ")}</strong>
        </p>}
      </div>
      <svg viewBox="0 0 180 140" fill="none" stroke="currentColor" strokeWidth="1.6"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M25 89a65 65 0 0 1 130 0M32 89a58 58 0 0 1 116 0" opacity=".5" />
        <circle cx="103" cy="60" r="14" />
        <path d="m39 87 31-32 32 35m-48-18 13-7 4 5 5-8m17 18 24-15 25 21M41 92q23-26 46 4m-26-9q20-18 40 6m-3 3q20-20 43-7" />
        <path d="M90 108Q54 83 20 93l7 24q33-8 63 12 30-20 63-12l7-24q-34-10-70 15v21M14 99l6 24q38-5 70 10 32-15 70-10l6-24M32 101q26-4 50 11m-48-4q21-3 45 10m69-17q-26-4-50 11m48-4q-21-3-45 10" />
        <path d="M33 25v15m-7-8h14m105-17v12m-6-6h12M89 7v11m-5-6h10" />
      </svg>
    </header>
  );
}
