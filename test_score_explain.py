"""
test_score_explain.py — "Why this score" must add up to the number it explains
==============================================================================
`score_explain.py` splits a saved recommendation's predicted WA into one pull per
category against the reader's average for the genre. The way it can LIE is by
not adding up: parts that don't sum to (WA − genre average), a zero-weight
category (masked worldbuilding) showing a pull, or an adjustment the served WA
carries going unreported. Offline, no DB, no API.

Run:  python3 test_score_explain.py     (exit 0 = pass, 1 = fail)
"""

import os
import sys

PROJECT_ROOT = os.path.dirname(os.path.abspath(__file__))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

import pandas as pd
import score_explain as se

_results = []


def check(name, condition, detail=""):
    _results.append(bool(condition))
    print(f"  [{'PASS' if condition else 'FAIL'}] {name}" + (f"  — {detail}" if detail else ""))


W = {"Story": 0.3, "Character": 0.3, "Aesthetics": 0.2, "Theme": 0.2, "Worldbuilding": 0.0}


def row(genre, author, cats, weights=W):
    r = {"Genre": genre, "Author": author}
    for c in se.CATEGORIES:
        r["W" + c] = cats.get(c, float("nan"))
    r["WA"] = sum(weights[c] * cats.get(c, 0) for c in se.CATEGORIES if weights[c])
    return r


books = pd.DataFrame([
    row("Fantasy", "A", {"Story": 8, "Character": 7, "Aesthetics": 6, "Theme": 7, "Worldbuilding": 9}),
    row("Fantasy", "B", {"Story": 6, "Character": 9, "Aesthetics": 8, "Theme": 5, "Worldbuilding": 7}),
    row("Literary", "C", {"Story": 5, "Character": 9, "Aesthetics": 9, "Theme": 9}),
])
by_genre, by_author = se.library_baselines(books)

print("\nlibrary_baselines")
check("genre count and average WA", by_genre["Fantasy"]["n"] == 2
      and abs(by_genre["Fantasy"]["avg_wa"] - books[books.Genre == "Fantasy"].WA.mean()) < 1e-9)
check("author count", by_author["A"]["n"] == 1 and "C" in by_author)
check("empty library → empty baselines", se.library_baselines(pd.DataFrame()) == ({}, {}))

print("\nexplain")
cats = {"Story": 9, "Character": 8.5, "Aesthetics": 6.5, "Theme": 6, "Worldbuilding": 4}
plain = sum(W[c] * cats[c] for c in se.CATEGORIES)
w = se.explain(cats, W, plain, plain, "Fantasy", " A ", by_genre, by_author)
gap = plain - by_genre["Fantasy"]["avg_wa"]
check("parts add up to WA − genre average", abs(sum(w["parts"].values()) - gap) < 0.003,
      f"sum={sum(w['parts'].values()):.3f} gap={gap:.3f}")
check("zero-weight category shows no pull", "Worldbuilding" not in w["parts"])
check("author matched after trimming", w["author_n"] == 1 and w["author_avg_wa"] is not None)
check("no adjustment when served = roll-up", w["adjust"] is None)

w2 = se.explain(cats, W, plain, plain + 0.25, "Fantasy", "Z", by_genre, by_author)
check("an extra WA-level adjustment is reported on its own", w2["adjust"] == 0.25)
check("unknown author → zero analogs", w2["author_n"] == 0 and w2["author_avg_wa"] is None)

w3 = se.explain(cats, W, plain, plain, "Horror", "A", by_genre, by_author)
check("no books in the genre → no parts, no baseline", w3["parts"] is None and w3["genre_n"] == 0
      and w3["genre_avg_wa"] is None)

w4 = se.explain({**cats, "Theme": None}, W, plain, plain, "Fantasy", "A", by_genre, by_author)
check("a missing category is skipped, not counted as 0", "Theme" not in w4["parts"])

print("\nexplain_how / taste_gaps")
# One component per category with weight 1, so a category average is the component.
COMPS = ["Plot", "Depth", "Prose", "Insights", "Depth2", "Integration", "Originality"]
CAT_OF = {"Plot": "Story", "Depth": "Character", "Prose": "Aesthetics", "Insights": "Theme",
          "Depth2": "Worldbuilding", "Integration": "Worldbuilding", "Originality": "Worldbuilding"}
GCW = {g: {c: {k: 1.0 / sum(1 for v in CAT_OF.values() if v == c)
               for k, v in CAT_OF.items() if v == c} for c in se.CATEGORIES}
       for g in ("Fantasy", "Horror")}
WF = {"Story": 0.3, "Character": 0.3, "Aesthetics": 0.2, "Theme": 0.1, "Worldbuilding": 0.1}


def pair(book, genre, author, you, llm):
    r = {"Book": book, "Genre": genre, "Author": author}
    for k in COMPS:
        r["you_" + k], r["llm_" + k] = you.get(k, 7.0), llm.get(k, 7.0)
    return r


pairs = pd.DataFrame([
    pair("P1", "Fantasy", "A", {"Plot": 8, "Depth2": 8, "Integration": 8, "Originality": 8},
         {"Plot": 7, "Depth2": 7, "Integration": 7, "Originality": 7}),
    pair("P2", "Fantasy", "B", {"Plot": 9, "Depth2": 0, "Integration": 0, "Originality": 0},
         {"Plot": 8, "Depth2": 9, "Integration": 9, "Originality": 9}),
])
gg, ga = se.taste_gaps(pairs, GCW, COMPS)
check("genre gap is the mean (yours − model's)", abs(gg["Fantasy"]["gaps"]["Story"] - 1.0) < 1e-9
      and gg["Fantasy"]["n"] == 2)
check("unscored worldbuilding (all 0) is left out of the gap",
      abs(gg["Fantasy"]["gaps"]["Worldbuilding"] - 1.0) < 1e-9)
check("author gaps are per author", ga["A"]["n"] == 1 and "B" in ga)
check("no pairs → no gaps", se.taste_gaps(pd.DataFrame(), GCW, COMPS) == ({}, {}))

raw = {k: 7.0 for k in COMPS}
saved_cats = {"Story": 8.0, "Character": 7.5, "Aesthetics": 7.0, "Theme": 7.0, "Worldbuilding": 7.2}
saved_wa = sum(WF[c] * saved_cats[c] for c in se.CATEGORIES)
h = se.explain_how(raw, saved_cats, WF, GCW, saved_wa, "Fantasy", "A", gg, ga)
check("model's read + tuning = the saved roll-up", abs(h["model_wa"] + h["tuning"] - saved_wa) < 0.002,
      f"{h['model_wa']} + {h['tuning']} vs {saved_wa:.3f}")
check("per-category model → tuned is carried", h["cats"]["Story"] == {
      "model": 7.0, "tuned": 8.0, "genre_gap": 1.0, "author_gap": 1.0})
check("pool counts carried", h["genre_n"] == 2 and h["author_n"] == 1 and h["borrowed"] is False)
h2 = se.explain_how(raw, saved_cats, {**WF, "Worldbuilding": 0.0}, GCW, saved_wa, "Fantasy", "Z", gg, ga)
check("zero-weight category is left out; unknown author has no author gap",
      "Worldbuilding" not in h2["cats"] and h2["cats"]["Story"]["author_gap"] is None and h2["author_n"] == 0)
check("no research vector → no how block",
      se.explain_how(None, saved_cats, WF, GCW, saved_wa, "Fantasy", "A", gg, ga) is None)

print()
n_fail = _results.count(False)
print(f"{len(_results) - n_fail}/{len(_results)} passed")
sys.exit(1 if n_fail else 0)
