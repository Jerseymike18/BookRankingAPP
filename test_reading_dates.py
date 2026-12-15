"""
test_reading_dates.py — exact start / finish days (reading_dates, 2026-12-14)
============================================================================
  * "Start reading" stamps today as the start (several books at once), takes
    the book out of Up Next, and "Stop reading" drops it; the head of Up Next
    no longer starts anything by itself;
  * adding it as read this month stamps today as its finish, and /api/books
    and the Timeline carry the reading time;
  * a book logged for an earlier month gets no finish day;
  * a reread moves the dates onto the earlier read; a rename moves them;
  * reading_days is inclusive and refuses a backwards span.

Throwaway copy of books.db; zero API spend.
Run:  python3 test_reading_dates.py     (exit 0 = pass, 1 = fail)
"""

import datetime
import os
import shutil
import sqlite3
import sys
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
    from fastapi.testclient import TestClient

    SEED = db_backend.DEFAULT_USER_ID
    src = os.path.join(PROJECT_ROOT, "books.db")
    if not os.path.exists(src):
        print("books.db not present — cannot run."); return 1
    tmpd = tempfile.mkdtemp(prefix="dates_")
    tmpdb = os.path.join(tmpd, "books.db")
    shutil.copy2(src, tmpdb)

    import backend.main as bm
    import backend.core as bcore
    bcore._COLD_FOLD_SIDECAR = os.path.join(tempfile.mkdtemp(prefix="coldfold_"), ".cold_fold_state.json")

    check("reading_days is inclusive", db_write.reading_days("2026-12-03", "2026-12-11") == 9)
    check("same-day read = 1 day", db_write.reading_days("2026-12-03", "2026-12-03") == 1)
    check("a backwards span is refused", db_write.reading_days("2026-12-11", "2026-12-03") is None)
    check("a missing day gives None", db_write.reading_days("2026-12-03", None) is None)

    today = datetime.date.today()
    orig_cwd, orig_db = os.getcwd(), db_write.DB
    try:
        os.chdir(tmpd)
        db_write.DB = tmpdb
        db_write._backed_up_this_session = True
        con = sqlite3.connect(tmpdb)
        recs = [r[0] for r in con.execute(
            "SELECT title FROM recommendations WHERE user_id=? AND done=0 ORDER BY id LIMIT 3", (SEED,))]
        con.close()
        a, b, c3 = recs

        def start_of(t):
            return db_write.reading_dates_by_title("fiction", user_id=SEED).get(t, {}).get("started_on")

        # Reading now: Start reading stamps the start; several at once.
        db_write.update_queue([a, b, c3], user_id=SEED)
        check("the top of Up Next no longer starts a book by itself", start_of(a) is None)
        check("start_reading stamps today", db_write.start_reading("fiction", a, user_id=SEED)
              and start_of(a) == today.isoformat())
        check("…and takes the book out of Up Next", a not in [t for (t,) in sqlite3.connect(tmpdb).execute(
            "SELECT title FROM read_queue WHERE user_id=?", (SEED,))])
        check("a second book can be read at the same time",
              db_write.start_reading("fiction", b, user_id=SEED)
              and {t for t, _ in db_write.reading_now("fiction", user_id=SEED)} == {a, b})
        check("starting a book twice is refused", not db_write.start_reading("fiction", a, user_id=SEED))
        check("stop_reading drops the start", db_write.stop_reading("fiction", a, user_id=SEED)
              and start_of(a) is None)
        check("stopping a book not being read is refused", not db_write.stop_reading("fiction", a, user_id=SEED))
        db_write.start_reading("fiction", a, user_id=SEED)
        with TestClient(bm.app) as cl:
            rec = cl.get("/api/read-queue").json()["recommendations"]
            r0 = next(x for x in rec if x["title"] == b)
            genre = r0["genre"]
            scores = {k: (v if v else 7.0) for k, v in r0["components"].items()}
            r = cl.post("/api/books", json={"title": b, "genre": genre, "author": r0.get("author") or "X",
                                            "scores": scores, "year_read": today.year,
                                            "read_month": today.month})
            check("adding it as read → 200", r.status_code == 200, r.text[:200])
            book = next((x for x in cl.get("/api/books").json()["books"] if x["title"] == b), None)
            check("/api/books carries start and finish",
                  book and book["started_on"] == today.isoformat() and book["finished_on"] == today.isoformat(),
                  str({k: book.get(k) for k in ("started_on", "finished_on", "reading_days")} if book else None))
            check("…and the reading time", book and book["reading_days"] == 1)
            check("finishing one leaves the other on Reading now",
                  [t for t, _ in db_write.reading_now("fiction", user_id=SEED)] == [a])

            tl = cl.get("/api/timeline").json()
            found = [x for lst in (tl.get("month_books") or {}).values()
                     for x in lst if x.get("title") == b]
            check("the Timeline carries the reading time", any(x.get("reading_days") == 1 for x in found),
                  str(found)[:160])

            # Earlier-month read: no finish day.
            db_write.start_reading("fiction", c3, user_id=SEED)
            r1 = next(x for x in rec if x["title"] == c3)
            scores = {k: (v if v else 7.0) for k, v in r1["components"].items()}
            cl.post("/api/books", json={"title": c3, "genre": r1["genre"], "author": r1.get("author") or "X",
                                        "scores": scores, "year_read": today.year - 1, "read_month": 1})
            d = db_write.reading_dates_by_title("fiction", user_id=SEED).get(c3, {})
            check("a book logged for an earlier month gets no finish day", d.get("finished_on") is None)

            # Reread moves the dates onto the earlier read.
            sc = {comp: v for cat in book["components"].values() for comp, v in cat.items()}
            cl.post(f"/api/books/{b}/reread", json={"scores": sc, "year_read": today.year, "read_month": today.month})
            d = db_write.reading_dates_by_title("fiction", user_id=SEED).get(b)
            check("a reread starts undated", d is None)
            con = sqlite3.connect(tmpdb)
            moved = con.execute("SELECT read_id FROM reading_dates WHERE user_id=? AND title=?", (SEED, b)).fetchone()
            con.close()
            check("…and the old dates sit on the earlier read", moved and moved[0] is not None)

            # ── Manual dates on an already-recorded book ──
            con = sqlite3.connect(tmpdb)
            old, oy, om = con.execute(
                "SELECT title, year_read, read_month FROM books WHERE user_id=? AND year_read IS NOT NULL "
                "AND read_month IS NOT NULL AND year_read < ? ORDER BY read_seq LIMIT 1",
                (SEED, today.year)).fetchone()
            con.close()
            fin = f"{oy:04d}-{om:02d}-15"
            r = cl.put("/api/reading-dates", json={"kind": "fiction", "title": old,
                                                   "started_on": f"{oy:04d}-{om:02d}-01", "finished_on": fin})
            check("manual dates on an old book → 200", r.status_code == 200, r.text[:200])
            check("…returns the reading time", r.json().get("reading_days") == 15)
            ob = next(x for x in cl.get("/api/books").json()["books"] if x["title"] == old)
            check("/api/books shows the manual dates", ob["reading_days"] == 15 and ob["finished_on"] == fin)
            wrong_m = f"{oy:04d}-{(om % 12) + 1:02d}-10"
            r = cl.put("/api/reading-dates", json={"kind": "fiction", "title": old, "finished_on": wrong_m})
            check("a finish outside the read month is refused", r.status_code == 422 and "month" in r.text)
            r = cl.put("/api/reading-dates", json={"kind": "fiction", "title": old,
                                                   "finished_on": f"{oy - 1:04d}-{om:02d}-10"})
            check("a finish outside the read year is refused", r.status_code == 422)
            r = cl.put("/api/reading-dates", json={"kind": "fiction", "title": old,
                                                   "started_on": fin, "finished_on": f"{oy:04d}-{om:02d}-02"})
            check("a start after the finish is refused", r.status_code == 422)
            r = cl.put("/api/reading-dates", json={"kind": "fiction", "title": old,
                                                   "started_on": (today + datetime.timedelta(days=3)).isoformat()})
            check("a future date is refused", r.status_code == 422)
            r = cl.put("/api/reading-dates", json={"kind": "fiction", "title": old, "started_on": "03/04/2020"})
            check("a malformed date is refused", r.status_code == 422)
            r = cl.put("/api/reading-dates", json={"kind": "fiction", "title": "No Such Zzq", "started_on": None})
            check("an unknown book is refused", r.status_code == 422)
            ob = next(x for x in cl.get("/api/books").json()["books"] if x["title"] == old)
            check("refused edits leave the saved dates alone", ob["reading_days"] == 15)
            r = cl.put("/api/reading-dates", json={"kind": "fiction", "title": old})
            ob = next(x for x in cl.get("/api/books").json()["books"] if x["title"] == old)
            check("both blank clears the dates", r.status_code == 200 and ob["started_on"] is None
                  and ob["reading_days"] is None)

            cl.post(f"/api/books/{b}/metadata", json={"title": b + " (R)"})
            con = sqlite3.connect(tmpdb)
            n = con.execute("SELECT COUNT(*) FROM reading_dates WHERE user_id=? AND title=?",
                            (SEED, b + " (R)")).fetchone()[0]
            con.close()
            check("a rename moves the dates", n == 1)
    finally:
        os.chdir(orig_cwd)
        db_write.DB = orig_db
        shutil.rmtree(tmpd, ignore_errors=True)

    n_pass = sum(_results); n = len(_results)
    print("\n" + "=" * 60)
    print(f"  ALL {n} READING-DATES CHECKS PASSED" if n_pass == n else f"  {n - n_pass}/{n} FAILED")
    print("=" * 60)
    return 0 if n_pass == n else 1


if __name__ == "__main__":
    raise SystemExit(main())
