"""
test_dnf.py — the did-not-finish shelf (book_dnf, owner-authorized 2026-12-14)
==============================================================================
  * POST /api/dnf marks an unrated to-read book DNF: it leaves To-Read and Up
    Next, keeps its recommendation row untouched, and shows on GET /api/dnf
    with its prediction, progress and private reason.
  * the reason is private: it is in private.db, never books.db; another reader
    sees nothing; the to-read export leaves the book out.
  * refusals: an already-rated / unknown book, a second DNF, bad progress.
  * DELETE /api/dnf moves it back to To-Read with the prediction unchanged.
  * a DNF book that is later read and rated drops off the shelf.

Throwaway copy of books.db; zero API spend.
Run:  python3 test_dnf.py     (exit 0 = pass, 1 = fail)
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


def main():
    import db_backend
    import db_write
    import auth
    from fastapi.testclient import TestClient

    SEED = db_backend.DEFAULT_USER_ID
    src = os.path.join(PROJECT_ROOT, "books.db")
    if not os.path.exists(src):
        print("books.db not present — cannot run DNF test."); return 1
    tmpd = tempfile.mkdtemp(prefix="dnf_")
    tmpdb = os.path.join(tmpd, "books.db")
    shutil.copy2(src, tmpdb)

    import backend.main as bm
    import backend.core as bcore
    import backend.routers.profiles as r_profiles
    bcore._COLD_FOLD_SIDECAR = os.path.join(tempfile.mkdtemp(prefix="coldfold_"), ".cold_fold_state.json")

    orig_cwd, orig_db = os.getcwd(), db_write.DB
    try:
        os.chdir(tmpd)
        db_write.DB = tmpdb
        db_write._backed_up_this_session = True
        con = sqlite3.connect(tmpdb)
        rec = con.execute("SELECT title FROM recommendations WHERE user_id=? AND done=0 "
                          "ORDER BY id LIMIT 1", (SEED,)).fetchone()[0]
        rated = con.execute("SELECT title FROM books WHERE user_id=? LIMIT 1", (SEED,)).fetchone()[0]
        before = con.execute("SELECT * FROM recommendations WHERE user_id=? AND title=?",
                             (SEED, rec)).fetchone()
        con.execute("DELETE FROM read_queue WHERE user_id=?", (SEED,))
        con.execute("INSERT INTO read_queue (position, title, user_id) VALUES (1, ?, ?)", (rec, SEED))
        con.commit(); con.close()
        REASON = "Lost interest after the time jump."

        with TestClient(bm.app) as c:
            q = [r["title"] for r in c.get("/api/read-queue").json()["recommendations"]]
            check("the book starts on To-Read", rec in q)
            r = c.post("/api/dnf", json={"kind": "fiction", "title": rec, "year": 2026, "month": 12,
                                         "progress_pct": 35, "reason": REASON})
            check("POST /api/dnf → 200", r.status_code == 200, r.text[:160])
            q = [r["title"] for r in c.get("/api/read-queue").json()["recommendations"]]
            check("it leaves To-Read", rec not in q)
            con = sqlite3.connect(tmpdb)
            inq = con.execute("SELECT 1 FROM read_queue WHERE user_id=? AND title=?", (SEED, rec)).fetchone()
            after = con.execute("SELECT * FROM recommendations WHERE user_id=? AND title=?",
                                (SEED, rec)).fetchone()
            leaked = con.execute("SELECT COUNT(*) FROM sqlite_master WHERE name='book_notes'").fetchone()[0]
            con.close()
            check("it leaves Up Next", inq is None)
            check("its recommendation row (prediction) is untouched", after == before)
            check("books.db holds no reason text", leaked == 0)

            shelf = c.get("/api/dnf").json()["books"]
            row = next((b for b in shelf if b["title"] == rec), None)
            check("it is on the DNF shelf", row is not None, str(shelf)[:200])
            check("…with year, month and progress", row and (row["year"], row["month"], row["progress_pct"]) == (2026, 12, 35))
            check("…with its kept prediction", row and isinstance(row["predicted_wa"], (int, float)))
            check("…and the private reason", row and row["reason"] == REASON)
            check("/api/books/notes never show the DNF reason",
                  REASON not in c.get("/api/books").text)

            export = r_profiles._library_export(SEED, "t", include_notes=True)["csv"]
            check("the export leaves a DNF book off to-read", rec not in export)

            bm.app.dependency_overrides[auth.get_current_user_id] = lambda: "test-other-user-dnf"
            try:
                check("another reader sees no DNF shelf", c.get("/api/dnf").json()["books"] == [])
            finally:
                bm.app.dependency_overrides.pop(auth.get_current_user_id, None)

            r = c.post("/api/dnf", json={"kind": "fiction", "title": rec, "year": 2026})
            check("a second DNF is refused", r.status_code == 422)
            r = c.post("/api/dnf", json={"kind": "fiction", "title": rated, "year": 2026})
            check("a rated book cannot be DNF", r.status_code == 422)
            r = c.post("/api/dnf", json={"kind": "fiction", "title": "Nope Zzq", "year": 2026})
            check("an unknown book is refused", r.status_code == 422)

            r = c.delete("/api/dnf", params={"kind": "fiction", "title": rec})
            check("DELETE /api/dnf → 200", r.status_code == 200, r.text[:160])
            q = [r["title"] for r in c.get("/api/read-queue").json()["recommendations"]]
            check("it is back on To-Read", rec in q)
            check("…and off the shelf", all(b["title"] != rec for b in c.get("/api/dnf").json()["books"]))
            r = c.post("/api/dnf", json={"kind": "fiction", "title": rec, "year": 2026, "progress_pct": 140})
            check("progress over 100% is refused", r.status_code == 422)

            # A DNF that is later read: rec done=1 → off the shelf.
            c.post("/api/dnf", json={"kind": "fiction", "title": rec, "year": 2026})
            con = sqlite3.connect(tmpdb)
            con.execute("UPDATE recommendations SET done=1 WHERE user_id=? AND title=?", (SEED, rec))
            con.commit(); con.close()
            check("a DNF book later read drops off the shelf",
                  all(b["title"] != rec for b in c.get("/api/dnf").json()["books"]))
    finally:
        os.chdir(orig_cwd)
        db_write.DB = orig_db
        shutil.rmtree(tmpd, ignore_errors=True)

    n_pass = sum(_results); n = len(_results)
    print("\n" + "=" * 60)
    print(f"  ALL {n} DNF CHECKS PASSED" if n_pass == n else f"  {n - n_pass}/{n} FAILED")
    print("=" * 60)
    return 0 if n_pass == n else 1


if __name__ == "__main__":
    raise SystemExit(main())
