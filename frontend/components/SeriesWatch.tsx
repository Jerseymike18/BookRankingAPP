"use client";

/**
 * SERIES WATCH — on the Series page, books in an unfinished series that you
 * haven't read and don't have on your To-Read list, looked up on Open Library
 * by the browser (lib/series-watch.ts). Two entry points:
 *
 *  - `SeriesWatchList`: inside an open series' breakdown, one lookup.
 *  - `SeriesWatchAll`: a "Check for new books" button that looks up every
 *    unfinished series a few at a time and lists what it finds.
 *
 * "Predict" hands the book to the Predict page pre-filled (the same hand-off
 * Genre Prediction uses); it's hidden on the read-only showcase.
 */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { usePredictJobs } from "@/lib/predict-jobs";
import { useReadOnly } from "@/lib/readonly-context";
import { fetchSeriesWorks, mapLimited, pickMissing, type MissingBook } from "@/lib/series-watch";
import { ProgressBar } from "@/components/ProgressBar";

export type WatchSeries = { series: string; author: string; known: string[] };

function usePredictHandoff() {
  const jobs = usePredictJobs();
  const router = useRouter();
  return (title: string, author: string) => {
    jobs.setRequest("fiction", `${title} by ${author}`);
    jobs.setActiveKind("fiction");
    jobs.requestFocusOnArrival();
    router.push("/predict");
  };
}

function MissingRow({ book, author, note }: { book: MissingBook; author: string; note?: string }) {
  const ro = useReadOnly();
  const predict = usePredictHandoff();
  return (
    <li className="flex items-center gap-3 text-sm py-1.5">
      <span className="flex-1 min-w-0">
        <span className="font-medium" style={{ color: "var(--color-ink)" }}>{book.title}</span>
        <span style={{ color: "var(--color-faint)" }}>
          {book.year ? ` · ${book.year}` : ""}
          {note ? ` · ${note}` : ""}
        </span>
      </span>
      {!ro && (
        <button
          type="button"
          onClick={() => predict(book.title, author)}
          className="btn-quiet text-xs px-2 py-1 rounded-lg flex-shrink-0"
          style={{ color: "var(--color-sage)" }}
        >
          Predict
        </button>
      )}
    </li>
  );
}

const SOURCE = "From Open Library — it can include novellas or other editions.";

export function SeriesWatchList({ watch }: { watch: WatchSeries }) {
  const [state, setState] = useState<{ books: MissingBook[] | null; done: boolean }>({ books: null, done: false });
  const { series, author, known } = watch;
  const knownKey = known.join("|");
  useEffect(() => {
    let live = true;
    fetchSeriesWorks(series, author).then((docs) => {
      if (!live) return;
      setState({ books: docs ? pickMissing(docs, series, knownKey.split("|")) : null, done: true });
    });
    return () => { live = false; };
  }, [series, author, knownKey]);

  if (!state.done) {
    return <p className="text-xs mb-4" style={{ color: "var(--color-faint)" }}>Checking Open Library for more in this series…</p>;
  }
  if (state.books === null) {
    return <p className="text-xs mb-4" style={{ color: "var(--color-faint)" }}>Couldn’t reach Open Library to check for more in this series.</p>;
  }
  if (state.books.length === 0) {
    return <p className="text-xs mb-4" style={{ color: "var(--color-faint)" }}>Nothing else in this series on Open Library that isn’t on your shelf.</p>;
  }
  return (
    <div className="mb-4">
      <p className="text-xs font-semibold uppercase tracking-widest mb-1" style={{ color: "var(--color-muted)" }}>
        Not on your shelf yet
      </p>
      <ul>
        {state.books.map((b) => <MissingRow key={b.title} book={b} author={author} />)}
      </ul>
      <p className="text-xs mt-1" style={{ color: "var(--color-faint)" }}>{SOURCE}</p>
    </div>
  );
}

export function SeriesWatchAll({ watch }: { watch: WatchSeries[] }) {
  const [run, setRun] = useState<
    | { phase: "idle" }
    | { phase: "running"; done: number }
    | { phase: "done"; found: { series: string; author: string; book: MissingBook }[]; failed: number }
  >({ phase: "idle" });

  if (watch.length === 0) return null;

  async function check() {
    let done = 0;
    setRun({ phase: "running", done });
    const results = await mapLimited(watch, 3, async (w) => {
      const docs = await fetchSeriesWorks(w.series, w.author);
      setRun({ phase: "running", done: ++done });
      return { w, books: docs ? pickMissing(docs, w.series, w.known) : null };
    });
    const found = results.flatMap(({ w, books }) =>
      (books ?? []).map((book) => ({ series: w.series, author: w.author, book })),
    );
    found.sort((a, b) => (b.book.year ?? -1) - (a.book.year ?? -1));
    setRun({ phase: "done", found, failed: results.filter((r) => r.books === null).length });
  }

  return (
    <section
      className="mb-4 rounded-xl px-4 py-3"
      style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
    >
      <div className="flex items-center gap-3">
        <span className="flex-1 text-sm">
          <span className="font-semibold" style={{ color: "var(--color-ink)", fontFamily: "var(--font-display)" }}>
            Series watch
          </span>
          <span style={{ color: "var(--color-muted)" }}>
            {" "}· {watch.length} unfinished
          </span>
        </span>
        {run.phase !== "running" && (
          <button
            type="button"
            onClick={check}
            className="btn-quiet text-xs px-2 py-1 rounded-lg flex-shrink-0"
            style={{ color: "var(--color-sage)" }}
          >
            {run.phase === "done" ? "Check again" : "Check for new books"}
          </button>
        )}
      </div>
      {run.phase === "running" && (
        <ProgressBar className="mt-2" value={run.done} max={watch.length} label={`Checking ${run.done} of ${watch.length} series…`} />
      )}
      {run.phase === "done" && (
        <div className="mt-2">
          {run.found.length === 0 ? (
            <p className="text-xs" style={{ color: "var(--color-faint)" }}>
              Nothing new — every book Open Library lists for these series is read or on your To-Read list.
            </p>
          ) : (
            <ul>
              {run.found.map((f) => (
                <MissingRow key={f.series + f.book.title} book={f.book} author={f.author} note={f.series} />
              ))}
            </ul>
          )}
          <p className="text-xs mt-1" style={{ color: "var(--color-faint)" }}>
            {SOURCE}
            {run.failed ? ` ${run.failed} couldn’t be checked.` : ""}
          </p>
        </div>
      )}
    </section>
  );
}
