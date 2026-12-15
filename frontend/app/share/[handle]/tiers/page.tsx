import { notFound } from "next/navigation";
import type { Metadata } from "next";
import BookCover from "@/components/BookCover";
import { fetchShareTiers, SHARE_NOT_FOUND } from "@/lib/api";
import { tierSpineClass } from "@/lib/tier-tint";
import { ScoreBadge, ShareFooter, ShareHeader, kindOf, who } from "../../ShareParts";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<{ kind?: string }> };

async function load({ params, searchParams }: Props) {
  const [{ handle }, sp] = await Promise.all([params, searchParams]);
  try {
    return await fetchShareTiers(handle, kindOf(sp.kind));
  } catch (e) {
    if (e instanceof Error && e.message === SHARE_NOT_FOUND) notFound();
    throw e;
  }
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const d = await load(props);
  return { title: `${who(d.profile)}'s tier list — The Reading Ledger` };
}

// A shared tier list (signed-out; public profiles only).
export default async function ShareTiersPage(props: Props) {
  const d = await load(props);
  return (
    <div>
      <ShareHeader profile={d.profile} kicker={d.kind === "nonfiction" ? "Nonfiction" : "Fiction"} title="Tier list" />
      {d.tier_order.map((t) => {
        const books = d.books.filter((b) => b.tier === t);
        if (!books.length) return null;
        return (
          <section key={t} className="mb-6">
            <h2 className="section-title mb-3 flex items-center gap-2">
              <span className={`inline-block w-1.5 h-5 rounded-full ${tierSpineClass(t) ?? ""}`} aria-hidden />
              {t} · {books.length}
            </h2>
            <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-8 gap-3">
              {books.map((b) => (
                <div key={b.title} className="min-w-0">
                  <BookCover title={b.title} author={b.author} className="w-full" />
                  <p className="text-[11px] mt-1 leading-tight line-clamp-2" style={{ color: "var(--color-ink)" }}>{b.title}</p>
                  <div className="mt-1 scale-90 origin-left"><ScoreBadge row={b} /></div>
                </div>
              ))}
            </div>
          </section>
        );
      })}
      <ShareFooter profile={d.profile} />
    </div>
  );
}
