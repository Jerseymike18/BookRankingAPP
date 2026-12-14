"""
test_rereads.py — rereads (book_reads, owner-authorized 2026-12-14)
===================================================================
Guards the reread model:
  * POST …/books/{title}/reread moves the current scores, year and month into
    book_reads and makes the new ones the book's own, atomically; read_seq and
    the rest of the row are kept; other books' WAs are untouched.
  * GET …/books/{title}/reads returns the earlier read, and its WA (today's
    weights, the engine's own roll-up) equals the book's WA before the reread.
  * /api/books carries `earlier_reads`; /api/stats per_year and /api/timeline
    count the book in BOTH years; the timeline flags the latest read `reread`.
  * a rename cascades to book_reads; a delete keeps the history, so Undo
    (restore) brings it straight back.
  * invalid input is refused with nothing written; another tenant sees nothing.
  * nonfiction mirrors it.

Runs against a throwaway copy of books.db (zero API spend).
Run:  python3 test_rereads.py     (exit 0 = pass, 1 = fail)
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
    OTHER = "test-other-user-rereads"
    src = os.path.join(PROJECT_ROOT, "books.db")
    if not os.path.exists(src):
        print("books.db not present — cannot run rereads test."); return 1
    tmpd = tempfile.mkdtemp(prefix="rereads_")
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
        db_write._book_reads_ensured = False
        db_write._ensure_book_reads()
        con = sqlite3.connect(tmpdb)
        con.execute("DELETE FROM book_reads")
        # A 2025 book with a month, so the reread lands in a different year.
        title, old_year, old_month, old_seq = con.execute(
            "SELECT title, year_read, read_month, read_seq FROM books WHERE user_id=? "
            "AND year_read=2025 AND read_month IS NOT NULL ORDER BY read_seq LIMIT 1", (SEED,)).fetchone()
        con.commit(); con.close()

        with TestClient(bm.app) as c:
            before = {b["title"]: b for b in c.get("/api/books").json()["books"]}
            stats_before = {r["year"]: r["fiction"] for r in c.get("/api/stats").json()["per_year"]}
            old = before[title]
            old_scores = {comp: v for cat in old["components"].values() for comp, v in cat.items()}
            new_scores = {k: (min(10.0, round(v + 0.5, 1)) if v else v) for k, v in old_scores.items()}

            # ── refused input writes nothing ──
            bad = dict(new_scores); bad.pop("Plot")
            r = c.post(f"/api/books/{title}/reread", json={"scores": bad, "year_read": 2026, "read_month": 11})
            check("a reread missing a required score is refused (422)", r.status_code == 422, r.text[:120])
            r = c.post("/api/books/No Such Book Zzq/reread", json={"scores": new_scores, "year_read": 2026})
            check("a reread of an unknown title is refused (422)", r.status_code == 422, r.text[:120])
            con = sqlite3.connect(tmpdb)
            check("nothing was written by the refused rereads",
                  con.execute("SELECT COUNT(*) FROM book_reads").fetchone()[0] == 0)
            con.close()

            # ── the reread ──
            r = c.post(f"/api/books/{title}/reread", json={"scores": new_scores, "year_read": 2026, "read_month": 11})
            check("POST /api/books/{title}/reread → 200", r.status_code == 200, r.text[:200])

            con = sqlite3.connect(tmpdb)
            row = con.execute("SELECT year_read, read_month, read_seq, \"Plot\" FROM books WHERE user_id=? AND title=?",
                              (SEED, title)).fetchone()
            hist = con.execute("SELECT year_read, read_month FROM book_reads WHERE user_id=? AND kind='fiction' AND title=?",
                               (SEED, title)).fetchall()
            con.close()
            check("the book's row now holds the new read (year, month, scores)",
                  row[0] == 2026 and row[1] == 11 and abs(row[3] - new_scores["Plot"]) < 1e-9, str(row))
            check("reading order (read_seq) is kept", row[2] == old_seq, f"{row[2]} vs {old_seq}")
            check("the earlier read is in book_reads with its year and month",
                  hist == [(old_year, old_month)], str(hist))

            after = {b["title"]: b for b in c.get("/api/books").json()["books"]}
            check("/api/books carries earlier_reads",
                  after[title]["earlier_reads"] == [{"year_read": old_year, "read_month": old_month}],
                  str(after[title].get("earlier_reads")))
            check("the reread book's WA changed", after[title]["wa"] != old["wa"])
            check("every other book's WA is untouched",
                  all(after[t]["wa"] == before[t]["wa"] for t in before if t != title))

            reads = c.get(f"/api/books/{title}/reads").json()["reads"]
            check("GET …/reads returns the one earlier read", len(reads) == 1 and reads[0]["year_read"] == old_year)
            check("the earlier read's WA equals the book's WA before the reread",
                  reads and abs(reads[0]["wa"] - old["wa"]) < 1e-3, f"{reads[0]['wa'] if reads else None} vs {old['wa']}")

            # ── both years ──
            stats_after = {r["year"]: r["fiction"] for r in c.get("/api/stats").json()["per_year"]}
            check("Stats per_year counts the book in both years",
                  stats_after.get(old_year) == stats_before.get(old_year)
                  and stats_after.get(2026) == stats_before.get(2026, 0) + 1,
                  f"{stats_before} → {stats_after}")
            tl = c.get("/api/timeline").json()
            old_list = tl["month_books"].get(f"{old_year}-{old_month}", [])
            new_list = tl["month_books"].get("2026-11", [])
            check("the timeline lists it in the earlier read's month (plain title)",
                  any(b["title"] == title and not b.get("reread") for b in old_list))
            check("…and in the reread's month, flagged reread",
                  any(b["title"] == title and b.get("reread") for b in new_list))
            check("no timeline title carries the internal copy marker",
                  all(bcore._READ_MARK not in b["title"] for lst in tl["month_books"].values() for b in lst))

            # ── tenant isolation ──
            bm.app.dependency_overrides[auth.get_current_user_id] = lambda: OTHER
            try:
                check("another reader cannot read the history (404)",
                      c.get(f"/api/books/{title}/reads").status_code == 404)
            finally:
                bm.app.dependency_overrides.pop(auth.get_current_user_id, None)

            # ── rename cascades; delete keeps; restore brings it back ──
            renamed = title + " (Renamed)"
            r = c.post(f"/api/books/{title}/metadata", json={"title": renamed})
            check("rename → 200", r.status_code == 200, r.text[:160])
            check("the history follows a rename",
                  len(c.get(f"/api/books/{renamed}/reads").json()["reads"]) == 1)
            snap = c.delete(f"/api/books/{renamed}").json()["restore"]
            check("a deleted book drops out of Stats' earlier-year count",
                  {r["year"]: r["fiction"] for r in c.get("/api/stats").json()["per_year"]}.get(old_year)
                  == stats_before.get(old_year) - 1)
            r = c.post("/api/books/restore", json=snap)
            restored = {b["title"]: b for b in c.get("/api/books").json()["books"]}.get(renamed)
            check("Undo of the delete brings the history straight back",
                  r.status_code == 200 and restored and len(restored["earlier_reads"]) == 1)

            # ── nonfiction ──
            nf = c.get("/api/nonfiction/books").json()["books"]
            if nf:
                b = nf[0]
                sc = {comp: v for cat in b["components"].values() for comp, v in cat.items()}
                r = c.post(f"/api/nonfiction/books/{b['title']}/reread",
                           json={"scores": sc, "year_read": 2026, "read_month": 12})
                check("nonfiction reread → 200", r.status_code == 200, r.text[:200])
                nreads = c.get(f"/api/nonfiction/books/{b['title']}/reads").json()["reads"]
                check("nonfiction history has the earlier read, same WA (same scores)",
                      len(nreads) == 1 and b["wa"] is not None and abs(nreads[0]["wa"] - b["wa"]) < 1e-3,
                      str(nreads[:1])[:160])
    finally:
        os.chdir(orig_cwd)
        db_write.DB = orig_db
        db_write._book_reads_ensured = False
        shutil.rmtree(tmpd, ignore_errors=True)

    n_pass = sum(_results); n = len(_results)
    print("\n" + "=" * 60)
    print(f"  ALL {n} REREAD CHECKS PASSED" if n_pass == n else f"  {n - n_pass}/{n} FAILED")
    print("=" * 60)
    return 0 if n_pass == n else 1


if __name__ == "__main__":
    raise SystemExit(main())
