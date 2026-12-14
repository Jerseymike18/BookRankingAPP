"""
test_notes.py — private book notes (book_notes, owner-authorized 2026-12-14)
============================================================================
Notes are PRIVATE and one per read. This guards:
  * PUT/GET /api/notes round trip; a blank note clears; over-long and unknown
    books are refused.
  * on local SQLite they live in private.db beside books.db, NEVER in books.db
    (books.db is committed to a public repo and refreshed from live).
  * no public-facing payload carries them: /api/books has no note field, and a
    library export only includes them when built for the reader's own export.
  * another reader sees nothing.
  * a reread moves the current note onto the earlier read; a rename moves the
    notes; a delete keeps them, so Undo brings them back.

Runs against a throwaway copy of books.db (zero API spend).
Run:  python3 test_notes.py     (exit 0 = pass, 1 = fail)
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
    OTHER = "test-other-user-notes"
    src = os.path.join(PROJECT_ROOT, "books.db")
    if not os.path.exists(src):
        print("books.db not present — cannot run notes test."); return 1
    tmpd = tempfile.mkdtemp(prefix="notes_")
    tmpdb = os.path.join(tmpd, "books.db")
    shutil.copy2(src, tmpdb)

    import backend.main as bm
    import backend.core as bcore  # noqa: E402
    import backend.routers.profiles as r_profiles
    bcore._COLD_FOLD_SIDECAR = os.path.join(tempfile.mkdtemp(prefix="coldfold_"), ".cold_fold_state.json")

    orig_cwd = os.getcwd()
    orig_db = db_write.DB
    try:
        os.chdir(tmpd)
        db_write.DB = tmpdb
        db_write._backed_up_this_session = True    # never touch the real books.db
        con = sqlite3.connect(tmpdb)
        title = con.execute("SELECT title FROM books WHERE user_id=? AND year_read=2025 "
                            "ORDER BY read_seq LIMIT 1", (SEED,)).fetchone()[0]
        con.close()
        NOTE = "Slow first half, devastating last 100 pages."

        with TestClient(bm.app) as c:
            r = c.put("/api/notes", json={"kind": "fiction", "title": title, "note": NOTE})
            check("PUT /api/notes → 200", r.status_code == 200, r.text[:160])
            got = c.get("/api/notes", params={"kind": "fiction", "title": title}).json()
            check("GET returns the note on the current read", got["note"] == NOTE, str(got)[:160])

            check("notes live in private.db, beside books.db",
                  os.path.exists(os.path.join(tmpd, "private.db")))
            con = sqlite3.connect(tmpdb)
            in_books_db = con.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='book_notes'").fetchone()
            con.close()
            check("books.db (public) has no book_notes table", in_books_db is None)
            check("private.db is gitignored",
                  "private.db" in open(os.path.join(PROJECT_ROOT, ".gitignore")).read().split())

            r = c.put("/api/notes", json={"kind": "fiction", "title": title, "note": "x" * 10_001})
            check("an over-long note is refused (422)", r.status_code == 422)
            r = c.put("/api/notes", json={"kind": "fiction", "title": "No Such Book Zzq", "note": "hi"})
            check("a note on an unknown book is refused (422)", r.status_code == 422)

            books = c.get("/api/books").json()["books"]
            check("/api/books carries no note text",
                  all("note" not in b for b in books) and NOTE not in c.get("/api/books").text)

            own = r_profiles._library_export(SEED, "t", include_notes=True)["csv"]
            public = r_profiles._library_export(SEED, "t")["csv"]
            check("the reader's own export includes the note (Private Notes)", NOTE in own)
            check("an export built for anyone else does not", NOTE not in public)

            bm.app.dependency_overrides[auth.get_current_user_id] = lambda: OTHER
            try:
                g = c.get("/api/notes", params={"kind": "fiction", "title": title}).json()
                check("another reader sees no note", g["note"] is None and not g["reads"])
            finally:
                bm.app.dependency_overrides.pop(auth.get_current_user_id, None)

            # ── reread: the current note moves to the earlier read ──
            b = next(x for x in books if x["title"] == title)
            sc = {comp: v for cat in b["components"].values() for comp, v in cat.items()}
            r = c.post(f"/api/books/{title}/reread", json={"scores": sc, "year_read": 2026, "read_month": 12})
            check("reread → 200", r.status_code == 200, r.text[:160])
            got = c.get("/api/notes", params={"kind": "fiction", "title": title}).json()
            reads = c.get(f"/api/books/{title}/reads").json()["reads"]
            check("after a reread the new read starts with no note", got["note"] is None)
            check("…and the old note sits on the earlier read",
                  reads and got["reads"].get(reads[0]["id"]) == NOTE, str(got)[:160])
            r = c.put("/api/notes", json={"kind": "fiction", "title": title, "note": "Better the second time.",
                                          "read_id": None})
            check("the new read takes its own note", r.status_code == 200)

            # ── rename moves notes; delete keeps; restore brings back ──
            renamed = title + " (Renamed)"
            c.post(f"/api/books/{title}/metadata", json={"title": renamed})
            got = c.get("/api/notes", params={"kind": "fiction", "title": renamed}).json()
            check("a rename moves both notes", got["note"] == "Better the second time." and len(got["reads"]) == 1,
                  str(got)[:160])
            snap = c.delete(f"/api/books/{renamed}").json()["restore"]
            c.post("/api/books/restore", json=snap)
            got = c.get("/api/notes", params={"kind": "fiction", "title": renamed}).json()
            check("Undo of a delete keeps the notes", got["note"] == "Better the second time.")

            r = c.put("/api/notes", json={"kind": "fiction", "title": renamed, "note": "   "})
            got = c.get("/api/notes", params={"kind": "fiction", "title": renamed}).json()
            check("a blank note clears it", r.status_code == 200 and got["note"] is None)
    finally:
        os.chdir(orig_cwd)
        db_write.DB = orig_db
        shutil.rmtree(tmpd, ignore_errors=True)

    n_pass = sum(_results); n = len(_results)
    print("\n" + "=" * 60)
    print(f"  ALL {n} NOTES CHECKS PASSED" if n_pass == n else f"  {n - n_pass}/{n} FAILED")
    print("=" * 60)
    return 0 if n_pass == n else 1


if __name__ == "__main__":
    raise SystemExit(main())
