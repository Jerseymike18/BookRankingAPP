"use client";

import { useEffect, useRef, useState } from "react";
import { CoverScore } from "@/components/BookCover";
import IntervalBar from "@/components/IntervalBar";
import { ProgressBar } from "@/components/ProgressBar";
import { predictResearch, saveRecommendation } from "@/lib/api";
import { useFmtScore } from "@/lib/use-appearance";
import { earlyGuess } from "@/lib/early-guess";
import { flattenScores } from "@/lib/predict-runners";
import type { ResearchResult } from "@/lib/types";
import type { RatedBook } from "@/lib/welcome-draft";
import BookPicker, { type Picked } from "./BookPicker";
import { primaryStyle } from "./ui";

/** Setup, screen 3: predict a book they're curious about, straight away. */
export default function FirstPrediction({ favGenres, rated }: { favGenres: string[]; rated: RatedBook[] }) {
  const fmt = useFmtScore();
  const [loading, setLoading] = useState<string | null>(null);
  const [result, setResult] = useState<ResearchResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [save, setSave] = useState<"idle" | "saving" | "saved">("idle");
  const [tried, setTried] = useState<string[]>([]);
  const run = useRef<AbortController | null>(null);
  useEffect(() => () => run.current?.abort(), []);

  async function predict(b: Picked) {
    run.current?.abort();
    const ctl = new AbortController();
    run.current = ctl;
    setLoading(b.title);
    window.scrollTo({ top: 0 });   // the answer appears above the list
    setError(null);
    setResult(null);
    setSave("idle");
    try {
      const r = await predictResearch(b.title, b.author, b.genre || undefined, false, false, ctl.signal);
      if (ctl.signal.aborted) return;
      setResult(r);
      setTried((t) => [...t, r.title]);
    } catch (e) {
      if (!ctl.signal.aborted) setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      if (!ctl.signal.aborted) setLoading(null);
    }
  }

  async function keep(r: ResearchResult) {
    setSave("saving");
    setError(null);
    try {
      await saveRecommendation({
        title: r.title, genre: r.genre, author: r.author, scores: flattenScores(r.components), words: r.words ?? undefined,
        series: r.series || undefined, series_number: r.series_number ?? undefined,
        blurb: r.blurb || undefined, keywords: r.keywords || undefined,
      });
      setSave("saved");
    } catch (e) {
      setSave("idle");
      setError(e instanceof Error ? e.message : "Couldn’t save this book.");
    }
  }

  const note = result && earlyGuess(result, rated.length);
  return (
    <>
      <div aria-live="polite">
        {loading && (
          <div className="mb-4">
            <ProgressBar label={`Predicting ${loading}…`} hint="A book nobody has looked up before can take a minute." />
          </div>
        )}
        {error && <p role="alert" className="text-sm mb-4" style={{ color: "var(--color-danger)" }}>{error}</p>}
        {result && (
          <section className="rounded-xl p-5 mb-4" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}>
            <div className="flex items-center gap-4 mb-4">
              <CoverScore title={result.title} author={result.author} score={result.wa.toFixed(2)} className="w-16 sm:w-20" />
              <div className="min-w-0">
                <h2 className="font-display font-semibold text-lg leading-tight" style={{ color: "var(--color-ink)" }}>{result.title}</h2>
                <p className="text-sm" style={{ color: "var(--color-muted)" }}>{result.author}</p>
                <p className="text-sm mt-1" style={{ color: "var(--color-ink)" }}>
                  We think you&rsquo;d give it <strong>{fmt(result.wa)}</strong> out of 10.
                </p>
              </div>
            </div>
            {result.wa_low != null && result.wa_high != null && (
              <>
                <IntervalBar point={result.wa} low={result.wa_low} high={result.wa_high} reveal />
                <p className="text-xs mt-2" style={{ color: "var(--color-muted)" }}>
                  Likely between {fmt(result.wa_low)} and {fmt(result.wa_high)}.
                </p>
              </>
            )}
            {note && (
              <div className="rounded-lg px-4 py-3 text-sm mt-4"
                style={{ background: "var(--color-info-bg)", border: "1px solid var(--color-info-border)", color: "var(--color-info)" }}>
                <p className="font-semibold">An early guess</p>
                <p>{note}</p>
              </div>
            )}
            {result.blurb && <p className="text-sm leading-relaxed mt-4" style={{ color: "var(--color-muted)" }}>{result.blurb}</p>}
            <button type="button" onClick={() => void keep(result)} disabled={save !== "idle"}
              className="mt-4 px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-60" style={primaryStyle}>
              {save === "saved" ? "On your To-Read list" : save === "saving" ? "Saving…" : "Add to To-Read"}
            </button>
          </section>
        )}
      </div>

      <section className="rounded-xl p-5 mb-4" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}>
        <h2 className="section-title mb-4" style={{ color: "var(--color-ink)" }}>
          {tried.length ? "Try another" : "Which book are you curious about?"}
        </h2>
        <BookPicker favGenres={favGenres} used={[...rated.map((r) => r.title), ...tried]} action="Predict it"
          disabled={!!loading} onPick={(b) => void predict(b)} />
      </section>
    </>
  );
}
