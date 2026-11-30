"""
test_cold_fold.py — a predicted WA is always the roll-up of its predicted components.

WHY THIS EXISTS
---------------
The cold-start term (book length fitted on the reader's library, favourite authors,
favourite / star-derived genres) used to be ADDED to a prediction's WA after the
components were rolled up, and re-added at display time on top of stored components
that never carried it. Lord of the Mysteries showed a predicted WA of 9.28 while no
predicted component reached 9.1: the components rolled up to 8.40 and the length
term added +0.88 — itself an extrapolation, because the book's 1.4M words lie far
past the longest book the slope was fitted on (520k).

Owner rule (2026-11-29): the score is produced from the component scores. So:
  * correct_and_predict FOLDS the term into the components it returns
    (research_predict.fold_into_components): every WA-weighted component moves by
    one common amount, clamped to 0–10, so the components roll up to the adjusted
    WA;
  * the length slope never extrapolates past the range it was fitted on
    (fit_cold_start_term records x_min / x_max; apply_cold_start_term clips).

WHAT THESE CHECKS PIN
---------------------
  1. fold_into_components lands on the target WA, up and down.
  2. Without a clamp every weighted component moves by the same amount (the book's
     shape is kept); with one, nothing leaves 0–10 and the rest take up the slack.
  3. Components that carry no weight (a masked worldbuilding category) never move.
  4. The length cap: a feature past the fitted range is held at its edge; inside the
     range nothing changes; a term with no recorded range (a new reader's stated
     preference) is unbounded, as before.
  5. End to end through the real correct_and_predict: with a cold-start term the
     returned components roll up to the returned WA, and that WA is the base WA plus
     the term — the term is carried by the components, not added beside them.
  6. With cold_term=None nothing changes (walk-forward / test_engine path).
  7. fit_cold_start_term records the fitted feature range.

Read-only: loads the local books.db engine and research cache; writes nothing.
"""
import numpy as np

import db_loader
import predict_engine as pe
import research_predict as rp

passed = failed = 0


def check(name, ok, detail=""):
    global passed, failed
    if ok:
        passed += 1
        print(f"  [PASS] {name}" + (f"  — {detail}" if detail else ""))
    else:
        failed += 1
        print(f"  [FAIL] {name}" + (f"  — {detail}" if detail else ""))


books, gw, gcw = db_loader.load_from_db()
_c, _r2, resid_sd = pe.fit_regression(books)
cache = rp.load_cache()

WB_GENRE = "Epic Fantasy"
NO_WB = next((g for g, cats in gw.items() if not (cats.get("Worldbuilding") or 0)), None)

LOTM = {"Plot": 8.79, "Entertainment": 8.93, "Action": 8.51, "Ending": 8.97,
        "Depth": 8.04, "Emotional Impact": 8.05, "Motivations": 8.10, "Prose": 7.31,
        "Narration": 8.02, "Insights": 7.83, "Thought-Provokingness": 8.44,
        "Depth2": 8.66, "Integration": 8.96, "Originality": 9.02}


def wa(scores, genre):
    return rp._wa_from_components(scores, genre, gw, gcw)


print("\n1–2. fold_into_components")
base = wa(LOTM, WB_GENRE)
for delta in (+0.45, -0.6):
    out = rp.fold_into_components(LOTM, WB_GENRE, gw, gcw, base + delta)
    check(f"lands on the target ({delta:+.2f})", abs(wa(out, WB_GENRE) - (base + delta)) < 1e-6,
          f"{base:.3f} → {wa(out, WB_GENRE):.3f}")
    moves = {round(out[c] - LOTM[c], 6) for c in LOTM}
    check(f"every component moves by one amount ({delta:+.2f})", len(moves) == 1, f"{moves}")
    check("input not mutated", LOTM["Plot"] == 8.79)

high = dict(LOTM, Originality=9.9, Ending=9.8)
out = rp.fold_into_components(high, WB_GENRE, gw, gcw, wa(high, WB_GENRE) + 0.5)
check("a clamp keeps every component inside 0–10", all(0.0 <= v <= 10.0 for v in out.values()),
      f"max {max(out.values()):.3f}")
check("…and the others make up the difference",
      abs(wa(out, WB_GENRE) - (wa(high, WB_GENRE) + 0.5)) < 1e-6)
top = rp.fold_into_components(LOTM, WB_GENRE, gw, gcw, 11.0)
check("an unreachable target lands on the nearest reachable WA",
      all(abs(v - 10.0) < 1e-9 for v in top.values()) and wa(top, WB_GENRE) <= 10.0 + 1e-9)

print("\n3. unweighted components")
if NO_WB:
    masked = dict(LOTM, Depth2=0.0, Integration=0.0, Originality=0.0)
    out = rp.fold_into_components(masked, NO_WB, gw, gcw, wa(masked, NO_WB) + 0.4)
    check(f"masked worldbuilding stays 0 ({NO_WB})",
          all(out[c] == 0.0 for c in ("Depth2", "Integration", "Originality")))
    check("…and the target is still met", abs(wa(out, NO_WB) - (wa(masked, NO_WB) + 0.4)) < 1e-6)
else:
    check("a genre with no worldbuilding weight exists", False)

print("\n4. length cap")
term = {"intercept": 0.0, "slopes": [1.0], "mu": [5.2], "use_series": False, "n": 100,
        "x_min": [np.log10(60_000)], "x_max": [np.log10(520_000)]}
at_max = rp.apply_cold_start_term(8.0, 520_000, None, "A", "G", 0, 1, term)
past = rp.apply_cold_start_term(8.0, 1_400_000, None, "A", "G", 0, 1, term)
check("a book past the fitted range is held at the edge", abs(past - at_max) < 1e-12,
      f"1.4M → {past:.3f}, 520k → {at_max:.3f}")
inside = rp.apply_cold_start_term(8.0, 200_000, None, "A", "G", 0, 1, term)
nocap = {k: v for k, v in term.items() if k not in ("x_min", "x_max")}
check("inside the range nothing changes",
      abs(inside - rp.apply_cold_start_term(8.0, 200_000, None, "A", "G", 0, 1, nocap)) < 1e-12)
check("a term with no recorded range is unbounded (stated preference)",
      rp.apply_cold_start_term(8.0, 1_400_000, None, "A", "G", 0, 1, nocap) > past)

print("\n5–6. correct_and_predict end to end")
title = next(t for t in books["Book"]
             if isinstance(cache.get(t), dict) and isinstance(cache[t].get("scores"), dict)
             and all(c in cache[t]["scores"] for c in rp.LIVE))
genre = books.loc[books["Book"] == title, "Genre"].iloc[0]
raw = dict(cache[title]["scores"])
common = dict(conf="c", resid_sd=resid_sd, books=books, gw=gw, gcw=gcw, cache=cache,
              words=1_400_000)
plain = rp.correct_and_predict("ColdFoldProbe", "Nobody New", genre, dict(raw), **common)
cold = rp.correct_and_predict("ColdFoldProbe", "Nobody New", genre, dict(raw),
                              cold_term=term, **common)
expected = rp.apply_cold_start_term(plain["wa"], 1_400_000, None, "Nobody New", genre,
                                    0, 1, term)
check("with no term, the WA is the roll-up (unchanged path)",
      abs(wa(plain["scores"], genre) - plain["wa"]) < 1e-9)
check("with a term, the components roll up to the returned WA",
      abs(wa(cold["scores"], genre) - cold["wa"]) < 1e-6,
      f"roll-up {wa(cold['scores'], genre):.4f} vs WA {cold['wa']:.4f}")
check("…and that WA is the base plus the (capped) term", abs(cold["wa"] - expected) < 1e-6,
      f"{plain['wa']:.3f} → {cold['wa']:.3f}")
check("the term reached the components (they moved)",
      any(abs(cold["scores"][c] - plain["scores"][c]) > 1e-6 for c in rp.LIVE))
check("no component past 10", all(v <= 10.0 for v in cold["scores"].values()))
same_author = books.loc[books["Book"] == title, "Author"].iloc[0]
warm = rp.correct_and_predict("ColdFoldProbe", same_author, genre, dict(raw), cold_term=term,
                              rank_pool=books, **common)
warm0 = rp.correct_and_predict("ColdFoldProbe", same_author, genre, dict(raw),
                               rank_pool=books, **common)
check("a read author and genre gets no term", abs(warm["wa"] - warm0["wa"]) < 1e-12)

print("\n7. fit_cold_start_term records its range")
fit = rp.fit_cold_start_term(books, cache, gw, gcw)
if fit is None:
    check("fit available on this library", False, "too few word-counted books")
else:
    lens = np.log10(books["Words"].dropna().astype(float))
    lens = lens[np.isfinite(lens)]
    check("x_min / x_max present", "x_min" in fit and "x_max" in fit,
          f"{10 ** fit['x_min'][0]:,.0f}–{10 ** fit['x_max'][0]:,.0f} words")
    check("the range lies within the library's word counts",
          fit["x_min"][0] >= lens.min() - 1e-9 and fit["x_max"][0] <= lens.max() + 1e-9)

print(f"\n{passed}/{passed + failed} checks passed.")
if failed:
    print(f"  {failed} FAILED")
raise SystemExit(1 if failed else 0)
