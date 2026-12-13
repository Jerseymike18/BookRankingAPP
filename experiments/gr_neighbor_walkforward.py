#!/usr/bin/env python3
"""
gr_neighbor_walkforward.py — the SHIP test for taste-matched Goodreads reviewers
(feasibility: gr_neighbor_feasibility.py). Strictly past-only.

For each walk-forward fold (time / author / series, walkforward.run_folds):
  1. neighbours — anonymous UCSD-2017 users who rated the target AND ≥ MIN_OVERLAP
     of the fold's PAST pool books; similarity = Pearson r of their stars vs the
     reader's WA on those past books only; keep r ≥ MIN_SIM, top TOP_K
  2. neighbour score — similarity-weighted mean of their stars on the target,
     each centred on that user's own mean over the same past books
  3. correction — pred = hyb + β·(score − mean past score), β fitted by OLS on the
     EARLIER folds' (score, actual − hyb) pairs; identity until WARMUP scored folds
     exist, and for any fold with no neighbour score

Also reported: β as a 0–1 shrink grid chosen nested ("shrunk"), a guard against an
unstable early slope. Ship gate: ΔMAE CI vs the live hybrid entirely below 0 on
the time split, no significant loss on the holdouts. Zero API. Data in the
gitignored external/ folder; writes only validation/gr_neighbor_walkforward.md
(aggregates).
"""
import csv
import math
import os
import sys
from collections import defaultdict

import numpy as np
from scipy import stats

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import source_agreement as sa_exp          # noqa: E402  (bootstrap + harness)

wf = sa_exp.wf
DATA = os.path.join(ROOT, "external", "goodreads_ucsd")
OUT = os.path.join(ROOT, "validation", "gr_neighbor_walkforward.md")
MIN_OVERLAP = 10
MIN_SIM = 0.3
TOP_K = 50
WARMUP = 20
SHRINK = [round(x, 1) for x in np.arange(0, 1.01, 0.1)]


def load_ratings(titles):
    by_user, by_book = defaultdict(dict), defaultdict(dict)
    with open(os.path.join(DATA, "library_ratings.csv")) as f:
        for row in csv.DictReader(f):
            if row["title"] in titles:
                by_user[row["user_id"]][row["title"]] = int(row["rating"])
    by_user = {u: r for u, r in by_user.items() if len(r) >= MIN_OVERLAP + 1}
    for u, r in by_user.items():
        for t, s in r.items():
            by_book[t][u] = s
    return by_user, by_book


def pearson(x, y):
    n = len(x)
    mx, my = sum(x) / n, sum(y) / n
    sxy = sum((a - mx) * (b - my) for a, b in zip(x, y))
    sxx = sum((a - mx) ** 2 for a in x)
    syy = sum((b - my) ** 2 for b in y)
    return sxy / math.sqrt(sxx * syy) if sxx > 0 and syy > 0 else None


def neighbour_score(target, pool, wa, by_user, by_book):
    pool = set(pool)
    cand = []
    for u, s_t in by_book.get(target, {}).items():
        r = by_user[u]
        common = [t for t in r if t in pool]
        if len(common) < MIN_OVERLAP:
            continue
        x = [r[t] for t in common]
        sim = pearson(x, [wa[t] for t in common])
        if sim is not None and sim >= MIN_SIM:
            cand.append((sim, s_t - sum(x) / len(x)))
    if len(cand) < 3:
        return None, 0
    cand.sort(reverse=True)
    cand = cand[:TOP_K]
    w = sum(c[0] for c in cand)
    return sum(c[0] * c[1] for c in cand) / w, len(cand)


def run_split(split, books, gw, gcw, cache, order, hyb, wa, by_user, by_book):
    folds, _ = wf.run_folds(books, gw, gcw, cache, order, wf.BURN_IN_DEFAULT,
                            split_mode=split, hybrid_targets=hyb)
    idx_of = {e["title"]: i for i, e in enumerate(order)}
    act, base, score, nn = [], [], [], []
    for f in folds:
        t = f["title"]
        s, n = neighbour_score(t, wf._pool_titles(order, idx_of[t], split), wa, by_user, by_book)
        act.append(f["actual_wa"])
        base.append(f["variants"]["hybrid"]["wa"])
        score.append(np.nan if s is None else s)
        nn.append(n)
    act, base, score = np.array(act), np.array(base), np.array(score)

    full, betas = base.copy(), []
    shr_grid = {a: base.copy() for a in SHRINK}
    for k in range(len(folds)):
        m = ~np.isnan(score[:k])
        if m.sum() < WARMUP or np.isnan(score[k]):
            betas.append(0.0)
            continue
        x, y = score[:k][m], (act[:k] - base[:k])[m]
        b = float(np.dot(x - x.mean(), y) / np.dot(x - x.mean(), x - x.mean()))
        betas.append(b)
        adj = b * (score[k] - x.mean())
        full[k] = base[k] + adj
        for a in SHRINK:
            shr_grid[a][k] = base[k] + a * adj
    shrunk, chosen = base.copy(), []
    for k in range(len(folds)):
        a = 0.0 if k < WARMUP else min(
            SHRINK, key=lambda z: (np.mean(np.abs(shr_grid[z][:k] - act[:k])), z))
        chosen.append(a)
        shrunk[k] = shr_grid[a][k]
    return act, base, score, nn, full, shrunk, betas, chosen


def main():
    wf._install_no_api_guard()
    books, gw, gcw, cache, hyb = wf._load_inputs()
    wa = {b["Book"]: float(b["WA"]) for _, b in books.iterrows()}
    order, _ = wf.build_order(books)
    by_user, by_book = load_ratings(set(wa))

    L = ["# Taste-matched reviewers — walk-forward ship test (UCSD Goodreads 2017)", "",
         f"Strictly past-only: neighbours are matched on the fold's past pool books only (≥ {MIN_OVERLAP} "
         f"in common, r ≥ {MIN_SIM}, top {TOP_K}); the correction slope β is fitted on earlier folds only "
         f"(identity until {WARMUP} scored folds). Baseline = the LIVE hybrid walk-forward. Paired bootstrap "
         f"({sa_exp.B}); **ship needs Δ CI entirely below 0 on time** and no significant loss on the "
         "holdouts. Zero API. Aggregates only; the dataset is not committed.", ""]
    verdict = {}
    for split in wf.SPLIT_MODES:
        act, base, score, nn, full, shrunk, betas, chosen = run_split(
            split, books, gw, gcw, cache, order, hyb, wa, by_user, by_book)
        has = ~np.isnan(score)
        L += [f"## Split: {split}  (n={len(act)})", "",
              f"Folds with a neighbour score: **{has.sum()} / {len(act)}** (median "
              f"{int(np.median([n for n in nn if n])) if any(nn) else 0} neighbours).", "",
              "| variant | WA MAE | Δ vs hybrid [95% CI] | Spearman ρ | last tuning |",
              "| --- | --- | --- | --- | --- |",
              f"| hybrid (live) | {np.abs(base-act).mean():.3f} | — | {stats.spearmanr(base, act)[0]:.3f} | — |"]
        for name, p, tune in (("+ reviewers (nested β)", full, f"β={betas[-1]:+.3f}"),
                              ("+ reviewers (nested β, shrunk)", shrunk, f"shrink={chosen[-1]}")):
            d, lo, hi = sa_exp.boot(p, base, act)
            star = " ⭐" if hi < 0 else (" ❌ worse" if lo > 0 else "")
            L.append(f"| {name} | {np.abs(p-act).mean():.3f} | {d:+.3f} [{lo:+.3f}, {hi:+.3f}]{star} | "
                     f"{stats.spearmanr(p, act)[0]:.3f} | {tune} |")
            verdict[(split, name)] = (d, lo, hi)
        if has.sum() >= 10:
            res = act[has] - base[has]
            rho = stats.spearmanr(score[has], res)
            sub_b = np.abs(base[has] - act[has]).mean()
            sub_f = np.abs(full[has] - act[has]).mean()
            L += ["", f"Past-only neighbour score vs what the engine misses (actual − pred): "
                      f"Spearman **{rho[0]:+.3f}** (p={rho[1]:.3f}, n={has.sum()}). On the scored folds "
                      f"only: hybrid MAE {sub_b:.3f} → {sub_f:.3f}."]
        L.append("")
        print(f"[{split}] done", file=sys.stderr)

    keys = ("+ reviewers (nested β)", "+ reviewers (nested β, shrunk)")
    ship = any(verdict[("time", k)][2] < 0 for k in keys)
    L += ["## Verdict", "",
          ("**GO candidate** — a nested variant beats the live hybrid on time with a CI below 0; "
           "check the holdouts above." if ship else
           "**NO-GO** — no nested variant beats the live hybrid with a CI below 0 on the time split."), ""]
    open(OUT, "w").write("\n".join(L))
    print("\n".join(L))


if __name__ == "__main__":
    main()
