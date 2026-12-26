"""
test_quick_rating.py — a quick rating (one score per category) is an ordinary rating.

The form fills every component of a category with its one score, so nothing in the
backend knows about quick ratings. This pins what that relies on:
  1. A book's WA is then exactly the genre-weighted sum of its category scores, in
     every built-in genre, and its Total Average is their plain mean.
  2. A quick-rated book teaches predictions like any other.
  3. Detail added later changes only the parts that were changed.
  4. The frontend and genre_affinity agree on what a small library is.

Runs on a throwaway copy of books.db. No network, no API key.
Run:  python3 test_quick_rating.py     (exit 0 = pass, 1 = fail)
"""
import contextlib
import io
import os
import re
import shutil
import sys
import tempfile

ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "backend"))

FAILED = []


def check(name, ok, detail=""):
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f"  — {detail}" if detail else ""))
    if not ok:
        FAILED.append(name)


def quiet(fn, *a, **k):
    with contextlib.redirect_stdout(io.StringIO()):
        return fn(*a, **k)


def run():
    print("\n=== QUICK RATING ===\n")
    tmp = tempfile.mkdtemp()
    db = os.path.join(tmp, "books.db")
    shutil.copy(os.path.join(ROOT, "books.db"), db)

    import db_loader
    import db_write
    import genre_affinity
    import reresearch_and_measure as rm
    import views
    old_db, old_backup = db_write.DB, db_write._backup_once
    db_write.DB = db
    db_write._backup_once = lambda *a, **k: None
    want = {"Story": 9.0, "Character": 8.0, "Aesthetics": 7.5, "Theme": 6.5, "Worldbuilding": 8.5}

    def load():
        return db_loader.load_from_db(db)

    try:
        books, gw, _ = load()
        parts = books.attrs["category_components"]

        def fill(genre):
            cats = [c for c in want if c != "Worldbuilding" or (gw[genre].get(c) or 0) > 0]
            return cats, {p: want[c] for c in cats for p in parts[c]}

        # 1 ── one book per genre
        for i, g in enumerate(gw):
            quiet(db_write.add_book, f"Quick Test {i}", g, f"Quick Author {i}", fill(g)[1], year_read=2026)
        books, gw, _ = load()
        wrong_wa, wrong_ta = [], []
        with_ta = views.add_total_average(books).set_index("Book")
        for i, g in enumerate(gw):
            cats, _ = fill(g)
            row = with_ta.loc[f"Quick Test {i}"]
            if abs(row["WA"] - sum(want[c] * (gw[g].get(c) or 0) for c in cats)) > 1e-9:
                wrong_wa.append(g)
            if abs(row["Total Average"] - sum(want[c] for c in cats) / len(cats)) > 1e-9:
                wrong_ta.append(g)
        check(f"WA is the weighted sum of the category scores in all {len(gw)} genres", not wrong_wa, str(wrong_wa or ""))
        check("Total Average is their plain mean", not wrong_ta, str(wrong_ta or ""))

        short = {k: v for k, v in fill("Epic Fantasy")[1].items() if k not in parts["Theme"]}
        quiet(db_write.add_book, "Quick Short", "Epic Fantasy", "A", short)
        check("a book missing a category is refused", "Quick Short" not in set(load()[0]["Book"]))

        # 2 ── it is a training pair like any other (Epic Fantasy has every part)
        i = list(gw).index("Epic Fantasy")
        title, scores = f"Quick Test {i}", fill("Epic Fantasy")[1]
        pairs = rm.build_pairs(books, {title: {"scores": {c: 7.0 for c in rm.LIVE}}})
        check("a quick-rated book trains the corrections", list(pairs["Book"]) == [title]
              and all(pairs.iloc[0]["you_" + c] == scores[c] for c in rm.LIVE))

        # 3 ── detail later
        quiet(db_write.change_rating, title, {"Ending": 10.0})
        row = load()[0].set_index("Book").loc[title]
        check("adding detail changes only that part",
              row["Ending"] == 10.0 and all(row[c] == v for c, v in scores.items() if c != "Ending"))

        # nonfiction takes the same shape
        nf = {c: 8.0 for c in db_write.NONFICTION_COMPONENTS}
        check("a quick nonfiction rating saves",
              quiet(db_write.add_nonfiction_book, "Quick Facts", "Quick Author", scores=nf, year_read=2026) is True)

        # 4 ── one threshold
        with open(os.path.join(ROOT, "frontend", "lib", "quick-rating.ts"), encoding="utf-8") as fh:
            m = re.search(r"QUICK_BELOW_BOOKS = (\d+)", fh.read())
        check("the form's small-library bar matches MIN_LIBRARY_BOOKS",
              bool(m) and int(m.group(1)) == genre_affinity.MIN_LIBRARY_BOOKS)
    finally:
        db_write.DB, db_write._backup_once = old_db, old_backup
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    run()
    print(f"\n{'ALL PASS' if not FAILED else 'FAILED: ' + ', '.join(FAILED)}")
    sys.exit(1 if FAILED else 0)
