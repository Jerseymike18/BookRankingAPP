#!/usr/bin/env python3
"""
source_agreement.py — does trusting the reviews LESS when the two research
sources disagree improve predictions? (owner question, 2026-12-13)

The served research vector is the per-component hybrid (memory + web-grounded
overrides). Both sources are cached for every rated book, so their disagreement
|memory − web| is known BEFORE a book is read — it's a legitimate, leak-free
reliability signal. A LOO glance showed books whose sources agree predict far
better (WA MAE 0.37 vs ~0.6). This tests whether that can be turned into a better
prediction, honestly:

  baseline  the LIVE hybrid walk-forward prediction (walkforward.run_folds)
  wa_shrink  pred = hyb + α·s·(prior − hyb) on the WA, where s∈[0,1] rises with the
             book's mean source disagreement and `prior` is the reader's own
             taste-only estimate (author mean shrunk to genre mean shrunk to the
             pool mean, rolled up with the genre's weights)
  comp_shrink  the same per component: each component is pulled toward the
             reader's own prior for that component by α·s_c, where s_c uses that
             component's own disagreement; then rolled up

Everything is past-only: the prior and the disagreement scale come from the fold's
own training pool, and α is chosen NESTED — at fold k, the α (grid 0..1) with the
lowest MAE over folds 1..k−1 (α=0 until WARMUP folds exist). A fixed-α table is
printed as an in-sample reference only.

Ship gate: the nested variant's paired-bootstrap ΔMAE CI vs the hybrid lies
entirely below 0 on the time split, and is not significantly worse on the
author/series holdouts. Zero API (walkforward's no-API guard). Writes only
validation/source_agreement.md.
"""
import json
import os
import random
import sys

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.chdir(ROOT)
os.environ.setdefault("DB_BACKEND", "sqlite")

import walkforward as wf
import research_layer as rl
import research_predict as rp
from scipy import stats

LIVE = wf.LIVE
WB = wf.WB
BURN = wf.BURN_IN_DEFAULT
ALPHAS = [round(a, 1) for a in np.arange(0, 1.01, 0.1)]
WARMUP = 20
K_GENRE, K_AUTHOR = 6.0, 1.0       # prior shrinkage (mirrors the engine's genre K)
Q_LO, Q_HI = 50, 90                # disagreement scale: s=0 at pool median, 1 at p90
B = 4000
OUT = os.path.join(ROOT, "validation", "source_agreement.md")


def disagreement(mem, web):
    """{title: {comp: |mem−web|}} for books with both full vectors."""
    out = {}
    for t, e in mem.items():
        w = rl.cache_lookup(web, t)
        ms = (e or {}).get("scores") or {}
        ws = (w or {}).get("scores") or {}
        if all(c in ms and c in ws for c in LIVE):
            out[t] = {c: abs(float(ms[c]) - float(ws[c])) for c in LIVE}
    return out


def mean_dis(d, genre, gw):
    comps = [c for c in LIVE if c not in WB or rp.worldbuilding_applies(genre, gw)]
    return float(np.mean([d[c] for c in comps]))


def scale(x, lo, hi):
    if x is None or not np.isfinite(x) or hi <= lo:
        return 0.0
    return float(min(1.0, max(0.0, (x - lo) / (hi - lo))))


def prior_components(pool, author, genre, gw):
    """The reader's taste-only component estimate from the past-only pool."""
    out = {}
    for c in LIVE:
        p = pool
        if c in WB:
            if not rp.worldbuilding_applies(genre, gw):
                out[c] = 0.0
                continue
            p = pool[pool[c] > 0]
        allm = float(p[c].mean())
        g = p[p["Genre"] == genre][c]
        gm = (len(g) * g.mean() + K_GENRE * allm) / (len(g) + K_GENRE) if len(g) else allm
        a = p[p["Author"] == author][c]
        out[c] = float((len(a) * a.mean() + K_AUTHOR * gm) / (len(a) + K_AUTHOR)) if len(a) else float(gm)
    return out


def build_rows(split, books, gw, gcw, cache, order, hyb_targets, dis):
    folds, _ = wf.run_folds(books, gw, gcw, cache, order, BURN, split_mode=split,
                            hybrid_targets=hyb_targets)
    idx_of = {e["title"]: i for i, e in enumerate(order)}
    rows = []
    for f in folds:
        t, genre, author = f["title"], f["genre"], f["author"]
        h = f["variants"]["hybrid"]
        pool = books[books["Book"].isin(wf._pool_titles(order, idx_of[t], split))]
        prior = prior_components(pool, author, genre, gw)
        pool_d = [dis[p] for p in pool["Book"] if p in dis]
        d = dis.get(t)
        if d is not None and len(pool_d) >= 5:
            md = [mean_dis(x, genre, gw) for x in pool_d]
            s_wa = scale(mean_dis(d, genre, gw), np.percentile(md, Q_LO), np.percentile(md, Q_HI))
            s_c = {c: scale(d[c], np.percentile([x[c] for x in pool_d], Q_LO),
                            np.percentile([x[c] for x in pool_d], Q_HI)) for c in LIVE}
        else:
            s_wa, s_c = 0.0, {c: 0.0 for c in LIVE}
        rows.append({
            "title": t, "actual": f["actual_wa"], "hyb": h["wa"],
            "hyb_c": h["components"], "prior_c": prior,
            "prior_wa": rp._wa_from_components(prior, genre, gw, gcw),
            "s_wa": s_wa, "s_c": s_c, "genre": genre,
            "dis": mean_dis(d, genre, gw) if d else None,
        })
    return rows


def pred(r, variant, a):
    if variant == "wa_shrink":
        return r["hyb"] + a * r["s_wa"] * (r["prior_wa"] - r["hyb"])
    comps = {c: r["hyb_c"][c] + a * r["s_c"][c] * (r["prior_c"][c] - r["hyb_c"][c])
             for c in LIVE}
    return rp._wa_from_components(comps, r["genre"], GW, GCW)


def nested(rows, variant):
    grid = {a: [pred(r, variant, a) for r in rows] for a in ALPHAS}
    act = np.array([r["actual"] for r in rows])
    out, chosen = [], []
    for k in range(len(rows)):
        if k < WARMUP:
            a = 0.0
        else:
            a = min(ALPHAS, key=lambda x: (np.mean(np.abs(np.array(grid[x][:k]) - act[:k])), x))
        chosen.append(a)
        out.append(grid[a][k])
    return np.array(out), chosen, grid


def boot(a, b, act, seed=7):
    rng = random.Random(seed)
    n = len(act)
    ea, eb = np.abs(a - act), np.abs(b - act)
    d = []
    for _ in range(B):
        i = [rng.randrange(n) for _ in range(n)]
        d.append(ea[i].mean() - eb[i].mean())
    return float(ea.mean() - eb.mean()), float(np.percentile(d, 2.5)), float(np.percentile(d, 97.5))


def main():
    global GW, GCW
    wf._install_no_api_guard()
    books, gw, gcw, cache, hyb = wf._load_inputs()
    GW, GCW = gw, gcw
    web = json.load(open(os.path.join(ROOT, wf.GROUNDED_CACHE)))
    dis = disagreement(cache, web)
    order, _ = wf.build_order(books)

    lines = ["# Source agreement as a reliability weight (owner question, 2026-12-13)", "",
             "Pull the served prediction toward the reader's own taste-only prior in proportion to how much "
             "the two research sources (memory vs web-grounded) disagree. α is chosen **nested** (past folds "
             f"only; α=0 for the first {WARMUP}). Baseline = the LIVE hybrid walk-forward. Paired bootstrap "
             f"({B} resamples); **ship needs the nested Δ CI entirely below 0 on time** and no significant "
             "loss on the holdouts. Zero API.", ""]
    verdict = {}
    for split in wf.SPLIT_MODES:
        rows = build_rows(split, books, gw, gcw, cache, order, hyb, dis)
        act = np.array([r["actual"] for r in rows])
        base = np.array([r["hyb"] for r in rows])
        lines += [f"## Split: {split}  (n={len(rows)})", "",
                  "| variant | WA MAE | Δ vs hybrid [95% CI] | Spearman ρ | α chosen (last fold) |",
                  "| --- | --- | --- | --- | --- |",
                  f"| hybrid (live) | {np.abs(base-act).mean():.3f} | — | {stats.spearmanr(base, act)[0]:.3f} | — |"]
        fixed = {}
        for v in ("wa_shrink", "comp_shrink"):
            p, chosen, grid = nested(rows, v)
            d, lo, hi = boot(p, base, act)
            star = " ⭐" if hi < 0 else (" ❌ worse" if lo > 0 else "")
            lines.append(f"| {v} (nested) | {np.abs(p-act).mean():.3f} | {d:+.3f} [{lo:+.3f}, {hi:+.3f}]{star} | "
                         f"{stats.spearmanr(p, act)[0]:.3f} | {chosen[-1]} |")
            verdict[(split, v)] = (d, lo, hi)
            fixed[v] = {a: float(np.mean(np.abs(np.array(grid[a]) - act))) for a in ALPHAS}
        lines += ["", "In-sample reference — fixed α over the whole split (NOT a ship number):", "",
                  "| α | " + " | ".join(f"{a}" for a in ALPHAS) + " |",
                  "| --- |" + " --- |" * len(ALPHAS)]
        for v in fixed:
            lines.append(f"| {v} | " + " | ".join(f"{fixed[v][a]:.3f}" for a in ALPHAS) + " |")
        # Does disagreement still predict the hybrid's error within this split?
        have = [(r["dis"], abs(r["hyb"] - r["actual"]), abs(r["prior_wa"] - r["actual"]))
                for r in rows if r["dis"] is not None]
        if have:
            dd = np.array(have)
            tert = np.percentile(dd[:, 0], [33.3, 66.7])
            lab = np.digitize(dd[:, 0], tert)
            lines += ["", "Hybrid vs prior error by source-disagreement tercile:", "",
                      "| tercile | n | mean disagreement | hybrid MAE | taste-prior MAE |", "| --- | --- | --- | --- | --- |"]
            for k, name in enumerate(["agree", "middle", "disagree"]):
                m = lab == k
                lines.append(f"| {name} | {m.sum()} | {dd[m,0].mean():.2f} | {dd[m,1].mean():.3f} | {dd[m,2].mean():.3f} |")
            rho = stats.spearmanr(dd[:, 0], dd[:, 1])
            lines.append(f"\nSpearman(disagreement, hybrid |error|) = {rho[0]:.3f} (p={rho[1]:.3f})")
        lines.append("")
        print(f"[{split}] done, n={len(rows)}")

    ship = verdict[("time", "wa_shrink")][2] < 0 or verdict[("time", "comp_shrink")][2] < 0
    lines += ["## Verdict", "",
              ("**GO candidate** — a nested variant beats the live hybrid on time; check the holdouts above."
               if ship else "**NO-GO** — neither nested variant beats the live hybrid with a CI below 0 on the time split."),
              ""]
    open(OUT, "w").write("\n".join(lines))
    print("\n".join(lines))


if __name__ == "__main__":
    main()
