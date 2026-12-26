"use client";

import { useEffect, useRef, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { EffectiveWeights } from "@/lib/types";
import {
  EMPTY_WELCOME, clearWelcomeDraft, isEmptyDraft, prefsPayload, readWelcomeDraft, writeWelcomeDraft,
  type WelcomeDraft,
} from "@/lib/welcome-draft";
import RateStep from "./RateStep";
import FirstPrediction from "./FirstPrediction";
import { inputClass, inputStyle, primaryStyle } from "./ui";

/* ── First-run setup ─────────────────────────────────────────────────────────
   A new account lands here (the proxy sends any not-yet-onboarded reader to
   /welcome). Three screens, so a first prediction is minutes away:

     1. What you like    — genres; optionally authors and book length
     2. Books you know   — one loved, one okay, one that let them down (or import)
     3. First prediction — for a book they're curious about

   Genre weights and the rating scale are optional extras on the Genres page.

   IT SAVES AS IT GOES: each book the moment it's rated, the preferences on the way
   past, and the rest mirrored to sessionStorage by `lib/welcome-draft`. Only `finish`
   sets `onboarded`; writing it earlier would let the proxy release a half-set-up
   reader. */

// Auth is configured only on the hosted multi-tenant build; there the preferences and
// the onboarded flag live on the Supabase user. Local dev leaves the env unset.
const AUTH_CONFIGURED =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL &&
  !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const MAX_GENRES = 5;
const MAX_AUTHORS = 3;

// Book-length preference → the cold-start "length slope" (WA per 10× word count) used for
// authors the reader hasn't read yet, until their own ratings teach it. 0 = no adjustment.
const LENGTH_OPTIONS: { label: string; value: number }[] = [
  { label: "Short & tight", value: -1 },
  { label: "Lean shorter", value: -0.5 },
  { label: "No preference", value: 0 },
  { label: "Lean longer", value: 0.5 },
  { label: "Long epics", value: 1 },
];

const STEPS = [
  { key: "taste", title: "What you like" },
  { key: "books", title: "Books you know" },
  { key: "predict", title: "Your first prediction" },
] as const;

export default function WelcomeClient({ weights }: { weights: EffectiveWeights }) {
  const [d, setD] = useState<WelcomeDraft>(EMPTY_WELCOME);
  const patch = (p: Partial<WelcomeDraft>) => setD((cur) => ({ ...cur, ...p }));
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Preferences that failed to save on the way past don't stop the reader: `finish`
  // retries them, where a failure does.
  const [warn, setWarn] = useState<string | null>(null);
  const [resumed, setResumed] = useState(false);
  // The last preferences the account accepted, so nothing unchanged is sent twice.
  const sentPrefs = useRef<string | null>(null);

  const genreNames = weights.genres.map((g) => g.genre).sort((a, b) => a.localeCompare(b));

  const hydrated = useRef(false);
  useEffect(() => {
    // Declared BEFORE the hydrate effect below, and that order is load-bearing: effects
    // run in declaration order, so on the pass where hydrate restores the draft this one
    // has already run and skipped. Declared after, it would write an empty draft over it.
    if (!hydrated.current) return;
    writeWelcomeDraft(d);
  }, [d]);
  useEffect(() => {
    if (hydrated.current) return;
    hydrated.current = true;
    const saved = readWelcomeDraft(STEPS.length);
    if (!saved || isEmptyDraft(saved)) return;
    // Genres are checked against the live list: one may have been renamed since.
    const live = new Set(weights.genres.map((g) => g.genre));
    const next = { ...saved, favGenres: saved.favGenres.filter((g) => live.has(g)),
      book: saved.book && { ...saved.book, genre: live.has(saved.book.genre) ? saved.book.genre : "" } };
    if (saved.prefsSaved) sentPrefs.current = JSON.stringify(prefsPayload(next));
    // Restoring from sessionStorage once on mount; the page is server-rendered, so a lazy
    // initializer would disagree with the server's markup.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setD(next);
    setMore(next.lengthPref !== 0 || next.favAuthors.some((a) => a.trim()));
    setResumed(true);
  }, [weights]);

  /** Preferences onto the account; an error message, or null. NOT the onboarded flag. The
   *  API reads them from the session token, so it is refreshed for the prediction to use. */
  async function commitPrefs(): Promise<string | null> {
    const payload = prefsPayload(d);
    const sig = JSON.stringify(payload);
    if (!AUTH_CONFIGURED || Object.keys(payload).length === 0 || sentPrefs.current === sig) return null;
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: err } = await supabase.auth.updateUser({ data: payload });
      if (err) throw new Error(err.message);
      await supabase.auth.refreshSession();
      const next = { ...d, prefsSaved: true };
      sentPrefs.current = JSON.stringify(prefsPayload(next));
      patch({ prefsSaved: true });
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : "Couldn’t save what you like.";
    }
  }

  function go(step: number) {
    setError(null);
    setResumed(false);
    patch({ step });
    window.scrollTo({ top: 0 });
  }

  async function leaveTaste() {
    setWarn(null);
    setBusy(true);
    const err = await commitPrefs();
    setBusy(false);
    if (err) setWarn(`${err} Your answers are kept, and we’ll try again when you finish.`);
    go(1);
  }

  async function finish(dest: "/" | "/import") {
    setError(null);
    setWarn(null);
    setBusy(true);
    try {
      const err = await commitPrefs();
      if (err) throw new Error(err);
      // BEFORE navigating: the proxy bounces a not-yet-onboarded reader back here from
      // every other route.
      if (AUTH_CONFIGURED) {
        const supabase = createSupabaseBrowserClient();
        const { error: metaErr } = await supabase.auth.updateUser({ data: { onboarded: true } });
        if (metaErr) throw new Error(metaErr.message);
        // updateUser doesn't mint a new access token, and the proxy reads the flag from the
        // token's claims; without this the reader would be bounced straight back.
        await supabase.auth.refreshSession();
      }
      clearWelcomeDraft();
      // Hard navigation so the proxy re-runs against the refreshed session.
      window.location.assign(dest);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  }

  const toggleGenre = (g: string) => patch({
    favGenres: d.favGenres.includes(g) ? d.favGenres.filter((x) => x !== g) : [...d.favGenres, g].slice(0, MAX_GENRES),
  });

  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-5">
        <p className="text-xs font-semibold uppercase tracking-widest mb-2" style={{ color: "var(--color-sage)" }}>
          Welcome
        </p>
        <h1 className="font-display text-3xl font-bold leading-tight" style={{ color: "var(--color-ink)" }}>
          Your reading ledger
        </h1>
        {d.step === 0 && (
          <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--color-muted)" }}>
            Rate the books you read, and it learns how much you&rsquo;ll enjoy the ones you haven&rsquo;t.
            Your first prediction is about five minutes away.
          </p>
        )}
      </div>

      <div className="mb-5">
        <div className="flex gap-1.5 mb-2" aria-hidden="true">
          {STEPS.map((s, i) => (
            <div key={s.key} className="h-1.5 flex-1 rounded-full transition-colors"
              style={{ background: i <= d.step ? "var(--color-sage)" : "var(--color-rule)" }} />
          ))}
        </div>
        <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--color-muted)" }}>
          Step {d.step + 1} of {STEPS.length} · {STEPS[d.step].title}
        </p>
      </div>

      {resumed && (
        <p className="text-sm mb-4" style={{ color: "var(--color-sage)" }}>
          Picking up where you left off.
        </p>
      )}

      {d.step === 0 && (
        <section className="rounded-xl p-5 mb-4" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}>
          <h2 className="section-title" style={{ color: "var(--color-ink)" }}>Which genres do you like?</h2>
          <p className="text-sm mt-1 mb-4" style={{ color: "var(--color-muted)" }}>Pick up to {MAX_GENRES}.</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Genres you like">
            {genreNames.map((g) => {
              const on = d.favGenres.includes(g);
              return (
                <button key={g} type="button" aria-pressed={on} onClick={() => toggleGenre(g)}
                  disabled={!on && d.favGenres.length >= MAX_GENRES}
                  className="px-3 py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-40"
                  style={on ? { ...primaryStyle, border: "1px solid var(--color-sage)" }
                    : { color: "var(--color-ink)", border: "1px solid var(--color-rule)" }}>
                  {g}
                </button>
              );
            })}
          </div>

          <button type="button" aria-expanded={more} onClick={() => setMore((o) => !o)}
            className="mt-5 text-sm font-medium" style={{ color: "var(--color-sage)" }}>
            {more ? "Hide" : "Add"} favorite authors and book length (optional)
          </button>
          {more && (
            <div className="mt-4 space-y-5">
              <div>
                <h3 className="text-sm font-semibold mb-2" style={{ color: "var(--color-ink)" }}>Favorite authors</h3>
                <div className="grid gap-2 sm:grid-cols-3">
                  {Array.from({ length: MAX_AUTHORS }, (_, i) => (
                    <input key={i} type="text" value={d.favAuthors[i] ?? ""} autoComplete="off"
                      placeholder={`Author ${i + 1}`} aria-label={`Favorite author ${i + 1}`}
                      onChange={(e) => patch({
                        favAuthors: Array.from({ length: MAX_AUTHORS }, (_, j) => (j === i ? e.target.value : d.favAuthors[j] ?? "")),
                      })}
                      className={inputClass} style={inputStyle} />
                  ))}
                </div>
              </div>
              <div>
                <h3 className="text-sm font-semibold mb-2" style={{ color: "var(--color-ink)" }}>How long do you like your books?</h3>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Book length">
                  {LENGTH_OPTIONS.map((o) => {
                    const on = d.lengthPref === o.value;
                    return (
                      <button key={o.value} type="button" aria-pressed={on} onClick={() => patch({ lengthPref: o.value })}
                        className="px-3 py-2 rounded-lg text-sm font-medium transition-colors"
                        style={on ? { ...primaryStyle, border: "1px solid var(--color-sage)" }
                          : { color: "var(--color-ink)", border: "1px solid var(--color-rule)" }}>
                        {o.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {d.step === 1 && (
        <RateStep genres={weights.genres.map((g) => g.genre)} favGenres={d.favGenres} rated={d.rated} book={d.book}
          onBook={(book) => {
            if (!book !== !d.book) window.scrollTo({ top: 0 });   // the card changed, not just a score
            patch({ book });
          }}
          onRated={(b) => {
            window.scrollTo({ top: 0 });
            setD((cur) => ({ ...cur, rated: [...cur.rated, b], book: null }));
          }}
          onImport={() => void finish("/import")} leaving={busy} />
      )}

      {d.step === 2 && <FirstPrediction favGenres={d.favGenres} rated={d.rated} />}

      {error && (
        <div role="alert" className="rounded-lg px-4 py-3 text-sm mb-4"
          style={{ background: "var(--color-danger-bg)", color: "var(--color-danger)", border: "1px solid var(--color-danger-border)" }}>
          {error}
        </div>
      )}
      {warn && <p className="text-sm mb-4" style={{ color: "var(--color-warning)" }}>{warn}</p>}

      <div className="flex flex-wrap items-center justify-between gap-3 mt-6">
        {d.step > 0 ? (
          <button type="button" onClick={() => go(d.step - 1)} disabled={busy}
            className="text-sm font-medium px-3 py-2 rounded-lg disabled:opacity-40" style={{ color: "var(--color-muted)" }}>
            ← Back
          </button>
        ) : <span />}
        <div className="flex flex-wrap items-center gap-3">
          {d.step < 2 && (
            <button type="button" onClick={() => void finish("/")} disabled={busy}
              className="text-sm font-medium px-3 py-2 rounded-lg disabled:opacity-40" style={{ color: "var(--color-muted)" }}>
              Skip setup
            </button>
          )}
          {/* While a book is being rated its own Save button is the main action. */}
          {!(d.step === 1 && d.book) && (
            <button type="button" disabled={busy}
              onClick={() => (d.step === 0 ? void leaveTaste() : d.step === 1 ? go(2) : void finish("/"))}
              className="px-5 py-2.5 rounded-xl font-semibold text-sm disabled:opacity-40 transition-colors" style={primaryStyle}>
              {busy ? "Saving…" : d.step === 0 ? "Continue →" : d.step === 1 ? "See a prediction →" : "Open my ledger →"}
            </button>
          )}
        </div>
      </div>
      {d.step === 2 && (
        <p className="text-xs mt-6" style={{ color: "var(--color-faint)" }}>
          Later, under More ▸ Genres, you can change what counts most in each genre and set your own rating scale.
        </p>
      )}
    </div>
  );
}
