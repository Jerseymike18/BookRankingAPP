import { notFound } from "next/navigation";
import type { Metadata } from "next";
import BookCover from "@/components/BookCover";
import StatTile from "@/components/StatTile";
import { fetchShareYear, SHARE_NOT_FOUND } from "@/lib/api";
import { ShareFooter, ShareHeader, ShareRowItem, who } from "../../../ShareParts";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ handle: string; year: string }> };

async function load({ params }: Props) {
  const { handle, year } = await params;
  const y = Number(year);
  if (!Number.isInteger(y)) notFound();
  try {
    return await fetchShareYear(handle, y);
  } catch (e) {
    if (e instanceof Error && e.message === SHARE_NOT_FOUND) notFound();
    throw e;
  }
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const d = await load(props);
  return { title: `${who(d.profile)}'s ${d.year} in books — The Reading Ledger` };
}

const fmtWords = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1000)}k`);

// A shared Year in Review (signed-out; public profiles only).
export default async function ShareYearPage(props: Props) {
  const d = await load(props);
  const fiction = d.books.filter((b) => b.kind === "fiction");
  const nonfiction = d.books.filter((b) => b.kind === "nonfiction");
  const words = d.books.reduce((n, b) => n + (b.words ?? 0), 0);
  // Best first within each track (each track has its own scale and ranking).
  const top = [...fiction].sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, 5);
  const sPlus = fiction.filter((b) => b.tier === "S+");
  return (
    <div className="max-w-3xl">
      <ShareHeader profile={d.profile} kicker="Year in review" title={`${d.year} in books`} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-10">
        <StatTile label="Books read" value={String(d.books.length)} note={`${fiction.length} fiction · ${nonfiction.length} nonfiction`} />
        <StatTile label="Words read" value={words ? fmtWords(words) : "—"} />
        <StatTile label="S+ books" value={String(sPlus.length)} note="fiction" />
        <StatTile
          label="Rereads"
          value={String(d.books.filter((b) => b.years.length > 1 && b.years.includes(d.year)).length)}
        />
      </div>
      {top.length > 0 && (
        <section className="mb-10">
          <h2 className="section-title mb-3">Top {top.length} fiction</h2>
          {top.map((b, i) => <ShareRowItem key={b.title} row={b} n={i + 1} />)}
        </section>
      )}
      <section>
        <h2 className="section-title mb-3">Every book</h2>
        <div className="review-mosaic">
          {d.books.map((b) => (
            <BookCover key={`${b.kind}:${b.title}`} title={b.title} author={b.author} className="w-full" />
          ))}
        </div>
      </section>
      <ShareFooter profile={d.profile} />
    </div>
  );
}
