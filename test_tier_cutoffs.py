"""
test_tier_cutoffs.py — tiers are fixed score ranges (owner decision, 2026-12-01)
================================================================================
S+ >= 9.5 (9.0 for series) · S >= 9.0 (8.85 for series) · A >= 8.5 · B >= 7.75 ·
C >= 7.1 · D >= 6.2 · F below. A tier depends on the book's own score only, never
on what else is in the library. Offline. Run:  python3 test_tier_cutoffs.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pandas as pd
import views

_results = []


def check(name, cond, detail=""):
    _results.append(bool(cond))
    print(f"  [{'PASS' if cond else 'FAIL'}] {name}" + (f"  — {detail}" if detail else ""))


edges = [(9.5, "S+"), (9.49, "S"), (9.0, "S"), (8.99, "A"), (8.5, "A"), (8.49, "B"),
         (7.75, "B"), (7.74, "C"), (7.1, "C"), (7.09, "D"), (6.2, "D"), (6.19, "F"), (0, "F")]
check("book cutoffs at every edge", all(views.tier_for(s) == t for s, t in edges),
      str([(s, views.tier_for(s)) for s, t in edges if views.tier_for(s) != t]))
series = [(9.0, "S+"), (8.99, "S"), (8.85, "S"), (8.84, "A")]
check("series: S+ at 9.0, S from 8.85",
      all(views.tier_for(s, 9.0, views.SERIES_S_CUTOFF) == t for s, t in series))
check("missing score → None", views.tier_for(float("nan")) is None and views.tier_for(None) is None)

df = pd.DataFrame({"Book": list("abcd"), "WA": [9.6, 8.6, 7.0, 9.1]})
t = views.tier_bands(df, "WA", 9.5)
check("tier_bands sorts best-first and labels by score",
      list(t["Book"]) == ["a", "d", "b", "c"] and list(t["Tier"]) == ["S+", "S", "A", "D"])
more = pd.concat([df, pd.DataFrame({"Book": [f"x{i}" for i in range(50)], "WA": [9.9] * 50})])
t2 = views.tier_bands(more, "WA", 9.5).set_index("Book")["Tier"]
check("adding books never moves another book's tier",
      all(t2[b] == t.set_index("Book")["Tier"][b] for b in "abcd"))

print()
n_fail = _results.count(False)
print(f"{len(_results) - n_fail}/{len(_results)} passed")
sys.exit(1 if n_fail else 0)
