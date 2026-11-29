"""
test_timeline_month.py — the per-month book list on the Timeline (offline)
==========================================================================
timeline_month.by_month groups books by (year, read month). Each month row now
also carries `book_list` — every book read that month, best WA first — for the
Timeline's expandable month rows. Grouping only: WA comes from the frame as the
engine computed it. Fake engine callables; no DB.
"""
import pandas as pd

import timeline_month as tm

passed = failed = 0


def check(name, cond, detail=""):
    global passed, failed
    if cond:
        passed += 1
        print(f"  [PASS] {name}")
    else:
        failed += 1
        print(f"  [FAIL] {name}  {detail}")


books = pd.DataFrame([
    {"Book": "Low", "Author": "A", "Year": 2026, "WA": 6.10, "Words": 100, "Genre": "Fantasy"},
    {"Book": "High", "Author": "B", "Year": 2026, "WA": 9.20, "Words": 200, "Genre": "Fantasy"},
    {"Book": "Other Month", "Author": "C", "Year": 2026, "WA": 8.00, "Words": 300, "Genre": "Fantasy"},
    {"Book": "No Month", "Author": "D", "Year": 2026, "WA": 7.00, "Words": 400, "Genre": "Fantasy"},
])
month_map = {"low": 3, "high": 3, "other month": 4}
rows = tm.by_month(books, month_map, lambda r, c, cc: 5.0, lambda r, cc: 5.0, {}, ["Story"])
by_key = {(r["year"], r["month"]): r for r in rows}
march = by_key.get((2026, 3), {})

check("each month row carries its book list", "book_list" in march, str(march.keys()))
check("best WA first", [b["title"] for b in march.get("book_list", [])] == ["High", "Low"],
      str(march.get("book_list")))
check("titles, authors and WA come through as-is",
      march.get("book_list", [{}])[0] == {"title": "High", "author": "B", "wa": 9.2})
check("the list matches the month's count", len(march.get("book_list", [])) == march.get("books"))
check("books without a read month stay out",
      all(b["title"] != "No Month" for r in rows for b in r["book_list"]))
check("standout still the top of the list", march.get("top_book") == march["book_list"][0]["title"])

print(f"\n{passed}/{passed + failed} passed")
raise SystemExit(1 if failed else 0)
