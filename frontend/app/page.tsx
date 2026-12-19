import Link from "next/link";
import BookCover from "@/components/BookCover";
import Glyph from "@/components/Glyph";
import { OptionalCard } from "@/components/PageCards";
import { fetchReadingStatus } from "@/lib/api";
import { getServerAccessToken } from "@/lib/supabase/server";
import { cardsByPage } from "@/lib/page-cards";

export const dynamic = "force-dynamic";

const destinations = [
  ["stats", "/stats", "bars", "Ratings and rankings"],
  ["to-read", "/read-queue", "bookmark", "Choose your next book"],
  ["taste", "/analytics", "auto", "Patterns in your ratings"],
  ["tiers", "/tier-list", "tiers", "Browse by tier"],
] as const;

export default async function Home() {
  const token = await getServerAccessToken();
  const shelves = await Promise.all((["fiction", "nonfiction"] as const).map(kind =>
    fetchReadingStatus(kind, token).catch(() => null)
  ));
  const current = shelves.map(s => s?.reading_now?.[0] ?? s?.currently_reading).find(Boolean);
  const next = shelves.find(s => s?.reading_next)?.reading_next;
  const book = current ?? next;
  const labels = cardsByPage["/"];

  return (
    <div className="home-library">
      <h1 className="font-display text-4xl font-semibold mb-5">Your library</h1>
      <OptionalCard id="spotlight">
        <Link href={book ? "/stats" : "/read-queue"}
          className="flex items-center gap-5 sm:gap-9 rounded-2xl bg-(--color-forest) text-(--color-on-forest) p-6 sm:p-10 mb-6">
          {book && <BookCover title={book.title} author={book.author} series={book.series}
            volume={book.series_number} className="w-20 sm:w-32 shrink-0 shadow-lg" />}
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-widest text-(--color-on-forest-accent)">
              {current ? "Currently reading" : next ? "Up next" : "To-Read"}
            </p>
            <h2 className="font-display text-2xl sm:text-4xl mt-3 font-semibold wrap-anywhere">
              {book?.title ?? "What will you read next?"}
            </h2>
            {book && <p className="mt-2 text-(--color-on-forest-muted) wrap-anywhere">{book.author}</p>}
            <span className="inline-block mt-5 text-sm font-semibold">
              {book ? "View reading status" : "Browse To-Read"} <span aria-hidden="true">→</span>
            </span>
          </div>
        </Link>
      </OptionalCard>
      <div className="grid sm:grid-cols-2 gap-4">
        {destinations.map(([id, href, icon, description]) => (
          <OptionalCard key={id} id={id}>
            <Link href={href} className="flex items-center gap-4 p-5 bg-(--color-surface) border border-(--color-rule) hover:border-(--color-sage) rounded-xl">
              <span className="text-(--color-sage)"><Glyph name={icon} size={24} /></span>
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-xl font-semibold">{labels[id]}</h2>
                <p className="text-sm text-(--color-muted)">{description}</p>
              </div>
              <Glyph name="chevron-right" size={16} />
            </Link>
          </OptionalCard>
        ))}
      </div>
      <p className="hidden text-(--color-muted)">Use Customize cards to bring back your library shortcuts.</p>
    </div>
  );
}
