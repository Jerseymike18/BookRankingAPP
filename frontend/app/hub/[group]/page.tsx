import Link from "next/link";
import { notFound } from "next/navigation";
import BookCover from "@/components/BookCover";
import Glyph from "@/components/Glyph";
import { Icon } from "@/components/Nav";
import { NAV_GROUPS, type NavItem } from "@/components/nav-config";
import {
  fetchBooks,
  fetchCalibrationHealth,
  fetchEngineParameters,
  fetchNonfictionReadQueue,
  fetchQueue,
  fetchReadQueue,
  fetchSeries,
  fetchTrackRecord,
  fetchValidGenres,
  fetchWeights,
} from "@/lib/api";
import { READONLY } from "@/lib/readonly";
import { getServerAccessToken } from "@/lib/supabase/server";
import type { Book } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * SECTION HUB — /hub/<group>. A section with several pages (Reading, Predict,
 * Explore, Community, For Nerds) opens here instead of on a row of sibling
 * tabs: one row per page to drill into, each with a one-liner and a live
 * glimpse — a count, and covers where the page is about books. Every figure is
 * the server's, copied. The pages show "‹ Section"
 * back to here (components/Nav.tsx). Presentation only.
 */

type Cover = { title: string; author: string };
type Glimpse = { covers?: Cover[]; note?: string };

const byWa = (a: Book, b: Book) => (b.wa ?? -Infinity) - (a.wa ?? -Infinity);
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const top = (books: Book[], n = 3): Cover[] =>
  [...books].sort(byWa).slice(0, n).map((b) => ({ title: b.title, author: b.author }));

/** The live glimpse per page, from as few fetches as the section needs. Every
 *  fetch is optional: a failure just leaves that row with its one-liner. */
async function glimpses(groupId: string, token: string | undefined): Promise<Record<string, Glimpse>> {
  const out: Record<string, Glimpse> = {};
  if (groupId === "reading") {
    const [recs, queue] = await Promise.all([
      fetchReadQueue(token, false).then((r) => r.recommendations).catch(() => null),
      fetchQueue(token).catch(() => null),
    ]);
    if (recs) {
      const best = [...recs].sort((a, b) => (b.wa ?? -Infinity) - (a.wa ?? -Infinity));
      out["/read-queue"] = { covers: best.slice(0, 3).map((r) => ({ title: r.title, author: r.author })), note: plural(recs.length, "book") };
      if (queue) {
        const author = new Map(recs.map((r) => [r.title, r.author]));
        out["/queue"] = {
          covers: queue.slice(0, 3).map((t) => ({ title: t, author: author.get(t) ?? "" })),
          note: queue.length ? `${queue.length} in order` : undefined,
        };
      }
    }
  } else if (groupId === "explore") {
    const [f, n] = await Promise.all([
      fetchBooks("fiction", token).then((r) => r.books).catch(() => [] as Book[]),
      fetchBooks("nonfiction", token).then((r) => r.books).catch(() => [] as Book[]),
    ]);
    const all = [...f, ...n];
    if (all.length) {
      const series = new Set(f.filter((b) => b.series).map((b) => b.series));
      const years = [...new Set(all.map((b) => b.year_read).filter((y): y is number => y != null))].sort((a, b) => b - a);
      const latest = years[0];
      out["/tier-list"] = { covers: top(f), note: plural(all.length, "book") };
      out["/series"] = {
        covers: top(f.filter((b) => b.series && (b.series_number ?? 1) <= 1)),
        note: plural(series.size, "series", "series"),
      };
      out["/timeline"] = {
        covers: latest != null ? top(all.filter((b) => b.year_read === latest)) : undefined,
        note: years.length ? plural(years.length, "year") : undefined,
      };
      if (latest != null) {
        out["/year-in-review"] = { covers: top(all.filter((b) => b.year_read === latest)), note: `Your ${latest}` };
      }
    }
  } else if (groupId === "predict") {
    const [f, n, genres] = await Promise.all([
      fetchReadQueue(token, false).then((r) => r.recommendations).catch(() => null),
      fetchNonfictionReadQueue(token).then((r) => r.recommendations).catch(() => null),
      fetchValidGenres("fiction", token).catch(() => null),
    ]);
    if (f || n) {
      const recs = [...(f ?? []), ...(n ?? [])];
      const best = [...recs].sort((a, b) => (b.wa ?? -Infinity) - (a.wa ?? -Infinity));
      out["/predict"] = {
        covers: best.slice(0, 3).map((r) => ({ title: r.title, author: r.author })),
        note: `${recs.length.toLocaleString()} predicted`,
      };
    }
    if (genres) out["/predict/genres"] = { note: plural(genres.length, "genre") };
  } else if (groupId === "nerds") {
    const [params, track, series, calib, books, weights] = await Promise.all([
      fetchEngineParameters(token).catch(() => null),
      fetchTrackRecord(token).catch(() => null),
      fetchSeries("fiction", token).then((r) => r.series).catch(() => null),
      fetchCalibrationHealth(token).catch(() => null),
      fetchBooks("fiction", token).then((r) => r.books).catch(() => null),
      READONLY ? Promise.resolve(null) : fetchWeights("fiction", token).catch(() => null),
    ]);
    if (params) out["/methodology"] = { note: plural(params.schema.n_components, "component") };
    if (track?.available) out["/track-record"] = { note: `${track.headline.n_books.toLocaleString()} tracked` };
    if (series) out["/series-breakdown"] = { note: plural(series.length, "series", "series") };
    if (calib) out["/calibration"] = { note: `fit on ${plural(calib.n_books, "book")}` };
    if (books) out["/analytics"] = { note: plural(new Set(books.map((b) => b.genre)).size, "genre") };
    if (weights) out["/weights"] = { note: plural(weights.genres.length, "genre") };
    out["/welcome"] = { note: "4 steps" };
  }
  return out;
}

export default async function HubPage({ params }: { params: Promise<{ group: string }> }) {
  const { group: id } = await params;
  const group = NAV_GROUPS.find((g) => g.id === id);
  if (!group || group.items.length < 2) notFound();
  const token = await getServerAccessToken();
  const glimpse = await glimpses(group.id, token);

  return (
    <div>
      <div className="mb-6">
        <h1 className="font-display text-3xl font-bold leading-tight" style={{ color: "var(--color-ink)" }}>
          {group.label}
        </h1>
      </div>
      <ul className="flex flex-col gap-2.5">
        {group.items.map((item, i) => (
          <li key={item.href} className="row-enter" style={{ "--i": i } as React.CSSProperties}>
            <HubRow item={item} glimpse={glimpse[item.href]} icon={group.icon} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function HubRow({ item, glimpse, icon }: { item: NavItem; glimpse?: Glimpse; icon: Parameters<typeof Icon>[0]["name"] }) {
  const covers = glimpse?.covers?.filter((c) => c.title) ?? [];
  return (
    <Link href={item.href} className="hub-row no-underline">
      {covers.length ? (
        <span className="hub-stack" aria-hidden="true">
          {covers.map((c) => (
            <BookCover key={c.title} title={c.title} author={c.author} className="w-9" />
          ))}
        </span>
      ) : (
        <span className="hub-icon" aria-hidden="true">
          <Icon name={icon} size={22} />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block font-display font-semibold text-base leading-snug" style={{ color: "var(--color-ink)" }}>
          {item.label}
        </span>
        {item.blurb && (
          <span className="block text-sm mt-0.5 leading-snug" style={{ color: "var(--color-muted)" }}>
            {item.blurb}
          </span>
        )}
      </span>
      {glimpse?.note && (
        <span className="hub-note tabular-nums">{glimpse.note}</span>
      )}
      <span className="shrink-0" style={{ color: "var(--color-faint)" }}>
        <Glyph name="chevron-right" size={16} />
      </span>
    </Link>
  );
}
