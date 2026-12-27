"""
test_save_already_listed.py — predicting a book that is already saved.

Predict saves each book as it is scored. For a book on To-Read already the save is refused,
and the page turns that exact answer (core.ALREADY_LISTED) into a link to it. Pinned here:
  1. Both tracks say "Already in To-Read." for a live row, and leave it unchanged.
  2. A book that was finished, or given up on, isn't on To-Read, so it never says so.
  3. Another reader's copy doesn't count.
  4. The page compares against the same words.

Runs in a throwaway directory. No network, no API key.
Run:  python3 test_save_already_listed.py     (exit 0 = pass, 1 = fail)
"""
import contextlib
import io
import os
import shutil
import sqlite3
import sys
import tempfile

ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ROOT)
FAILED = []


def check(name, ok, detail=""):
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f"  — {detail}" if detail else ""))
    if not ok:
        FAILED.append(name)


def run():
    print("\n=== SAVING A BOOK THAT IS ALREADY THERE ===\n")
    import auth
    import backend.main as bm
    import backend.core as core
    import db_backend
    import db_write
    from fastapi.testclient import TestClient

    tmp = tempfile.mkdtemp(prefix="already_listed_")
    shutil.copy2(os.path.join(ROOT, "books.db"), tmp)
    seed, other = db_backend.DEFAULT_USER_ID, "a0000000-0000-0000-0000-0000000000cc"
    old = (os.getcwd(), db_write.DB, db_write._backup_once, core._ground_executor, core._COLD_FOLD_SIDECAR,
           core._rp, core.submit_metadata)
    try:
        os.chdir(tmp)
        db_write.DB = os.path.join(tmp, "books.db")
        db_write._backup_once = lambda *a, **k: None
        core._ground_executor = None
        core._COLD_FOLD_SIDECAR = type(old[4])(os.path.join(tmp, "fold.json"))
        core._cold_fold_done, done = (lambda uid: True), core._cold_fold_done
        core.submit_metadata = lambda *a, **k: None
        bm.app.dependency_overrides[auth.get_current_user_id] = lambda: seed
        bm.app.dependency_overrides[auth.get_current_user_metadata] = lambda: {}
        genre = sqlite3.connect(db_write.DB).execute("SELECT genre FROM books LIMIT 1").fetchone()[0]
        tracks = {
            "fiction": ("/api/recommendations", "recommendations", genre, db_write.FICTION_COMPONENTS),
            "nonfiction": ("/api/nonfiction/recommendations", "nonfiction_recommendations", "Nonfiction",
                           db_write.NONFICTION_COMPONENTS),
        }
        cl = TestClient(bm.app)

        def save(kind, title, score=7.0):
            url, _, g, comps = tracks[kind]
            return cl.post(url, json=dict(title=title, author="Nobody Sample", genre=g, words=90000,
                                          blurb="b", keywords="k", scores={c: score for c in comps}))

        for kind, (url, table, g, comps) in tracks.items():
            def rows(title):
                with contextlib.closing(sqlite3.connect(db_write.DB)) as con:
                    return con.execute(f'SELECT user_id, "{comps[0]}" FROM {table} WHERE title=?', (title,)).fetchall()

            first = save(kind, "Listed Sample")
            again = save(kind, "Listed Sample", 3.0)
            check(f"{kind}: a book on the list says so", first.status_code == 200 and again.status_code == 422
                  and again.json()["detail"] == core.ALREADY_LISTED, f"{first.status_code} {again.text}")
            check(f"{kind}: …and its saved prediction is unchanged", rows("Listed Sample") == [(seed, 7.0)])

            save(kind, "Finished Sample")
            save(kind, "Abandoned Sample")
            with contextlib.redirect_stdout(io.StringIO()):
                (db_write.set_done if kind == "fiction" else db_write.set_nonfiction_done)(
                    "Finished Sample", True, user_id=seed)
                db_write.mark_dnf(kind, "Abandoned Sample", 2026, user_id=seed)
            for t in ("Finished Sample", "Abandoned Sample"):
                r = save(kind, t)
                check(f"{kind}: {t.split()[0].lower()} is refused without claiming that", r.status_code == 422
                      and r.json()["detail"] != core.ALREADY_LISTED, r.text)

            bm.app.dependency_overrides[auth.get_current_user_id] = lambda: other
            check(f"{kind}: another reader can still save it", save(kind, "Listed Sample").status_code == 200)
            bm.app.dependency_overrides[auth.get_current_user_id] = lambda: seed

        with open(os.path.join(ROOT, "frontend", "lib", "to-read-link.ts")) as f:
            check("the page looks for the same words", f'ALREADY_LISTED = "{core.ALREADY_LISTED}"' in f.read())
    finally:
        bm.app.dependency_overrides.clear()
        os.chdir(old[0])
        db_write.DB, db_write._backup_once, core._ground_executor, core._COLD_FOLD_SIDECAR = old[1:5]
        core.submit_metadata = old[6]
        with contextlib.suppress(NameError):
            core._cold_fold_done = done
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"\n{'ALL PASS' if not FAILED else 'FAILED: ' + '; '.join(FAILED)}\n")
    return 1 if FAILED else 0


if __name__ == "__main__":
    sys.exit(run())
