import { notFound } from "next/navigation";
import type { Metadata } from "next";
import BookCover from "@/components/BookCover";
import { fetchShareBook, SHARE_NOT_FOUND } from "@/lib/api";
import { pagesLabel, seriesLabel } from "@/lib/format";
import { readingTimeLabel } from "@/lib/reading-pace";
import { ScoreBadge, ShareFooter, kindOf, who } from "../../ShareParts";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ handle: string }>;
  searchParams: Promise<{ kind?: string; title?: string }>;
};

async function load({ params, searchParams }: Props) {
  const [{ handle }, sp] = await Promise.all([params, searchParams]);
  if (!sp.title) notFound();
  try {
    return await fetchShareBook(handle, kindOf(sp.kind), sp.title);
  } catch (e) {
    if (e instanceof Error && e.message === SHARE_NOT_FOUND) notFound();
    throw e;
  }
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const d = await load(props);
  return { title: `${d.book.title} — ${who(d.profile)} on The Reading Ledger` };
}

// A shared book (signed-out; public profiles only — see app/share/ShareParts).
export default async function ShareBookPage(props: Props) {
  const { profile, book, total } = await load(props);
  const facts = [
    book.genre,
    book.series ? seriesLabel(book.series, book.series_number) : null,
    book.words ? `${Math.round(book.words / 1000)}k words` : null,
    pagesLabel(book.pages),
    book.years.length ? `Read ${book.years.join(", ")}` : null,
    readingTimeLabel(book.reading_days),
  ].filter(Boolean);
  return (
    <div className="max-w-xl">
      <p className="detail-kicker">{who(profile)} rated</p>
      <div className="flex items-start gap-5 mt-2">
        <BookCover title={book.title} author={book.author} className="w-28" />
        <div className="min-w-0">
          <h1 className="font-display text-3xl font-bold leading-tight" style={{ color: "var(--color-ink)" }}>{book.title}</h1>
          <p className="text-sm mt-1" style={{ color: "var(--color-muted)" }}>{book.author}</p>
          <div className="flex items-center gap-3 mt-4">
            <ScoreBadge row={book} />
            <span className="text-sm" style={{ color: "var(--color-ink)" }}>
              {book.tier ? `${book.tier} tier` : null}
              {book.rank != null ? ` · #${book.rank} of ${total}` : null}
            </span>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 mt-6">
        {facts.map((f) => (
          <span key={f} className="genre-chip">{f}</span>
        ))}
      </div>
      <ShareFooter profile={profile} />
    </div>
  );
}
