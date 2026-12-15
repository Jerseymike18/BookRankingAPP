"""
test_public_db_privacy.py — private text never reaches the public books.db
==========================================================================
The repo is public and books.db is tracked. This guards the two doors:
  * scripts/refresh_from_live.py copies check-in notes as NULL (scrub_private);
  * scripts/lint_data.py ERRORs on any check-in note text in books.db (the
    pre-commit / pre-push hooks run it), without echoing the text;
  * and the real books.db holds none today, and has no book_notes table.

Zero API spend; reads books.db, writes only a temp copy.
Run:  python3 test_public_db_privacy.py     (exit 0 = pass, 1 = fail)
"""

import os
import shutil
import sqlite3
import sys
import tempfile

ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(ROOT, "scripts"))

_results = []


def check(name, condition, detail=""):
    _results.append(bool(condition))
    print(f"  [{'PASS' if condition else 'FAIL'}] {name}" + (f"  — {detail}" if detail else ""))
    return bool(condition)


def main():
    import lint_data
    import refresh_from_live as rfl

    cols = ["id", "user_id", "kind", "title", "progress_pct", "gut_score", "note", "created_at"]
    rows = [("a", "u", "fiction", "T", 50, 8.0, "secret thoughts", "2026")]
    scrubbed = rfl.scrub_private("reading_checkpoints", cols, rows)
    check("refresh copies a check-in's note as NULL", scrubbed[0][6] is None)
    check("…and keeps the rest of the row", scrubbed[0][:6] == rows[0][:6])
    check("other tables pass through untouched", rfl.scrub_private("books", cols, rows) == rows)
    check("the two private-column lists agree",
          {t: set(c) for t, c in lint_data.PRIVATE_COLUMNS.items()} == rfl.PRIVATE_COLUMNS)

    src = os.path.join(ROOT, "books.db")
    real = lint_data.lint(src)
    check("the real books.db has no private text",
          not any(f.table == "reading_checkpoints" for f in real["errors"]))
    con = sqlite3.connect(f"file:{src}?mode=ro", uri=True)
    has_notes_table = con.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='book_notes'").fetchone()
    con.close()
    check("the real books.db has no book_notes table", has_notes_table is None)

    tmpd = tempfile.mkdtemp(prefix="privacy_")
    try:
        tmp = os.path.join(tmpd, "books.db")
        shutil.copy2(src, tmp)
        con = sqlite3.connect(tmp)
        con.execute("INSERT INTO reading_checkpoints (id, user_id, kind, title, progress_pct, gut_score, "
                    "note, created_at) VALUES ('x','u','fiction','T',40,7.5,'secret thoughts','2026')")
        con.commit(); con.close()
        res = lint_data.lint(tmp)
        errs = [f for f in res["errors"] if f.table == "reading_checkpoints"]
        check("lint ERRORs on a check-in note in books.db", len(errs) == 1)
        check("…without echoing the note", errs and "secret" not in " ".join(map(str, errs[0])))
    finally:
        shutil.rmtree(tmpd, ignore_errors=True)

    n_pass = sum(_results); n = len(_results)
    print("\n" + "=" * 60)
    print(f"  ALL {n} PRIVACY CHECKS PASSED" if n_pass == n else f"  {n - n_pass}/{n} FAILED")
    print("=" * 60)
    return 0 if n_pass == n else 1


if __name__ == "__main__":
    raise SystemExit(main())
