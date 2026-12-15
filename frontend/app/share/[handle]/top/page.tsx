import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { fetchShareTop, SHARE_NOT_FOUND } from "@/lib/api";
import { ShareFooter, ShareHeader, ShareRowItem, kindOf, who } from "../../ShareParts";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<{ kind?: string }> };

async function load({ params, searchParams }: Props) {
  const [{ handle }, sp] = await Promise.all([params, searchParams]);
  try {
    return await fetchShareTop(handle, kindOf(sp.kind));
  } catch (e) {
    if (e instanceof Error && e.message === SHARE_NOT_FOUND) notFound();
    throw e;
  }
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const d = await load(props);
  return { title: `${who(d.profile)}'s top ${d.books.length} — The Reading Ledger` };
}

// A shared top 10 (signed-out; public profiles only).
export default async function ShareTopPage(props: Props) {
  const d = await load(props);
  return (
    <div className="max-w-xl">
      <ShareHeader
        profile={d.profile}
        kicker={d.kind === "nonfiction" ? "Nonfiction" : "Fiction"}
        title={`Top ${d.books.length} of ${d.total}`}
      />
      {d.books.map((b, i) => <ShareRowItem key={b.title} row={b} n={i + 1} />)}
      <ShareFooter profile={d.profile} />
    </div>
  );
}
