"use client";

import { OrderedCards, OptionalCard } from "@/components/PageCards";
/* Reviews vs your taste — how much of a prediction is what readers online say
 * about the book, and how much is the reader's own taste. Every figure comes
 * from /api/influence-split (influence_split.py); this file only presents it. */

import { useEffect, useState } from "react";
import Stat from "@/components/StatTile";
import { fetchInfluenceSplit } from "@/lib/api";
import type { InfluenceSplit, InfluenceSplitResponse } from "@/lib/types";

const POLL_MS = 3000;
const POLL_MAX = 20;

const pct0 = (v: number) => `${Math.round(v * 100)}%`;
const f2 = (v: number) => v.toFixed(2);
const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v).toFixed(2)}`;

/** The split once it's ready. The first measurement for a reader runs in the
 * background on the server, so a "computing" answer is polled until it lands. */
export function useInfluenceSplit(initial: InfluenceSplitResponse | null) {
  const [resp, setResp] = useState(initial);
  useEffect(() => {
    if (resp?.status !== "computing") return;
    let tries = 0;
    let cancelled = false;
    const id = window.setInterval(async () => {
      tries += 1;
      try {
        const next = await fetchInfluenceSplit();
        if (!cancelled && next.status === "ready") setResp(next);
      } catch {
        /* keep the "measuring" note; the next tick retries */
      }
      if (tries >= POLL_MAX) window.clearInterval(id);
    }, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [resp?.status]);
  return resp;
}

/** True when the two shares are a clean 0–100% split worth drawing as a bar. */
function cleanShares(s: InfluenceSplit) {
  const o = s.share_online;
  const t = s.share_taste;
  return o != null && t != null && o >= 0 && t >= 0 ? { o, t } : null;
}

function SplitBar({ online, taste }: { online: number; taste: number }) {
  return (
    <div className="my-4">
      <div
        className="flex h-3 rounded-full overflow-hidden"
        role="img"
        aria-label={`Reviews ${pct0(online)}, your taste ${pct0(taste)}`}
        style={{ background: "var(--color-rule)" }}
      >
        <div style={{ width: `${online * 100}%`, background: "var(--color-faint)" }} />
        <div style={{ width: `${taste * 100}%`, background: "var(--color-sage)" }} />
      </div>
      <div className="flex justify-between text-xs mt-1.5">
        <span style={{ color: "var(--color-muted)" }}>What reviews say · {pct0(online)}</span>
        <span style={{ color: "var(--color-sage)" }}>Your taste · {pct0(taste)}</span>
      </div>
    </div>
  );
}

function Measuring({ resp }: { resp: InfluenceSplitResponse | null }) {
  if (resp == null) return null;
  return (
    <p className="text-sm mb-3 leading-relaxed" style={{ color: "var(--color-muted)" }}>
      {resp.status === "computing"
        ? "Measuring this on your predictions now — it takes a few seconds."
        : "There aren’t enough predictions with saved research yet to measure this."}
    </p>
  );
}

/* ── plain-English version ─────────────────────────────────────────────── */
export function InfluenceSimple({ resp }: { resp: InfluenceSplitResponse | null }) {
  const s = resp?.status === "ready" ? resp.split : null;
  if (!s) return <Measuring resp={resp} />;
  const shares = cleanShares(s);
  const pt = s.passthrough;
  const biggest = [...s.layers]
    .filter((l) => l.mean_abs != null)
    .sort((a, b) => (b.mean_abs ?? 0) - (a.mean_abs ?? 0))[0];
  return (
    <>
      <p className="text-sm mb-3 leading-relaxed" style={{ color: "var(--color-ink)" }}>
        Measured on {s.n_measured} of your unread predictions: of what makes one prediction higher than
        another,{" "}
        {shares ? (
          <>
            about <strong>{pct0(shares.o)}</strong>{" "}comes from what readers online say about the book and{" "}
            <strong>{pct0(shares.t)}</strong>{" "}from your own taste.
          </>
        ) : (
          <>the reviews and your taste pull in different directions, so there&rsquo;s no clean split.</>
        )}
      </p>
      {shares && <SplitBar online={shares.o} taste={shares.t} />}
      <p className="text-sm mb-3 leading-relaxed" style={{ color: "var(--color-ink)" }}>
        {s.taste_mean_abs != null && (
          <>
            On average your taste moves a prediction <strong>{f2(s.taste_mean_abs)}</strong>{" "}points away from what
            the reviews alone would give
            {biggest ? <>, most of it through the {biggest.label.toLowerCase()} adjustment</> : null}.{" "}
          </>
        )}
        {pt.known_author != null && pt.new_author != null && (
          <>
            The reviews still steer: if a book&rsquo;s reviews got better, about{" "}
            <strong>{pct0(pt.known_author)}</strong>{" "}of that rise reaches the prediction for an author you&rsquo;ve
            read, and <strong>{pct0(pt.new_author)}</strong>{" "}for one you haven&rsquo;t — there, what you usually give
            the genre pulls it back a little.
          </>
        )}
      </p>
    </>
  );
}

/* ── technical version ─────────────────────────────────────────────────── */
export function InfluenceTechnical({ resp }: { resp: InfluenceSplitResponse | null }) {
  const s = resp?.status === "ready" ? resp.split : null;
  if (!s) return <Measuring resp={resp} />;
  const shares = cleanShares(s);
  const pt = s.passthrough;
  return (
    <>
      {shares && <SplitBar online={shares.o} taste={shares.t} />}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-4">
        <OrderedCards>
          <OptionalCard id="reviews">
            <Stat label="Reviews share" value={s.share_online != null ? pct0(s.share_online) : "—"} note="of the spread" />
          </OptionalCard>
          <OptionalCard id="taste">
            <Stat label="Taste share" value={s.share_taste != null ? pct0(s.share_taste) : "—"} note="of the spread" />
          </OptionalCard>
          <OptionalCard id="move">
            <Stat label="Avg taste move" value={s.taste_mean_abs != null ? f2(s.taste_mean_abs) : "—"} note="WA points" />
          </OptionalCard>
          <OptionalCard id="spread">
            <Stat
              label="Spread"
              value={s.sd_online != null && s.sd_final != null ? `${f2(s.sd_online)}→${f2(s.sd_final)}` : "—"}
              note="SD, reviews → served"
            />
          </OptionalCard>
        </OrderedCards>
      </div>
      <OptionalCard id="layers">
        <div
          className="rounded-xl overflow-hidden text-sm"
          style={{ boxShadow: "var(--shadow-card)", background: "var(--color-surface)" }}
        >
          <table className="w-full">
            <thead>
              <tr style={{ borderBottom: "1px solid var(--color-rule)" }}>
                {["Layer", "Avg move", "Avg size"].map((h, i) => (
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
              {s.layers.map((l) => (
                <tr key={l.key} style={{ borderTop: "1px solid var(--color-rule)" }}>
                  <td className="px-3 py-1.5" style={{ color: "var(--color-ink)" }}>{l.label}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums font-mono" style={{ color: "var(--color-muted)" }}>
                    {l.mean != null ? signed(l.mean) : "—"}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums font-mono" style={{ color: "var(--color-ink)" }}>
                    {l.mean_abs != null ? f2(l.mean_abs) : "—"}
                  </td>
                </tr>
              ))}
              <tr style={{ borderTop: "1px solid var(--color-rule)" }}>
                <td className="px-3 py-1.5 font-semibold" style={{ color: "var(--color-ink)" }}>All taste layers</td>
                <td className="px-3 py-1.5 text-right tabular-nums font-mono" style={{ color: "var(--color-muted)" }}>
                  {s.taste_mean != null ? signed(s.taste_mean) : "—"}
                </td>
                <td className="px-3 py-1.5 text-right tabular-nums font-mono font-semibold" style={{ color: "var(--color-ink)" }}>
                  {s.taste_mean_abs != null ? f2(s.taste_mean_abs) : "—"}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </OptionalCard>
      <p className="text-sm mt-3 mb-3 leading-relaxed" style={{ color: "var(--color-ink)" }}>
        The layers telescope: their moves sum exactly to served − reviews for every book.
        {s.author_layer_known_mean_abs != null && s.n_known_author > 0 && (
          <>
            {" "}The author layer looks small on average because most unread books are by new authors; across the{" "}
            {s.n_known_author}{" "}by authors you&rsquo;ve read it averages{" "}
            <strong>{f2(s.author_layer_known_mean_abs)}</strong>.
          </>
        )}
      </p>
      {pt.known_author != null && pt.new_author != null && (
        <p className="text-sm mb-3 leading-relaxed" style={{ color: "var(--color-ink)" }}>
          <strong>Pass-through.</strong>{" "}Raising every research score by {pt.bump} and re-running the served path,
          the share of the online-WA change that reaches the prediction (median) is{" "}
          <strong>{f2(pt.known_author)}</strong>{" "}for a known author (n={pt.n_known_author}) — the author layer is a
          slope-1 offset — and <strong>{f2(pt.new_author)}</strong>{" "}for a new author (n={pt.n_new_author}), where the
          genre line&rsquo;s slope below 1 compresses it.
        </p>
      )}
      <p className="text-xs leading-relaxed" style={{ color: "var(--color-faint)" }}>
        Measured on {s.n_measured} of {s.n_cached} unread predictions with saved research (
        {s.n_predictions}{" "}in all), evenly spaced by title. Reviews = the raw research vector rolled up with your
        weights; taste = everything the served path adds after it. Read-only and cache-only.
      </p>
    </>
  );
}
