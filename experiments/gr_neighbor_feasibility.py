#!/usr/bin/env python3
"""
gr_neighbor_feasibility.py — is "trustworthy reviewers" (taste-matched Goodreads
users) viable for this reader? A FEASIBILITY check, not a ship test.

Inputs (external/goodreads_ucsd/, gitignored, from gr_match_books.py and
gr_filter_interactions.py) + the reader's own WA from books.db + the live hybrid
walk-forward prediction (time split) for each rated book.

Reports:
  1. coverage — library books found in the 2017 dataset, ratings per book
  2. overlap — how many anonymous users rated ≥ N of the reader's books
  3. taste match — for heavy-overlap users, correlation of their stars with the
     reader's WA
  4. signal — for each rated book, its taste-neighbours are chosen on the reader's
     OTHER books (the target is held out of the similarity), and their mean-centred
     stars on the target are similarity-weighted into a "neighbour score". Does it
     track the reader's actual WA, and — the decisive question — the part the live
     engine misses (actual − hybrid prediction)?

Writes validation/gr_neighbor_feasibility.md (aggregates only: no user ids, no
per-user rows — the dataset itself is never committed).
"""
import csv
import os
import sys
from collections import defaultdict

import numpy as np
from scipy import stats

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
sys.path.insert(0, ROOT)
os.chdir(ROOT)
os.environ.setdefault("DB_BACKEND", "sqlite")

DATA = os.path.join(ROOT, "external", "goodreads_ucsd")
OUT = os.path.join(ROOT, "validation", "gr_neighbor_feasibility.md")
MIN_OVERLAP = 15          # books in common to judge a reviewer's taste match
MIN_SIM = 0.3             # Pearson floor for a "taste neighbour"
TOP_K = 50                # neighbours per target (most similar who rated it)


def main():
    import walkforward as wf
    wf._install_no_api_guard()
    books, gw, gcw, cache, hyb = wf._load_inputs()
    wa = {b["Book"]: float(b["WA"]) for _, b in books.iterrows()}
    order, _ = wf.build_order(books)
    folds, _ = wf.run_folds(books, gw, gcw, cache, order, wf.BURN_IN_DEFAULT,
                            split_mode="time", hybrid_targets=hyb)
    pred = {f["title"]: f["variants"]["hybrid"]["wa"] for f in folds}

    by_user = defaultdict(dict)
    by_book = defaultdict(dict)
    with open(os.path.join(DATA, "library_ratings.csv")) as f:
        for row in csv.DictReader(f):
            if row["title"] in wa:
                by_user[row["user_id"]][row["title"]] = int(row["rating"])
                by_book[row["title"]][row["user_id"]] = int(row["rating"])

    L = ["# Taste-matched reviewers — feasibility (UCSD Goodreads 2017)", "",
         "Anonymous Goodreads users from the 2017 UCSD dataset (academic use only; the data is not "
         "committed). Aggregates only. Feasibility, not a ship test: neighbours are chosen with the "
         "target book held out, but on books read before AND after it.", ""]

    # 1. coverage
    n_lib = len(wa)
    found = [t for t in wa if by_book.get(t)]
    cnt = sorted(len(by_book[t]) for t in found)
    L += ["## 1. Coverage", "",
          f"- library books with ≥1 rating in the dataset: **{len(found)} / {n_lib}**",
          f"- ratings per found book: median {int(np.median(cnt)) if cnt else 0:,}, "
          f"min {cnt[0] if cnt else 0:,}, max {cnt[-1] if cnt else 0:,}",
          f"- missing (mostly post-2017 or unmatched): {', '.join(sorted(set(wa) - set(found)))}", ""]

    # 2. overlap
    ov = np.array([len(v) for v in by_user.values()])
    L += ["## 2. Overlap with your library", "",
          "| books in common | users |", "| --- | --- |"]
    for n in (5, 10, 15, 20, 30, 40, 60):
        L.append(f"| ≥ {n} | {(ov >= n).sum():,} |")
    L.append("")

    # 3. taste match (full-library similarity — descriptive only)
    sims = []
    for u, r in by_user.items():
        if len(r) >= MIN_OVERLAP:
            t = list(r)
            x, y = np.array([r[k] for k in t], float), np.array([wa[k] for k in t])
            if x.std() > 0:
                sims.append(np.corrcoef(x, y)[0, 1])
    sims = np.array(sims)
    if len(sims):
        L += ["## 3. How well heavy-overlap users track your scores", "",
              f"Users with ≥ {MIN_OVERLAP} books in common: **{len(sims):,}**. Pearson r of their "
              "stars against your WA:", "",
              "| r ≥ | users |", "| --- | --- |"]
        for c in (0.3, 0.5, 0.6, 0.7, 0.8):
            L.append(f"| {c} | {(sims >= c).sum():,} |")
        L += ["", f"Median r = {np.median(sims):.2f}. (A random reader would sit near the crowd's own "
              "agreement with you.)", ""]

    # 4. signal: held-out neighbour score per book
    heavy = {u: r for u, r in by_user.items() if len(r) >= MIN_OVERLAP + 1}
    rows = []
    for t in found:
        cand = []
        for u in by_book[t]:
            r = heavy.get(u)
            if not r:
                continue
            others = [k for k in r if k != t]
            x = np.array([r[k] for k in others], float)
            y = np.array([wa[k] for k in others])
            if len(others) < MIN_OVERLAP or x.std() == 0:
                continue
            s = np.corrcoef(x, y)[0, 1]
            if s >= MIN_SIM:
                cand.append((s, r[t] - x.mean()))
        if len(cand) < 3:
            continue
        cand.sort(reverse=True)
        cand = cand[:TOP_K]
        w = np.array([c[0] for c in cand])
        score = float(np.dot(w, [c[1] for c in cand]) / w.sum())
        crowd = np.mean(list(by_book[t].values()))
        rows.append((t, score, len(cand), crowd, wa[t], pred.get(t)))

    L += ["## 4. Does the neighbour score carry signal?", "",
          f"Neighbours: users with ≥ {MIN_OVERLAP} OTHER books in common and r ≥ {MIN_SIM} on them; "
          f"top {TOP_K} who rated the target; score = similarity-weighted mean of their stars "
          "minus their own average.", "",
          f"- books with ≥3 neighbours: **{len(rows)} / {n_lib}**; neighbours per book median "
          f"{int(np.median([r[2] for r in rows])) if rows else 0}", ""]
    if len(rows) >= 10:
        a = np.array([[r[1], r[3], r[4]] for r in rows])
        r_n = stats.spearmanr(a[:, 0], a[:, 2])
        r_c = stats.spearmanr(a[:, 1], a[:, 2])
        res = [(r[1], r[4] - r[5]) for r in rows if r[5] is not None]
        b = np.array(res)
        r_res = stats.spearmanr(b[:, 0], b[:, 1])
        crowd_res = stats.spearmanr([r[3] for r in rows if r[5] is not None], b[:, 1])
        L += ["| signal | vs your actual WA (Spearman) | vs what the engine misses: actual − prediction |",
              "| --- | --- | --- |",
              f"| crowd average stars | {r_c[0]:+.3f} (p={r_c[1]:.3f}) | {crowd_res[0]:+.3f} (p={crowd_res[1]:.3f}) |",
              f"| taste-neighbour score | {r_n[0]:+.3f} (p={r_n[1]:.3f}) | **{r_res[0]:+.3f}** (p={r_res[1]:.3f}, n={len(b)}) |",
              "",
              "The right-hand column is the decisive one: a neighbour signal only helps if it explains "
              "what the current engine gets wrong. Its residuals come from the live hybrid walk-forward "
              "(time split, past-only).", ""]
    open(OUT, "w").write("\n".join(L))
    print("\n".join(L))


if __name__ == "__main__":
    main()
