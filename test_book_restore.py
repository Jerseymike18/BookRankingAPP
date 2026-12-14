"""
test_book_restore.py — Undo for deleting a book
===============================================
DELETE /api/books/{title} (and the nonfiction route) returns the deleted row as
`restore`; POST …/books/restore puts it back through the existing db_write
writers. This guards that the round trip is exact: every stored column comes
back identical (scores, metadata, read_month, read_seq, status), the derived
WA/rank match the pre-delete library, nothing else in the DB moved, and a
restore can't clobber a book that already exists.

Runs against a throwaway copy of books.db (zero API spend).
Run:  python3 test_book_restore.py     (exit 0 = pass, 1 = fail)
"""

import os
import sys
import shutil
import sqlite3
import tempfile

PROJECT_ROOT = os.path.dirname(os.path.abspath(__file__))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

_results = []


def check(name, condition, detail=""):
    _results.append(bool(condition))
    print(f"  [{'PASS' if condition else 'FAIL'}] {name}" + (f"  — {detail}" if detail else ""))
    return bool(condition)


def _row(con, table, uid, title):
    con.row_factory = sqlite3.Row
    r = con.execute(f"SELECT * FROM {table} WHERE user_id=? AND title=?", (uid, title)).fetchone()
    return {k: r[k] for k in r.keys() if k != "id"} if r else None


def _other_rows(con, table, uid, title):
    return sorted(
        tuple(r) for r in con.execute(f"SELECT * FROM {table} WHERE NOT (user_id=? AND title=?)", (uid, title))
    )


def main():
    import db_backend
    import db_write
    from fastapi.testclient import TestClient

    SEED = db_backend.DEFAULT_USER_ID
    src = os.path.join(PROJECT_ROOT, "books.db")
    if not os.path.exists(src):
        print("books.db not present — cannot run restore test."); return 1
    tmpd = tempfile.mkdtemp(prefix="restore_")
    tmpdb = os.path.join(tmpd, "books.db")
    shutil.copy2(src, tmpdb)

    import backend.main as bm
    import backend.core as bcore  # noqa: E402
    bcore._COLD_FOLD_SIDECAR = os.path.join(tempfile.mkdtemp(prefix="coldfold_"), ".cold_fold_state.json")

    orig_cwd = os.getcwd()
    orig_db = db_write.DB
    try:
        os.chdir(tmpd)
        db_write.DB = tmpdb
        db_write._backed_up_this_session = True    # never touch the real books.db
        con = sqlite3.connect(tmpdb)
        # A mid-library fiction book that has a series, so every column is exercised.
        title = con.execute(
            "SELECT title FROM books WHERE user_id=? AND series IS NOT NULL AND series<>'' "
            "AND read_month IS NOT NULL ORDER BY read_seq LIMIT 1 OFFSET 10", (SEED,)).fetchone()[0]
        nf_title = con.execute("SELECT title FROM nonfiction_books WHERE user_id=? LIMIT 1", (SEED,)).fetchone()
        con.close()

        with TestClient(bm.app) as c:
            before_books = {b["title"]: (b["wa"], b["rank"]) for b in c.get("/api/books").json()["books"]}
            con = sqlite3.connect(tmpdb)
            row_before = _row(con, "books", SEED, title)
            others_before = _other_rows(con, "books", SEED, title)
            con.close()

            r = c.delete(f"/api/books/{title}")
            check("DELETE returns 200 with a restore snapshot",
                  r.status_code == 200 and isinstance(r.json().get("restore"), dict), r.text[:160])
            snap = r.json()["restore"]
            check("the book is gone after DELETE",
                  title not in {b["title"] for b in c.get("/api/books").json()["books"]})

            r = c.post("/api/books/restore", json=snap)
            check("POST /api/books/restore → 200", r.status_code == 200, r.text[:200])

            con = sqlite3.connect(tmpdb)
            row_after = _row(con, "books", SEED, title)
            others_after = _other_rows(con, "books", SEED, title)
            con.close()
            diff = {k: (row_before[k], (row_after or {}).get(k)) for k in row_before
                    if (row_after or {}).get(k) != row_before[k]}
            check("every stored column comes back identical (scores, series, month, read_seq, status)",
                  row_after is not None and not diff, str(diff)[:300])
            check("no other book row changed", others_before == others_after)

            after_books = {b["title"]: (b["wa"], b["rank"]) for b in c.get("/api/books").json()["books"]}
            check("WA and rank of every book match the pre-delete library", after_books == before_books)

            r = c.post("/api/books/restore", json=snap)
            check("restoring over an existing book is refused (422)", r.status_code == 422, r.text[:160])

            if nf_title:
                nf_title = nf_title[0]
                con = sqlite3.connect(tmpdb)
                nf_before = _row(con, "nonfiction_books", SEED, nf_title)
                con.close()
                r = c.delete(f"/api/nonfiction/books/{nf_title}")
                check("nonfiction DELETE returns a restore snapshot",
                      r.status_code == 200 and isinstance(r.json().get("restore"), dict), r.text[:160])
                r = c.post("/api/nonfiction/books/restore", json=r.json()["restore"])
                check("POST /api/nonfiction/books/restore → 200", r.status_code == 200, r.text[:200])
                con = sqlite3.connect(tmpdb)
                nf_after = _row(con, "nonfiction_books", SEED, nf_title)
                con.close()
                # Only live columns. The retired schema's columns (Phraseology,
                # Philosophizing and the old per-category averages) are dormant —
                # nothing reads them, and a book added today leaves them NULL too —
                # and Total Average is recomputed, so it may differ in the last float bit.
                dormant = {"Phraseology", "Philosophizing", "Quality Average",
                           "Aesthetics Average", "Theme Average", "Total Average"}
                nf_diff = {k: (nf_before[k], (nf_after or {}).get(k)) for k in nf_before
                           if k not in dormant and (nf_after or {}).get(k) != nf_before[k]}
                ta_b, ta_a = nf_before.get("Total Average"), (nf_after or {}).get("Total Average")
                check("nonfiction: Total Average recomputes to the same value",
                      (ta_b is None and ta_a is None) or (ta_b is not None and ta_a is not None and abs(ta_b - ta_a) < 1e-9),
                      f"{ta_b} vs {ta_a}")
                check("nonfiction: every live stored column comes back identical",
                      nf_after is not None and not nf_diff, str(nf_diff)[:300])
    finally:
        os.chdir(orig_cwd)
        db_write.DB = orig_db
        shutil.rmtree(tmpd, ignore_errors=True)

    n_pass = sum(_results); n = len(_results)
    print("\n" + "=" * 60)
    print(f"  ALL {n} RESTORE CHECKS PASSED" if n_pass == n else f"  {n - n_pass}/{n} FAILED")
    print("=" * 60)
    return 0 if n_pass == n else 1


if __name__ == "__main__":
    raise SystemExit(main())
