"""
test_influence_split.py — the reviews-vs-taste breakdown on /methodology.

WHY THIS EXISTS
---------------
influence_split.py tells the reader how much of a prediction is the internet and
how much is them. It is only honest if it re-runs the SERVED predict path, so the
guards are about faithfulness:

  * **The last stage is the served prediction.** `final` must equal what
    correct_and_predict returns for the same inputs — if the breakdown drifted
    from the served path it would explain a number the reader never sees.
  * **The layers telescope.** The per-layer moves must sum exactly to
    final − online for every book; a gap would mean an unaccounted influence.
  * **The shares are a split.** cov(final, online) + cov(final, taste) = var(final),
    so the two shares sum to 1.
  * **Identity anchors are no layer.** With default anchors the "rating scale"
    layer is exactly 0.
  * **Deterministic sampling.** Same inputs → same payload (the static snapshot
    depends on it), and the sample is capped.
  * **Cache-only.** A book with no cached research vector is skipped, never
    researched, and the payload says how many were measured.

Zero-API: reads books.db and the committed research caches only.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
os.chdir(os.path.dirname(os.path.abspath(__file__)))

import numpy as np

import db_loader
import hybrid_researcher as hr
import influence_split as isp
import research_predict as rp
import reresearch_and_measure as rm
import score_anchors as sa
import user_weights

FAILED = []


def check(name, ok, detail=""):
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f"  — {detail}" if detail else ""))
    if not ok:
        FAILED.append(name)


def run():
    books, gw, gcw = db_loader.load_from_db(weight_overrides=user_weights.load_overrides())
    mem = rp.load_cache()
    web = rp.load_cache("web_grounded_cache.json")
    pairs = rm.build_pairs(books, mem)
    corr = rp.build_corr_models(books, mem, pairs=pairs)
    cold = rp.fit_cold_start_term(books, mem, gw, gcw, corr_models=corr)
    grounded = hr.grounded_components()

    # Targets: rated books stand in for unread ones (each is excluded from its own
    # correction pool by correct_and_predict), plus one title with no research.
    targets = [(b["Book"], b["Author"], b["Genre"], b.get("Words"))
               for _, b in books.iterrows()]
    targets.append(("A Book Nobody Has Researched", "Nobody", books["Genre"].iloc[0], None))

    print("\n[1] per-book stages match the served path")
    usable = [t for t in targets if isp.research_vector(t[0], mem, web, grounded)]
    check("an unresearched title is skipped, never researched",
          "A Book Nobody Has Researched" not in [t[0] for t in usable])
    sample = isp._sample([(*t, isp.research_vector(t[0], mem, web, grounded))
                          for t in usable], 12)
    worst_final = worst_tele = 0.0
    scale_zero = True
    for title, author, genre, words, raw in sample:
        r = isp.measure_book(title, author, genre, words, raw, books, books, gw, gcw,
                             mem, corr, pairs, cold)
        served = rp.correct_and_predict(title, author, genre, dict(raw), "?", 0.0, books,
                                        gw, gcw, mem, corr_models=corr, words=words,
                                        cold_term=cold, rank_pool=books, pairs=pairs)
        worst_final = max(worst_final, abs(r["final"] - served["wa"]))
        moves = sum(r[b] - r[a] for _k, a, b, _l in isp.LAYERS)
        worst_tele = max(worst_tele, abs(moves - (r["final"] - r["online"])))
        scale_zero &= abs(r["scale"] - r["online"]) < 1e-12
    check("final == correct_and_predict's served WA", worst_final < 1e-9,
          f"max |diff| {worst_final:.2e}")
    check("layer moves telescope to final − online", worst_tele < 1e-9,
          f"max |gap| {worst_tele:.2e}")
    check("default anchors → rating-scale layer is exactly 0", scale_zero)
    ident = sa.remap_scores(dict(sample[0][4]), sa.DEFAULTS)
    check("default anchors remap is the identity", ident == sample[0][4])

    print("\n[2] the payload")
    kw = dict(corr_pool=books, own_books=books, gw=gw, gcw=gcw, cache=mem, web_cache=web,
              corr_models=corr, pairs=pairs, cold_term=cold, grounded=grounded,
              max_books=40, max_passthrough=12)
    p1 = isp.build_influence_split(targets, **kw)
    p2 = isp.build_influence_split(list(reversed(targets)), **kw)
    check("payload built", p1 is not None)
    check("deterministic regardless of target order", p1 == p2)
    check("sample is capped", p1["n_measured"] == 40, f"n_measured={p1['n_measured']}")
    check("counts: measured ≤ cached ≤ predictions",
          p1["n_measured"] <= p1["n_cached"] <= p1["n_predictions"])
    check("n_cached excludes the unresearched title",
          p1["n_cached"] == len(usable), f"{p1['n_cached']} vs {len(usable)}")
    check("shares sum to 1", abs(p1["share_online"] + p1["share_taste"] - 1) < 2e-3,
          f"{p1['share_online']} + {p1['share_taste']}")
    check("layer means sum to the mean taste move",
          abs(sum(l["mean"] for l in p1["layers"]) - p1["taste_mean"]) < 1e-2)
    check("six layers, in served order",
          [l["key"] for l in p1["layers"]] == ["scale", "smooth", "overall", "genre",
                                                "author", "cold"])
    pt = p1["passthrough"]
    check("pass-through measured on both author slices",
          pt["n_known_author"] + pt["n_new_author"] > 0)
    for k in ("known_author", "new_author"):
        v = pt[k]
        check(f"pass-through ({k}) in a sane range", v is None or 0.0 <= v <= 1.5, str(v))

    print("\n[3] too little to measure")
    few = isp.build_influence_split(targets[:isp.MIN_BOOKS - 1], **kw)
    check(f"fewer than {isp.MIN_BOOKS} usable predictions → None", few is None)

    print("\n" + "=" * 60)
    if FAILED:
        print(f"  {len(FAILED)} CHECK(S) FAILED: {', '.join(FAILED)}")
    else:
        print("  ALL CHECKS PASSED — the influence split is faithful to the served path.")
    print("=" * 60)
    return 1 if FAILED else 0


if __name__ == "__main__":
    sys.exit(run())
