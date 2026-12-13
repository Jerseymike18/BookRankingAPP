#!/usr/bin/env python3
"""
obscurity_weight.py — should the online (research) signal count for less, or be
corrected, when a book is obscure? (owner question, 2026-12-13)

Popularity = log10(Open Library reading-log count + 1), from
validation/openlibrary_popularity.json (experiments/fetch_ol_popularity.py; free,
no Anthropic spend). Counts are today's, not as of the read — a small leak noted in
the report.

  baseline     the LIVE hybrid walk-forward prediction
  reliability  pred = hyb + α·s·(prior − hyb): s rises from 0 at the pool's median
               popularity to 1 at its 10th percentile, `prior` is the reader's own
               taste-only estimate (as in source_agreement.py); α nested
  bias         pred = hyb + β·(pop − pool mean): β fitted by OLS on the PAST folds'
               out-of-sample residuals (actual − hyb), popularity clipped to the
               fitted range — a learned "reviews of obscure books run high/low for
               you" correction

Nested and past-only throughout (WARMUP folds of identity first). Ship gate as in
source_agreement.py: ΔMAE CI vs the hybrid entirely below 0 on the time split and
no significant loss on the holdouts. Zero Anthropic API. Writes only
validation/obscurity_weight.md.
"""
import json
import os
import sys

import numpy as np
from scipy import stats

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import source_agreement as sa_exp          # noqa: E402  (fold builder, prior, bootstrap)

wf, rp, LIVE = sa_exp.wf, sa_exp.rp, sa_exp.LIVE
ROOT = sa_exp.ROOT
POP_FILE = os.path.join(ROOT, "validation", "openlibrary_popularity.json")
OUT = os.path.join(ROOT, "validation", "obscurity_weight.md")
ALPHAS, WARMUP = sa_exp.ALPHAS, sa_exp.WARMUP


def popularity():
    raw = json.load(open(POP_FILE))
    return {t: float(np.log10((v or {}).get("readinglog_count", 0) + 1)) for t, v in raw.items() if v}


def reliability(rows, pop, order, books, split):
    idx_of = {e["title"]: i for i, e in enumerate(order)}
    s = []
    for r in rows:
        pool = [pop[t] for t in wf._pool_titles(order, idx_of[r["title"]], split) if t in pop]
        p = pop.get(r["title"])
        if p is None or len(pool) < 5:
            s.append(0.0)
            continue
        hi, lo = np.percentile(pool, 50), np.percentile(pool, 10)
        s.append(float(min(1, max(0, (hi - p) / (hi - lo)))) if hi > lo else 0.0)
    act = np.array([r["actual"] for r in rows])
    grid = {a: np.array([r["hyb"] + a * si * (r["prior_wa"] - r["hyb"]) for r, si in zip(rows, s)])
            for a in ALPHAS}
    out, chosen = [], []
    for k in range(len(rows)):
        a = 0.0 if k < WARMUP else min(
            ALPHAS, key=lambda x: (np.mean(np.abs(grid[x][:k] - act[:k])), x))
        chosen.append(a)
        out.append(grid[a][k])
    return np.array(out), chosen, {a: float(np.mean(np.abs(grid[a] - act))) for a in ALPHAS}


def bias(rows, pop):
    act = np.array([r["actual"] for r in rows])
    hyb = np.array([r["hyb"] for r in rows])
    p = np.array([pop.get(r["title"], np.nan) for r in rows])
    out, betas = hyb.copy(), []
    for k in range(len(rows)):
        m = ~np.isnan(p[:k])
        if k < WARMUP or m.sum() < WARMUP or np.isnan(p[k]):
            betas.append(0.0)
            continue
        x, y = p[:k][m], (act[:k] - hyb[:k])[m]
        b = float(np.polyfit(x - x.mean(), y, 1)[0])
        betas.append(b)
        out[k] = hyb[k] + b * (min(max(p[k], x.min()), x.max()) - x.mean())
    return out, betas


def main():
    wf._install_no_api_guard()
    books, gw, gcw, cache, hyb = wf._load_inputs()
    sa_exp.GW, sa_exp.GCW = gw, gcw
    web = json.load(open(os.path.join(ROOT, wf.GROUNDED_CACHE)))
    dis = sa_exp.disagreement(cache, web)
    order, _ = wf.build_order(books)
    pop = popularity()

    L = ["# Obscurity as a reliability weight or a bias term (owner question, 2026-12-13)", "",
         "Popularity = log10(Open Library reading-log count + 1) for "
         f"{len(pop)} rated books (counts are today's — a small leak). Baseline = the LIVE hybrid "
         f"walk-forward. Every tuning is nested on past folds (identity for the first {WARMUP}). "
         f"Paired bootstrap ({sa_exp.B}); **ship needs Δ CI entirely below 0 on time** and no significant "
         "loss on the holdouts. Zero Anthropic API.", ""]
    verdict = {}
    for split in wf.SPLIT_MODES:
        rows = sa_exp.build_rows(split, books, gw, gcw, cache, order, hyb, dis)
        act = np.array([r["actual"] for r in rows])
        base = np.array([r["hyb"] for r in rows])
        online = np.array([r["online"] for r in rows]) if "online" in rows[0] else None
        rel, chosen, fixed = reliability(rows, pop, order, books, split)
        bia, betas = bias(rows, pop)
        L += [f"## Split: {split}  (n={len(rows)})", "",
              "| variant | WA MAE | Δ vs hybrid [95% CI] | Spearman ρ | last tuning |",
              "| --- | --- | --- | --- | --- |",
              f"| hybrid (live) | {np.abs(base-act).mean():.3f} | — | {stats.spearmanr(base, act)[0]:.3f} | — |"]
        for name, p, tune in (("reliability (nested α)", rel, f"α={chosen[-1]}"),
                              ("bias (nested β)", bia, f"β={betas[-1]:+.3f}/decade")):
            d, lo, hi = sa_exp.boot(p, base, act)
            star = " ⭐" if hi < 0 else (" ❌ worse" if lo > 0 else "")
            L.append(f"| {name} | {np.abs(p-act).mean():.3f} | {d:+.3f} [{lo:+.3f}, {hi:+.3f}]{star} | "
                     f"{stats.spearmanr(p, act)[0]:.3f} | {tune} |")
            verdict[(split, name)] = (d, lo, hi)
        L += ["", "In-sample reference — reliability at fixed α (NOT a ship number): " +
              ", ".join(f"{a}: {fixed[a]:.3f}" for a in ALPHAS), ""]
        # Diagnostic: does obscurity predict the hybrid's error, or its sign?
        have = [(pop[r["title"]], r["actual"] - r["hyb"], abs(r["actual"] - r["hyb"]),
                 abs(r["prior_wa"] - r["actual"])) for r in rows if r["title"] in pop]
        dd = np.array(have)
        t = np.percentile(dd[:, 0], [33.3, 66.7])
        lab = np.digitize(dd[:, 0], t)
        L += ["Hybrid error by popularity tercile:", "",
              "| tercile | n | median reading-log count | hybrid MAE | mean (actual − pred) | taste-prior MAE |",
              "| --- | --- | --- | --- | --- | --- |"]
        for k, name in enumerate(["obscure", "middle", "popular"]):
            m = lab == k
            L.append(f"| {name} | {m.sum()} | {10 ** np.median(dd[m, 0]) - 1:.0f} | {dd[m, 2].mean():.3f} | "
                     f"{dd[m, 1].mean():+.3f} | {dd[m, 3].mean():.3f} |")
        r1, p1 = stats.spearmanr(dd[:, 0], dd[:, 2])
        r2, p2 = stats.spearmanr(dd[:, 0], dd[:, 1])
        L += ["", f"Spearman(popularity, |error|) = {r1:+.3f} (p={p1:.3f}) · "
                  f"Spearman(popularity, actual − pred) = {r2:+.3f} (p={p2:.3f})", ""]
        print(f"[{split}] done, n={len(rows)}")

    ship = any(verdict[("time", v)][2] < 0 for v in ("reliability (nested α)", "bias (nested β)"))
    L += ["## Verdict", "",
          ("**GO candidate** — a nested variant beats the live hybrid on time; check the holdouts above."
           if ship else "**NO-GO** — neither nested variant beats the live hybrid with a CI below 0 on the time split."),
          ""]
    open(OUT, "w").write("\n".join(L))
    print("\n".join(L))


if __name__ == "__main__":
    main()
