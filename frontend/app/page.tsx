import Link from "next/link";
import BookCover from "@/components/BookCover";
import { OptionalCard } from "@/components/PageCards";
import PredActual from "@/components/PredActual";
import { fetchDeltaLog, fetchReadingStatus } from "@/lib/api";
import {
  bandRange, driftColor, forecastLabel, gapVerdict, largestMiss, latestVerdict, liveSummary,
  ratingGap, readWhen, signed,
} from "@/lib/forecast-history";
import { getServerAccessToken } from "@/lib/supabase/server";
import type { DeltaLogEntry } from "@/lib/types";

export const dynamic = "force-dynamic";

const card = { background: "var(--color-surface)", boxShadow: "var(--shadow-card)" };

function authorOf(entry: DeltaLogEntry) {
  return typeof entry.pred_author === "string" ? entry.pred_author : "";
}

/* The home page: what you're reading, and how the last forecast held up.
   Every number is the Delta Log's own (frozen forecast, your rating, the
   served 80% range) — nothing is recomputed here. */
export default async function Home() {
  const token = await getServerAccessToken();
  const [fiction, nonfiction, log] = await Promise.all([
    fetchReadingStatus("fiction", token).catch(() => null),
    fetchReadingStatus("nonfiction", token).catch(() => null),
    fetchDeltaLog(token).catch(() => null),
  ]);
  const shelves = [fiction, nonfiction];
  const current = shelves.map(s => s?.reading_now?.[0] ?? s?.currently_reading).find(Boolean);
  const next = shelves.find(s => s?.reading_next)?.reading_next;
  const book = current ?? next;

  const entries = log?.entries ?? [];
  const verdict = latestVerdict(entries);
  const earlier = verdict
    ? entries.slice(entries.indexOf(verdict) + 1).filter(e => ratingGap(e) != null).slice(0, 3)
    : [];
  const summary = liveSummary(entries);

  return (
    <div className="home-library">
      <h1 className="font-display text-4xl font-semibold mb-5">Your library</h1>
      <OptionalCard id="spotlight">
        <Link href={book ? "/stats" : "/read-queue"}
          className="flex items-center gap-5 sm:gap-9 rounded-2xl bg-(--color-forest) text-(--color-on-forest) p-6 sm:p-10 mb-8">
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

      <OptionalCard id="verdict">
        <section aria-labelledby="home-verdict" className="mb-8">
          <h2 id="home-verdict" className="section-title mb-3">Latest verdict</h2>
          {verdict ? <Verdict entry={verdict} components={log?.components ?? []} /> : (
            <p className="text-sm text-(--color-muted)">Finish a book you predicted and its verdict lands here.</p>
          )}
          {summary.count > 0 && summary.error != null && (
            <p className="text-sm text-(--color-muted) mt-3">
              {summary.count} forecasts at finish · mean error {summary.error.toFixed(2)}
              {summary.eligible > 0 && ` · ${Math.round(100 * summary.inside / summary.eligible)}% inside the 80% range`}
              {" · "}<Link href="/delta-log" className="underline">Prediction History</Link>
            </p>
          )}
        </section>
      </OptionalCard>

      {earlier.length > 0 && (
        <OptionalCard id="earlier">
          <section aria-labelledby="home-earlier" className="mb-8">
            <h2 id="home-earlier" className="section-title mb-3">Before that</h2>
            <ul className="rounded-2xl overflow-hidden" style={card}>
              {earlier.map(e => {
                const gap = ratingGap(e)!;
                return (
                  <li key={e.id} className="flex items-center gap-3 px-4 py-3 border-t border-(--color-rule) first:border-t-0">
                    <BookCover title={e.title} author={authorOf(e)} className="w-8 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold leading-tight truncate">{e.title}</p>
                      <p className="text-xs text-(--color-faint)">{readWhen(e)}</p>
                    </div>
                    <span className="hidden sm:inline text-sm tabular-nums text-(--color-muted)">
                      {e.pred_wa!.toFixed(2)} → {e.act_wa!.toFixed(2)}
                    </span>
                    <span className="text-sm font-semibold tabular-nums" style={{ color: driftColor(gap) }}>{signed(gap)}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        </OptionalCard>
      )}
      <p className="hidden text-(--color-muted)">Every home card is hidden. Use Customize cards to bring them back.</p>
    </div>
  );
}

function Verdict({ entry, components }: { entry: DeltaLogEntry; components: string[] }) {
  const gap = ratingGap(entry)!;
  const range = bandRange(entry);
  const miss = largestMiss(entry, components);
  const author = authorOf(entry);
  return (
    <div className="rounded-2xl p-5 sm:p-6" style={card}>
      <div className="flex items-start gap-4">
        <BookCover title={entry.title} author={author} className="w-16 sm:w-20 shrink-0" />
        <div className="min-w-0">
          <p className="text-xs text-(--color-faint)">{readWhen(entry)} · {forecastLabel(entry)}</p>
          <h3 className="font-display text-xl sm:text-2xl font-semibold leading-tight wrap-anywhere">{entry.title}</h3>
          {author && <p className="text-sm text-(--color-muted) wrap-anywhere">{author}</p>}
        </div>
      </div>
      {/* Three across at every width, so the trio reads as one comparison. */}
      <div className="forecast-pair" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", alignItems: "end" }}>
        <p>Forecast <strong>{entry.pred_wa!.toFixed(2)}</strong></p>
        <p>Rating <strong>{entry.act_wa!.toFixed(2)}</strong></p>
        <p>Gap <strong style={{ color: driftColor(gap) }}>{signed(gap)}</strong></p>
      </div>
      <PredActual pred={entry.pred_wa} act={entry.act_wa} color={driftColor(gap)} band={range} className="mt-1" />
      <ul className="text-sm mt-3 space-y-1">
        <li>{gapVerdict(gap)}.</li>
        {range && <li>{range.inside ? "Inside" : "Outside"} the 80% range · {range.low.toFixed(2)}–{range.high.toFixed(2)}</li>}
        {miss && <li>Biggest component miss · {miss.name} {signed(miss.gap)}</li>}
      </ul>
    </div>
  );
}
