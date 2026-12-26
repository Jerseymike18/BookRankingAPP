"use client";

import { OrderedCards, OptionalCard } from "@/components/PageCards";
import Stat from "@/components/StatTile";
import { useMemo, useState } from "react";
import Link from "next/link";
import katex from "katex";
import "katex/dist/katex.min.css";
import type { EngineParameters, EngineValidation, InfluenceSplitResponse } from "@/lib/types";
import { InfluenceSimple, InfluenceTechnical, useInfluenceSplit } from "./InfluenceSplit";
import { ToggleSwitch } from "@/components/Switches";
import { componentLabel } from "@/lib/format";

/* ── formatting ─────────────────────────────────────────────────────────── */
const f2 = (v: number) => v.toFixed(2);
// Percent with one decimal, but drop a trailing ".0" so a round nominal level
// reads "80%" while a measured coverage still reads "81.4%".
const pct1 = (v: number) => {
  const p = v * 100;
  return `${Number.isInteger(p) ? p.toFixed(0) : p.toFixed(1)}%`;
};
// Trim a stored weight to ≤3 decimals without trailing zeros: 0.4, 0.625, 0.143.
const wt = (v: number | null | undefined) =>
  v == null ? "—" : Number(v.toFixed(3)).toString();

// Short category labels for compact formulas / axes.
const CAT_ABBR: Record<string, string> = {
  Story: "Story",
  Character: "Char",
  Aesthetics: "Aes",
  Theme: "Theme",
  Worldbuilding: "WB",
};

/* ── KaTeX ──────────────────────────────────────────────────────────────── */
function TeX({ children }: { children: string }) {
  const html = useMemo(
    () => katex.renderToString(children, { displayMode: false, throwOnError: false }),
    [children],
  );
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
}
function TeXBlock({ children }: { children: string }) {
  const html = useMemo(
    () => katex.renderToString(children, { displayMode: true, throwOnError: false }),
    [children],
  );
  return (
    <div
      className="my-3 overflow-x-auto"
      style={{ color: "var(--color-ink)" }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/* ── shared primitives (match TrackRecordClient / CalibrationClient) ─────── */
function SectionHeader({ children, id }: { children: React.ReactNode; id?: string }) {
  return (
    <h2
      id={id}
      className="text-sm font-semibold uppercase tracking-wide mt-12 mb-2 scroll-mt-20"
      style={{ color: "var(--color-muted)" }}
    >
      {children}
    </h2>
  );
}
function Lede({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-sm mb-4 leading-relaxed" style={{ color: "var(--color-muted)" }}>
      {children}
    </p>
  );
}
function Body({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-sm mb-3 leading-relaxed" style={{ color: "var(--color-ink)" }}>
      {children}
    </p>
  );
}
function Callout({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "sage" }) {
  const bg = tone === "sage" ? "var(--color-sage-light)" : "var(--color-surface)";
  return (
    <div
      className="rounded-xl px-4 py-3 text-sm leading-relaxed my-3"
      style={{ boxShadow: "var(--shadow-card)", background: bg, color: "var(--color-ink)" }}
    >
      {children}
    </div>
  );
}

/* ── view toggle: technical detail is a setting, so it's a switch ──────── */
type View = "simple" | "technical";
function ViewTabs({ active, onChange }: { active: View; onChange: (v: View) => void }) {
  return (
    <ToggleSwitch
      label="Show the technical detail"
      hint={active === "technical" ? "Formulas, coefficients and the validation numbers." : "Off: the plain-English version."}
      checked={active === "technical"}
      onChange={(on) => onChange(on ? "technical" : "simple")}
    />
  );
}

/* ── prediction-flow spine (connected stage cards) ──────────────────────── */
function FlowStage({
  n,
  title,
  detail,
  last,
}: {
  n: number;
  title: string;
  detail: React.ReactNode;
  last?: boolean;
}) {
  return (
    <div className="flex gap-3">
      {/* index + connecting spine */}
      <div className="flex flex-col items-center">
        <div
          className="flex-shrink-0 flex items-center justify-center rounded-full text-xs font-semibold tabular-nums"
          style={{
            width: 26,
            height: 26,
            background: "var(--color-sage-light)",
            color: "var(--color-sage)",
            border: "1px solid var(--color-sage)",
          }}
        >
          {n}
        </div>
        {!last && <div style={{ width: 1, flex: 1, background: "var(--color-rule)", marginTop: 2 }} />}
      </div>
      {/* card */}
      <div
        className="flex-1 rounded-xl px-4 py-3 mb-3"
        style={{ boxShadow: "var(--shadow-card)", background: "var(--color-surface)" }}
      >
        <div className="text-sm font-semibold" style={{ color: "var(--color-ink)" }}>{title}</div>
        <div className="text-xs mt-1 leading-relaxed" style={{ color: "var(--color-muted)" }}>{detail}</div>
      </div>
    </div>
  );
}

/* ── genre weight explorer ──────────────────────────────────────────────── */
function GenreWeights({ params }: { params: EngineParameters }) {
  const genres = useMemo(
    () => Object.keys(params.genre_category_weights).sort(),
    [params],
  );
  const [genre, setGenre] = useState(
    genres.includes("Epic Fantasy") ? "Epic Fantasy" : genres[0],
  );
  // Memoized because of the `|| {}`: on a genre with no row that fallback is a NEW
  // object every render, so the waTeX memo below re-ran (and re-rendered KaTeX) on
  // every keystroke elsewhere on the page.
  const catW = useMemo(
    () => params.genre_category_weights[genre] || {},
    [params.genre_category_weights, genre],
  );
  const compW = params.genre_component_weights[genre] || {};
  const cats = params.schema.categories;

  // Live worked WA formula for the selected genre (drift-proof: reads catW).
  const waTeX = useMemo(() => {
    const terms = cats
      .map((c) => {
        const w = catW[c.category];
        if (w == null) return null;
        return `${wt(w)}\\,\\bar c_{\\text{${CAT_ABBR[c.category] ?? c.category}}}`;
      })
      .filter(Boolean)
      .join(" + ");
    return `\\mathrm{WA} = ${terms}`;
  }, [cats, catW]);

  return (
    <div>
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <label className="text-xs font-medium" style={{ color: "var(--color-muted)" }} htmlFor="genre-pick">
          Genre
        </label>
        <select
          id="genre-pick"
          value={genre}
          onChange={(e) => setGenre(e.target.value)}
          className="text-sm rounded-md border px-2 py-1"
          style={{ borderColor: "transparent", background: "var(--color-surface-2)", color: "var(--color-ink)" }}
        >
          {genres.map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>
        <span className="text-xs" style={{ color: "var(--color-faint)" }}>
          your effective weights, read live — {params.schema.n_genres} genres, customizations included
        </span>
      </div>

      <div className="rounded-xl overflow-hidden text-sm" style={{ boxShadow: "var(--shadow-card)", background: "var(--color-surface)" }}>
        <table className="w-full">
          <thead>
            <tr style={{ background: "var(--color-surface)", borderBottom: "1px solid var(--color-rule)" }}>
              {["Category", "Category weight", "Component", "Within-category weight"].map((h, i) => (
                <th
                  key={h}
                  className={`px-3 py-2 font-medium ${i >= 1 && i !== 2 ? "text-right" : "text-left"}`}
                  style={{ color: "var(--color-muted)" }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cats.map((cat) =>
              cat.components.map((comp, ci) => (
                <tr
                  key={`${cat.category}-${comp}`}
                  style={{ borderTop: "1px solid var(--color-rule)" }}
                >
                  <td className="px-3 py-1.5" style={{ color: "var(--color-ink)" }}>
                    {ci === 0 ? cat.category : ""}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums font-mono" style={{ color: ci === 0 ? "var(--color-ink)" : "transparent" }}>
                    {ci === 0 ? wt(catW[cat.category]) : "·"}
                  </td>
                  <td className="px-3 py-1.5" style={{ color: "var(--color-muted)" }}>{componentLabel(comp)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums font-mono" style={{ color: "var(--color-ink)" }}>
                    {wt(compW[cat.category]?.[comp])}
                  </td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>

      <p className="text-xs mt-3 mb-1" style={{ color: "var(--color-muted)" }}>
        With those weights, a <strong>{genre}</strong>{" "}book&rsquo;s Weighted Average is:
      </p>
      <TeXBlock>{waTeX}</TeXBlock>
      <p className="text-xs" style={{ color: "var(--color-faint)" }}>
        where <TeX>{`\\bar c_{\\text{cat}}`}</TeX>{" "}is that category&rsquo;s within-category weighted mean of its
        component scores. Within a category the component weights sum to 1; the category weights are the genre&rsquo;s
        emphasis. Change a weight on the Weights page and this formula changes with it.
      </p>
    </div>
  );
}

/* ── interval bucket table ──────────────────────────────────────────────── */
function BucketTable({ params }: { params: EngineParameters }) {
  const buckets = params.interval.buckets;
  return (
    <div className="rounded-xl overflow-hidden text-sm" style={{ boxShadow: "var(--shadow-card)", background: "var(--color-surface)" }}>
      <table className="w-full">
        <thead>
          <tr style={{ background: "var(--color-surface)", borderBottom: "1px solid var(--color-rule)" }}>
            {["Density bucket", "Half-width (WA)", "Residuals", "Pooled"].map((h, i) => (
              <th
                key={h}
                className={`px-3 py-2 font-medium ${i === 0 ? "text-left" : "text-right"}`}
                style={{ color: "var(--color-muted)" }}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {buckets.map((b) => (
            <tr key={b.key} style={{ borderTop: "1px solid var(--color-rule)" }}>
              <td className="px-3 py-1.5" style={{ color: "var(--color-ink)" }}>
                {b.label}{" "}
                <span className="font-mono text-xs" style={{ color: "var(--color-faint)" }}>({b.key})</span>
              </td>
              <td className="px-3 py-1.5 text-right tabular-nums font-mono" style={{ color: "var(--color-ink)" }}>
                {b.half_width != null ? `±${f2(b.half_width)}` : "—"}
              </td>
              <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: "var(--color-muted)" }}>
                {b.n_residuals ?? "—"}
              </td>
              <td className="px-3 py-1.5 text-right" style={{ color: "var(--color-muted)" }}>
                {b.pooled ? "yes" : "no"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ── per-user cold-start sentence fragments (shared by both views) ──────── */
function coldStartStatus(params: EngineParameters) {
  const cs = params.cold_start;
  return {
    fitted: cs.source === "fitted",
    preference: cs.source === "preference",
    off: cs.source === "off",
    slope: cs.slope_wa_per_dex,
    center: cs.center_words,
    nFit: cs.n_books_fit,
    minFit: cs.min_books_to_fit,
    authorPrior: cs.author_prior,
    genrePrior: cs.genre_prior,
    genrePriorFromStars: cs.genre_prior_source === "stars",
    longer: (cs.slope_wa_per_dex ?? 0) >= 0,
    range: cs.range_words ?? null,
    ownLevel: cs.own_level ?? null,
  };
}

/** Whose calibration the reader is running on. Cold start shrinks smoothly, so
 *  this is a continuum: `borrowed` = riding the reference prior whole, `blended`
 *  = a genuine mixture (with `pctOwn` the share carried by their own fit). */
function calibrationStatus(params: EngineParameters) {
  const src = params.library.model_source;
  const w = params.library.blend_weight;
  return {
    borrowed: src === "borrowed_seed",
    blended: src === "blended",
    // Rounded for prose only — the payload keeps the exact weight.
    pctOwn: w == null ? null : Math.round(w * 100),
  };
}

/* ── PLAIN-ENGLISH view ─────────────────────────────────────────────────── */
function SimpleView({
  params,
  validation,
  influence,
}: {
  params: EngineParameters;
  validation: EngineValidation | null;
  influence: InfluenceSplitResponse | null;
}) {
  const { schema, interval, models, library } = params;
  const cs = coldStartStatus(params);
  const { borrowed, blended, pctOwn } = calibrationStatus(params);

  return (
    <>
      <SectionHeader id="s-score">What the score is</SectionHeader>
      <Lede>
        Every book you finish gets rated on {schema.n_components} things — plot, characters, prose, ideas, and so on —
        each from 0 to 10. Those roll up into one headline number, the <strong>Weighted Average (WA)</strong>, and the
        weights depend on the genre: an epic fantasy is judged more on its world and story, a literary novel more on its
        prose and ideas. If you&rsquo;ve customized your weights, <em>your</em>{" "}weights are the ones used everywhere on
        this site.
      </Lede>

      <SectionHeader id="s-predict">How a prediction is made</SectionHeader>
      <Lede>
        For a book you haven&rsquo;t read, the engine predicts what <em>you</em>{" "}would rate it — not what the internet
        thinks of it. Four steps:
      </Lede>
      <div className="mt-4">
        <FlowStage
          n={1}
          title="An AI reads up on the book"
          detail={
            <>
              A language model ({<span className="font-mono">{models.research}</span>}) researches the book and scores
              all {schema.n_components} components against the same rubric your own ratings use — turning what
              reviewers say (&ldquo;really strong&rdquo;, &ldquo;disappointing&rdquo;) into numbers on{" "}
              {params.score_anchors.customized ? "your own" : "the standard"} scale.{" "}
              {params.score_anchors.customized
                ? "You set those numbers during setup, so the whole engine starts from your reading of the reviews."
                : "You can change what number each kind of reaction is worth."}
            </>
          }
        />
        <FlowStage
          n={2}
          title="The scores get bent toward your taste"
          detail={
            <>
              The engine knows how the AI&rsquo;s scores tend to differ from <em>yours</em> — for this author if
              you&rsquo;ve read them, for the genre, and overall — and corrects for that gap. The more you&rsquo;ve
              read, the sharper this correction gets.
            </>
          }
        />
        <FlowStage
          n={3}
          title="Roll up with your genre weights"
          detail={
            <>
              The corrected scores combine into a predicted WA using exactly the same weights as your rated books, so a
              prediction slots straight into your rankings.
            </>
          }
        />
        <FlowStage
          n={4}
          title="Add an honest error range"
          detail={
            <>
              Every prediction comes with a range. It&rsquo;s built so that about{" "}
              {pct1(interval.nominal)} of the time, the score you eventually give lands inside it — and the range is
              wider for books far from what you&rsquo;ve read, because the engine genuinely knows less there.
            </>
          }
          last
        />
      </div>

      <SectionHeader id="s-influence">Reviews vs. your taste</SectionHeader>
      <InfluenceSimple resp={influence} />

      {cs.ownLevel && (
        <>
          <SectionHeader id="s-level">Your first ratings</SectionHeader>
          <Body>
            Your library is still small, so predictions borrow a larger one. Your first{" "}
            {cs.ownLevel.n_books} rating{cs.ownLevel.n_books === 1 ? "" : "s"} already show how you score: books land about{" "}
            {Math.abs(cs.ownLevel.offset).toFixed(2)} {cs.ownLevel.offset < 0 ? "below" : "above"} what that library
            would guess, so every prediction moves by that much. From {params.library.min_own_fit ?? 15} rated books
            your own library takes over.
          </Body>
        </>
      )}

      <SectionHeader id="s-cold">Authors you&rsquo;ve never read</SectionHeader>
      <Body>
        The hardest case is a book by an author you&rsquo;ve never rated — there&rsquo;s no personal history to lean on.
        One thing that helps: <strong>book length</strong>.{" "}
        {cs.fitted && cs.slope != null && (
          <>
            Your own ratings show that {cs.longer ? "longer" : "shorter"} books land{" "}
            {cs.longer ? "higher" : "lower"} for you than a genre average would guess, so predictions for unknown
            authors get a length adjustment fit on your {cs.nFit} rated books. It moves every component score by the
            same amount, so the predicted WA is still built from the component scores you see.
          </>
        )}
        {cs.preference && (
          <>
            You told us during onboarding that you tend to prefer{" "}
            {cs.longer ? "longer" : "shorter"} books, so predictions for unknown authors get a small nudge in that
            direction. Once you&rsquo;ve rated {cs.minFit} books, the engine replaces that stated preference with a
            length effect measured from your actual ratings.
          </>
        )}
        {cs.off && (
          <>
            Once you&rsquo;ve rated {cs.minFit} books, the engine measures how length affects <em>your</em>{" "}ratings
            and applies that to unknown authors. (You can also set a length preference during onboarding to get this
            earlier.)
          </>
        )}
        {cs.authorPrior && (
          <>
            {" "}Your stated favorite authors (and authors very like them) also get a small boost — which disappears
            per author the moment you actually rate one of their books.
          </>
        )}
        {cs.genrePrior && (cs.genrePriorFromStars ? (
          <>
            {" "}Genres work the same way, but with better evidence: your imported Goodreads ratings say which genres
            you tend to score above your own average and which fall below, so a genre you rate highly gets a nudge up
            and one you rate poorly gets nudged <em>down</em>. Each fades as soon as you rate a book in that genre.
          </>
        ) : (
          <>
            {" "}Your favorite genres get the same kind of nudge — a small boost that fades per genre as soon as you
            rate a book in it.
          </>
        ))}{" "}
        And the instant you rate anything by an author, all of this steps aside: your real history takes over.
      </Body>

      <SectionHeader id="s-learning">It learns you as you go</SectionHeader>
      <Body>
        Right now your library holds <strong>{library.n_rated_books}</strong>{" "}rated book
        {library.n_rated_books === 1 ? "" : "s"}.{" "}
        {borrowed ? (
          <>
            That&rsquo;s not yet enough to calibrate on, so predictions lean on the engine&rsquo;s reference library
            for now — they work from day one, and your own books and weights still drive your rankings. There&rsquo;s
            no threshold to cross: as you rate books, the calibration slides over to your own data a little at a time.
          </>
        ) : blended ? (
          <>
            The calibration behind your predictions is now{" "}
            <strong>{pctOwn == null ? "partly" : `about ${pctOwn}% `}your own</strong>, with the rest still leaning on
            the engine&rsquo;s reference library — enough of your data to trust, not yet enough to stand alone. That
            share climbs with every book you rate, and it climbs fastest in the genres you actually read: a genre you
            have real history in switches over to your taste well before the rest.
          </>
        ) : (
          <>
            Every correction, weight, and adjustment described here is fit on your own ratings — each new book you
            rate sharpens the next prediction.
          </>
        )}
      </Body>

      <SectionHeader id="s-work">Does it actually work?</SectionHeader>
      <Body>
        The engine is graded the honest way: replaying the reference library&rsquo;s reading history in order and
        predicting each book using only what was known <em>before</em>{" "}it was read.{" "}
        {validation ? (
          <>
            Across {validation.headline.n_folds} books in the reference library, the average miss is{" "}
            <strong>{f2(validation.headline.honest_wa_mae)}</strong>{" "}points on the 0&ndash;10 scale — better than research
            alone ({f2(validation.headline.raw_wa_mae)}) and much better than just guessing the average (
            {f2(validation.headline.naive_wa_mae)}).
            {validation.provenance.stale && (
              <>
                {" "}That test was last run against an earlier version of the engine, so treat it as a
                guide rather than a current measurement.
              </>
            )}
          </>
        ) : (
          <>The engine&rsquo;s walk-forward baseline lives in the validation section below.</>
        )}{" "}
        See your own{" "}
        <Link href="/track-record" className="underline" style={{ color: "var(--color-sage)" }}>Track Record</Link>{" "}
        for every prediction the engine served you vs. the score you actually gave — or switch to the{" "}
        <strong>Technical</strong>{" "}tab above for the math.
      </Body>
    </>
  );
}

/* ── TECHNICAL view ─────────────────────────────────────────────────────── */
function TechnicalView({
  params,
  validation,
  influence,
}: {
  params: EngineParameters;
  validation: EngineValidation | null;
  influence: InfluenceSplitResponse | null;
}) {
  const { schema, shrinkage, interval, models, library } = params;
  const ka = shrinkage.k_author;
  const kg = shrinkage.k_genre;
  // Live worked shrink weights (not hardcoded — derived from the K constants).
  const wAuthor1 = 1 / (1 + ka); // one same-author book
  const wGenre10 = 10 / (10 + kg); // a 10-book genre
  const served = validation?.served_coverage;
  const cs = coldStartStatus(params);
  const { borrowed, blended, pctOwn } = calibrationStatus(params);

  return (
    <>
      {/* ── 1. Overview / flow ── */}
      <SectionHeader id="flow">The prediction, end to end</SectionHeader>
      <Lede>
        A prediction turns a title + author + genre into a Weighted Average (WA) on the same 0&ndash;10 scale as every
        rated book, plus an honest error band and a projected rank in <em>your</em>{" "}library. Six stages, in order.
      </Lede>
      <div className="mt-4">
        <FlowStage
          n={1}
          title="Grounded research → 14 raw component scores"
          detail={
            <>
              A single <span className="font-mono">{models.research}</span> call scores the {schema.n_components}{" "}
              components against a detailed rubric (definitions + anchors), returning fine-grained decimals plus a
              confidence flag. Cached by title+author, so a book is never re-researched.
            </>
          }
        />
        <FlowStage
          n={2}
          title="Your rating-scale anchors"
          detail={
            <>
              The rubric converts reader sentiment to numbers through a fixed table of{" "}
              {params.score_anchors.bands.length} bands. Yours are applied here, as a monotone piecewise-linear remap
              of the raw vector ({params.score_anchors.applied_to}) — order-preserving and clamped to 0&ndash;10.{" "}
              {params.score_anchors.customized ? (
                <>
                  You&rsquo;ve set your own:{" "}
                  {params.score_anchors.bands
                    .filter((b) => b.value !== b.default)
                    .map((b) => `“${b.label}” → ${b.value}`)
                    .join(", ")}
                  . The correction in the next stages still trains on the model&rsquo;s unremapped scores, so your
                  scale shifts the prediction rather than being fitted away.
                </>
              ) : (
                <>
                  You&rsquo;re on the standard table (&ldquo;{params.score_anchors.bands[params.score_anchors.bands.length - 1].label}
                  &rdquo; ={" "}
                  {params.score_anchors.bands[params.score_anchors.bands.length - 1].default}), so this stage is the
                  identity map — it changes nothing.
                </>
              )}
            </>
          }
        />
        <FlowStage
          n={3}
          title="Correlation smoothing"
          detail={
            <>
              Each component is nudged {pct1(shrinkage.corr_blend)} toward the value implied by the other{" "}
              {schema.n_components - 1} (a regression fit on the rated calibration pool), exploiting the strong
              intercorrelation among scores. A validated pre-step, upstream of the correction.
            </>
          }
        />
        <FlowStage
          n={4}
          title="Author + genre correction (empirical Bayes)"
          detail={
            <>
              The systematic gap between the model&rsquo;s scores and the reader&rsquo;s is estimated at the author,
              genre, and global levels, then shrunk together by sample support (§ below). This maps the LLM&rsquo;s
              scale onto yours.
            </>
          }
        />
        <FlowStage
          n={5}
          title="Weighted-average roll-up"
          detail={
            <>
              Corrected components combine into category means, then into WA using your genre weights — the exact
              same math that computes WA for a rated book, so a prediction is directly comparable to your library.
            </>
          }
        />
        <FlowStage
          n={6}
          title="Conformal interval + rank"
          detail={
            <>
              A density-bucketed conformal {pct1(interval.nominal)} band is added around the WA, and the WA is ranked
              against every book you&rsquo;ve rated. Done.
            </>
          }
          last
        />
      </div>
      {(borrowed || blended) && (
        <Callout>
          <strong>Your library is still warming up.</strong>{" "}The calibration in stages 3&ndash;4 (and the regression
          diagnostic below) is shrunk toward the engine&rsquo;s reference library, unioned with your own reads — a
          stable prior beats a noisy fit on a handful of books.{" "}
          {borrowed ? (
            <>
              At <span className="font-mono">{library.n_rated_books}</span>{" "}rated books it rides that prior whole.
            </>
          ) : (
            <>
              It currently carries{" "}
              <span className="font-mono">{pctOwn == null ? "part" : `${pctOwn}%`}</span>{" "}of your own fit.
            </>
          )}{" "}
          The weight moves continuously with library size — there is no threshold and no snap — and per-genre bias
          shrinks on each genre&rsquo;s own count, so a genre you read heavily converges ahead of one you don&rsquo;t.
          Your own books and weights drive the roll-up and the rank throughout.
        </Callout>
      )}

      {/* ── 2. Schema ── */}
      <SectionHeader id="schema">The {schema.n_components}-component weighted schema</SectionHeader>
      <Lede>
        Every book is scored on {schema.n_components} components grouped into {schema.n_categories}{" "}categories, each
        0&ndash;10. The Weighted Average is a genre-weighted sum of category means — two layers of weights, both
        per-genre, both yours to customize.
      </Lede>
      <Body>
        First, within each category, component scores combine by <strong>within-category weights</strong>{" "}
        <TeX>{`w^{\\text{comp}}_i`}</TeX> (which sum to 1) into a category mean:
      </Body>
      <TeXBlock>{`\\bar c_{\\text{cat}} = \\sum_{i \\in \\text{cat}} w^{\\text{comp}}_i \\, s_i`}</TeXBlock>
      <Body>
        Then the category means combine by the genre&rsquo;s <strong>category weights</strong>{" "}
        <TeX>{`w^{\\text{cat}}`}</TeX> into the Weighted Average:
      </Body>
      <TeXBlock>{`\\mathrm{WA} = \\sum_{\\text{cat}} w^{\\text{cat}}_{\\text{genre}} \\, \\bar c_{\\text{cat}}`}</TeXBlock>
      <Body>
        The weights differ by genre — a hard-SF book earns its keep on ideas, an epic fantasy on world and story. Pick a
        genre to see your live weights and the exact WA formula they produce:
      </Body>
      <GenreWeights params={params} />

      {/* ── 3. Shrinkage ── */}
      <SectionHeader id="shrinkage">Empirical-Bayes shrinkage</SectionHeader>
      <Lede>
        The correction in stage 3 has to estimate how your taste bends the model&rsquo;s scores — but the pools are
        tiny. You may have three books by an author and a dozen in a genre. Trusting a three-book mean as fully as a
        thirty-book mean is how a model overfits its own noise. Empirical Bayes fixes this by <em>shrinking</em> each
        estimate toward the broader pool it sits in, in proportion to how little data supports it.
      </Lede>
      <Body>
        For each component the correction works on the deviation <TeX>{`d = s^{\\text{you}} - s^{\\text{llm}}`}</TeX>{" "}—
        how your score differs from the model&rsquo;s. It estimates that deviation at the author, genre, and global
        levels, then blends level toward parent with the classic shrink step:
      </Body>
      <TeXBlock>{`\\hat\\theta \\;=\\; \\underbrace{\\frac{n}{n+K}}_{\\text{trust the level}}\\,\\bar\\theta_{\\text{level}} \\;+\\; \\underbrace{\\frac{K}{n+K}}_{\\text{shrink to parent}}\\,\\hat\\theta_{\\text{parent}}`}</TeXBlock>
      <Body>
        <TeX>{`n`}</TeX> is the number of books supporting that level and <TeX>{`K`}</TeX>{" "}is the level&rsquo;s shrink
        strength — &ldquo;how many books before the level is trusted on its own.&rdquo; The nesting is global →
        genre → author, with two live constants:
      </Body>
      <div className="grid grid-cols-2 gap-3 my-4">
        <OrderedCards>
          <OptionalCard id="genreWeight">
            <div className="rounded-xl px-4 py-3" style={{ boxShadow: "var(--shadow-card)", background: "var(--color-surface)" }}>
              <div className="text-sm font-semibold mb-1" style={{ color: "var(--color-ink)" }}>Genre → global</div>
              <TeXBlock>{`w_g = \\dfrac{n_g}{n_g + ${wt(kg)}}`}</TeXBlock>
              <div className="text-xs" style={{ color: "var(--color-muted)" }}>
                <TeX>{`K_{\\text{genre}} = ${wt(kg)}`}</TeX>. A genre needs real volume before it overrides the global
                picture — a 10-book genre gets weight <span className="font-mono">{f2(wGenre10)}</span>.
              </div>
            </div>
          </OptionalCard>
          <OptionalCard id="authorWeight">
            <div className="rounded-xl px-4 py-3" style={{ boxShadow: "var(--shadow-card)", background: "var(--color-surface)" }}>
              <div className="text-sm font-semibold mb-1" style={{ color: "var(--color-ink)" }}>Author → genre</div>
              <TeXBlock>{`w_a = \\dfrac{n_a}{n_a + ${wt(ka)}}`}</TeXBlock>
              <div className="text-xs" style={{ color: "var(--color-muted)" }}>
                <TeX>{`K_{\\text{author}} = ${wt(ka)}`}</TeX>. Author signal is precious and scarce, so it&rsquo;s trusted
                fast — a single same-author book already gets weight <span className="font-mono">{f2(wAuthor1)}</span>.
              </div>
            </div>
          </OptionalCard>
        </OrderedCards>
      </div>
      <Body>
        Two refinements sit alongside the shrinkage. A <strong>slope lift</strong> of{" "}
        <span className="font-mono">{wt(shrinkage.slope_lift)}</span>{" "}blends the fitted per-genre regression (whose
        slope &lt; 1 pulls everything toward the mean) toward a slope-1 deviation model, undoing that
        regression-to-the-mean compression; and the correlation smoothing from stage 2 (<TeX>{`\\text{blend} = ${wt(shrinkage.corr_blend)}`}</TeX>)
        runs first. All of it is fit on rated books only
        {borrowed || blended
          ? " (currently shrunk toward the reference calibration pool — see above)"
          : " — your rated books"}, out-of-sample
        for the book being predicted.
      </Body>
      <Callout>
        <strong>Why not just use the author mean when you have one?</strong>{" "}Because a single book is one draw from a
        noisy process. Shrinkage doesn&rsquo;t discard it — at <TeX>{`n_a = 1`}</TeX> it still carries{" "}
        <span className="font-mono">{f2(wAuthor1)}</span>{" "}of the weight — it just refuses to let it fully overwrite the
        genre picture it&rsquo;s nested in. As the author pool grows, <TeX>{`w_a \\to 1`}</TeX> and the parent fades.
      </Callout>

      {cs.ownLevel && (
        <>
          <SectionHeader id="own-level">Your own level</SectionHeader>
          <Body>
            Below {params.library.min_own_fit ?? 15} rated books the correction trains on a borrowed library, where a
            few ratings of yours would be lost. Instead, the mean gap between your actual WA and what the borrowed
            library alone predicts for the same books, shrunk by <span className="font-mono">n / (n + 4)</span>, is
            added to every prediction: currently <span className="font-mono">{f2(cs.ownLevel.offset)}</span> from{" "}
            <span className="font-mono">{cs.ownLevel.n_books}</span> book{cs.ownLevel.n_books === 1 ? "" : "s"}. It is taken
            out of your ratings before they train the author and genre corrections, so it is never counted twice, and
            it is carried by the component scores like the term below.
          </Body>
        </>
      )}

      {/* ── Cold-start length term ── */}
      <SectionHeader id="cold-start">The cold-start length term</SectionHeader>
      <Lede>
        One more repair, for the hardest case — a book by an author you&rsquo;ve{" "}
        <strong>never read</strong>. With no same-author history the correction leans on the
        genre and global picture, and there it is blind to something that matters:{" "}
        <strong>length</strong>.
      </Lede>
      <Body>
        On held-out residuals, long books are systematically under-predicted in that no-analog case — a genre average
        knows nothing about how a reader responds to a 900-page epic. A single linear term repairs it: a slope on
        centered log word count, applied only on the cold slice. The adjustment is carried by the component
        scores, not added beside them: every weighted component moves by one common amount{" "}
        <span className="font-mono">d</span> (held inside 0–10), chosen so the components roll up to the adjusted
        WA. The predicted WA is therefore always the roll-up of the predicted components.
      </Body>
      <TeXBlock>{`\\mathrm{WA}\\big(c + d\\big) \\;=\\; \\widehat{\\mathrm{WA}} \\;+\\; \\beta\\,\\big(\\operatorname{clip}(\\log_{10}\\text{words}) - \\mu\\big), \\qquad n_a = 0`}</TeXBlock>
      <Body>
        {cs.fitted && cs.slope != null && (
          <>
            Yours is <strong>fit on your own leave-one-out residuals</strong> ({cs.nFit} rated books): a slope of{" "}
            <span className="font-mono">{f2(cs.slope)}</span>{" "}WA per 10× word count, pivoting around a{" "}
            <span className="font-mono">{(cs.center ?? 0).toLocaleString()}</span>-word book. It refits automatically
            as your library grows.
            {cs.range && (
              <>
                {" "}It never extrapolates: a book shorter than{" "}
                <span className="font-mono">{cs.range[0].toLocaleString()}</span> or longer than{" "}
                <span className="font-mono">{cs.range[1].toLocaleString()}</span> words (the range it was fit on) is
                treated as that length.
              </>
            )}
          </>
        )}
        {cs.preference && cs.slope != null && (
          <>
            Your library is below the <span className="font-mono">{cs.minFit}</span>-book fit threshold, so the slope
            currently comes from your <strong>onboarding length preference</strong>:{" "}
            <span className="font-mono">{f2(cs.slope)}</span>{" "}WA per 10× word count, pivoting around a{" "}
            <span className="font-mono">{(cs.center ?? 0).toLocaleString()}</span>-word typical novel. Once you cross
            the threshold it is refit on your own leave-one-out residuals.
          </>
        )}
        {cs.off && (
          <>
            For your library the term is currently <strong>off</strong> — it is fit on your own leave-one-out residuals
            once you have at least <span className="font-mono">{cs.minFit}</span>{" "}rated books with word counts (or
            earlier, from a stated length preference during onboarding).
          </>
        )}
        {cs.authorPrior && (
          <>
            {" "}Independently, your stated favorite authors (and close analogs) carry a positive prior on this same
            cold slice — fading per author the moment you rate one of their books.
          </>
        )}
        {cs.genrePrior && (
          <>
            {" "}Your stated favorite genres carry a parallel prior on the analogous no-same-genre-analog slice
            (same-genre count = 0), fading per genre the moment you rate a book in that genre.
          </>
        )}
      </Body>
      <Body>
        It is deliberately narrow: it fires <strong>only</strong> when {params.cold_start.applied_when}, and switches
        off the instant you rate a book by that author — the real same-author analog takes over. The term&rsquo;s design
        was validated on the walk-forward backtest below and permutation-tested, so it isn&rsquo;t a fluke of the small
        cold-start sample.
      </Body>

      {/* ── 4. Intervals ── */}
      <SectionHeader id="influence">Reviews vs. your taste: the split</SectionHeader>
      <Lede>
        Write each served prediction as the research vector&rsquo;s own WA plus everything your taste adds:{" "}
        <TeX>{`\\mathrm{WA}_{\\text{served}} = \\mathrm{WA}_{\\text{reviews}} + \\Delta_{\\text{taste}}`}</TeX>. The
        share of the spread of served predictions each part carries is its covariance with the served WA over the
        served WA&rsquo;s variance — the two shares sum to 100%.
      </Lede>
      <InfluenceTechnical resp={influence} />

      <SectionHeader id="intervals">Prediction intervals, done honestly (conformal)</SectionHeader>
      <Lede>
        A point estimate without an error bar is a guess wearing a lab coat. The Ledger serves a{" "}
        <strong>{pct1(interval.nominal)} conformal band</strong>{" "}— a distribution-free interval built from the
        engine&rsquo;s own held-out errors, not from an assumed bell curve.
      </Lede>
      <Body>
        A textbook <TeX>{`\\pm z\\,\\sigma`}</TeX> band assumes the residuals are Gaussian, equal-variance, and that{" "}
        <TeX>{`\\sigma`}</TeX> actually measures <em>prediction</em> error. None of that holds here. Conformal
        prediction sidesteps all three: collect the absolute residuals the engine makes on held-out books, and read the
        interval half-width straight off their empirical quantile.
      </Body>
      <TeXBlock>{`\\hat q \\;=\\; \\operatorname{Quantile}_{\\,${wt(interval.nominal)}}\\big(\\{\\,|r_i| : i \\in \\text{held-out}\\,\\}\\big), \\qquad \\widehat{\\mathrm{WA}} \\pm \\hat q`}</TeXBlock>
      <Body>
        Under exchangeability this guarantees ~{pct1(interval.nominal)} marginal coverage with no distributional
        assumptions. The one refinement: residuals are <strong>bucketed by data density</strong>{" "}— how many same-author
        analogs <em>your</em>{" "}library holds for the book being predicted — so a book on the frontier of your taste
        gets a wider, honest band instead of a falsely tight one. Thin buckets (&lt; {interval.min_bucket_n} residuals)
        borrow their nearest richer neighbour. The residual table itself is calibrated once, on the reference
        library&rsquo;s held-out errors; the bucket applied to each prediction is chosen by your own analog count.
      </Body>
      <BucketTable params={params} />
      <p className="text-xs mt-2" style={{ color: "var(--color-muted)" }}>
        Half-widths in WA points, from the served residual table. The band widens as the same-author pool thins —
        {interval.buckets.some((b) => b.pooled) && " pooled buckets borrow a neighbour to stay stable — "}
        so frontier books are never over-confident.
      </p>

      {served?.measured != null && (
        <Callout tone="sage">
          Measured on {served.n} held-out books in the walk-forward backtest, the served band covers{" "}
          <strong>{pct1(served.measured)}</strong> against its {pct1(served.nominal)} claim — essentially on target.
          Keeping the honest {pct1(interval.nominal)} level (rather than re-inflating to a nominal 90%) is a deliberate
          choice. Your own coverage on your books lives on the{" "}
          <Link href="/track-record" className="underline" style={{ color: "var(--color-sage)" }}>Track Record</Link>.
        </Callout>
      )}

      {/* ── 5. Validation ── */}
      <SectionHeader id="validation">Validation: walk-forward, not leave-one-out</SectionHeader>
      <Lede>
        An accuracy number is only honest if it never saw the answer. Leave-one-out cross-validation trains on every{" "}
        <em>other</em> book — including ones read years later — so it quietly launders future taste into a past
        prediction. Walk-forward refuses that.
      </Lede>
      <Body>
        The backtest replays the reference library&rsquo;s reading history in order. For each book it predicts what the
        engine <em>would have said the day it was started</em>, training only on the books read before it. It&rsquo;s
        the &ldquo;what was knowable then&rdquo; accuracy — the honest baseline any future engine change must beat.
      </Body>
      {validation ? (
        <>
          {validation.provenance.stale && (
            // The residual table has reported its own staleness since it shipped
            // (a served interval carries `stale`); this artifact never did, so a
            // backtest could present itself as the engine's current accuracy
            // indefinitely after the engine moved. Say so rather than quietly
            // serving the old figure.
            <Callout>
              <strong>These figures are from an earlier engine.</strong>{" "}The backtest was generated on{" "}
              {validation.provenance.backtest_generated_at.slice(0, 10)} against engine{" "}
              <code>{validation.provenance.engine_hash?.slice(7, 15)}</code>; the engine now hashes{" "}
              <code>{validation.provenance.current_engine_hash?.slice(7, 15)}</code>. Re-running{" "}
              <code>walkforward.py</code>{" "}refreshes them — it is zero-spend (cache-only) and deterministic.
            </Callout>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-4">
            <OrderedCards>
              <OptionalCard id="honest">
                <Stat label="Honest MAE" value={f2(validation.headline.honest_wa_mae)} note="corrected, no leakage" />
              </OptionalCard>
              <OptionalCard id="raw">
                <Stat label="Raw MAE" value={f2(validation.headline.raw_wa_mae)} note="research only" />
              </OptionalCard>
              <OptionalCard id="baseline">
                <Stat label="Naïve baseline" value={f2(validation.headline.naive_wa_mae)} note="predict the mean" />
              </OptionalCard>
              <OptionalCard id="books">
                <Stat label="Books tested" value={String(validation.headline.n_folds)} note={`burn-in ${validation.headline.burn_in}`} />
              </OptionalCard>
            </OrderedCards>
          </div>
          <Body>
            The honest, chronological error is <strong>{f2(validation.headline.honest_wa_mae)}</strong> WA points across{" "}
            {validation.headline.n_folds} reference-library books — comfortably better than research-alone (
            {f2(validation.headline.raw_wa_mae)}) and than guessing the library mean ({f2(validation.headline.naive_wa_mae)}).
            For <em>your own</em>{" "}predicted-vs-actual — every book you&rsquo;ve read, in order, with the score the engine
            served you next to what you gave — see the{" "}
            <Link href="/track-record" className="underline" style={{ color: "var(--color-sage)" }}>Track Record</Link>.
          </Body>
        </>
      ) : (
        <Callout>
          The walk-forward artifacts haven&rsquo;t been generated yet, so the reference-library baselines aren&rsquo;t
          available here. Your own{" "}
          <Link href="/track-record" className="underline" style={{ color: "var(--color-sage)" }}>Track Record</Link>{" "}
          renders from your prediction log independently.
        </Callout>
      )}

      <p className="text-xs mt-10 pt-4 border-t leading-relaxed" style={{ color: "var(--color-faint)", borderColor: "var(--color-rule)" }}>
        Every number on this page — the {schema.n_components} components and your weights, the shrinkage constants{" "}
        (<TeX>{`K_{\\text{author}} = ${wt(ka)}`}</TeX>, <TeX>{`K_{\\text{genre}} = ${wt(kg)}`}</TeX>), the{" "}
        {pct1(interval.nominal)} interval level, your cold-start term, the models — is read live from your engine via{" "}
        <span className="font-mono">/api/engine-parameters</span>. The walk-forward validation numbers come from{" "}
        <span className="font-mono">/api/engine-validation</span>; the reviews-vs-taste split from{" "}
        <span className="font-mono">/api/influence-split</span>; your personal predicted-vs-actual is on the{" "}
        <Link href="/track-record" className="underline" style={{ color: "var(--color-sage)" }}>Track Record</Link>{" "}
        page. The prose is written by hand; the numbers are not.
      </p>
    </>
  );
}

/* ── page ───────────────────────────────────────────────────────────────── */
export default function MethodologyClient({
  params,
  validation,
  influence: influenceInitial,
}: {
  params: EngineParameters;
  validation: EngineValidation | null;
  influence: InfluenceSplitResponse | null;
}) {
  const [view, setView] = useState<View>("simple");
  const influence = useInfluenceSplit(influenceInitial);
  const { schema } = params;

  return (
    <div className="max-w-3xl mx-auto">
      <h1 className="font-display text-3xl font-bold leading-tight mb-1" style={{ color: "var(--color-ink)" }}>
        How the Engine Works
      </h1>
      <p className="text-sm mb-6 leading-relaxed" style={{ color: "var(--color-muted)" }}>
        How the Ledger predicts a book&rsquo;s score before it&rsquo;s read — the {schema.n_components}-component
        weighted schema, the shrinkage that keeps thin samples honest, the conformal prediction interval, and the
        walk-forward validation that grades it all. Two tellings of the same engine: pick your depth. The concepts are
        stable; every <em>number</em>{" "}is read live from your engine, so this page can&rsquo;t drift out of sync with
        the code that runs.
      </p>

      <ViewTabs active={view} onChange={setView} />

      {view === "simple" ? (
        <SimpleView params={params} validation={validation} influence={influence} />
      ) : (
        <TechnicalView params={params} validation={validation} influence={influence} />
      )}
    </div>
  );
}
