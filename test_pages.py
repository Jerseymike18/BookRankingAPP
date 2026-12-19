"""PAGE COUNTS — book_pages, the Open Library pick, the fill and the API.

  * pick_pages: exact title (subtitle / article / case ignored) + an author
    surname; the work with the most editions wins, so an omnibus never does;
  * set_book_pages validates (whole number 1–20,000), only for a book in the
    library or on To-Read, and a lookup never overwrites the reader's count;
  * a miss is recorded ("none") so it isn't asked again; blank clears;
  * the count carries from a to-read book to the book it becomes, and follows
    a rename;
  * /api/books and /api/read-queue carry `pages`; PUT /api/pages; the fill
    endpoint looks up only books never looked up (lookups stubbed — no network);
  * the engine is untouched.
Runs on a temp copy of books.db.
"""
import io
import os
import shutil
import sys
import tempfile
import time
from contextlib import redirect_stdout

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
FAILS = []
COUNT = [0]


def check(name, ok, detail=""):
    COUNT[0] += 1
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail and not ok else ""))
    if not ok:
        FAILS.append(name)


def quiet(fn, *a, **kw):
    with redirect_stdout(io.StringIO()):
        return fn(*a, **kw)


def main():
    print("PAGE COUNTS — Open Library pick, storage, fill, API")
    import pages_lookup as pl
    docs = [
        {"title": "Dune, Dune Messiah, Children of Dune", "author_name": ["Frank Herbert"],
         "number_of_pages_median": 920, "edition_count": 15},
        {"title": "Children of Dune", "author_name": ["Frank Herbert"], "number_of_pages_median": 504,
         "edition_count": 77},
        {"title": "Children of Dune", "author_name": ["Frank Herbert"], "number_of_pages_median": 300,
         "edition_count": 2},
        {"title": "Children of Dune", "author_name": ["Someone Else"], "number_of_pages_median": 99,
         "edition_count": 500},
    ]
    check("pick: the exact title with the most editions, by the author", pl.pick_pages(docs, "Children of Dune", "Frank Herbert") == 504)
    check("pick: case / article / subtitle ignored",
          pl.pick_pages([{"title": "The Way of Kings", "author_name": ["Brandon Sanderson"],
                          "number_of_pages_median": 1008, "edition_count": 9}],
                        "way of kings: The Stormlight Archive", "Brandon Sanderson") == 1008)
    check("pick: a suffix like Jr. doesn't block the author match",
          pl.pick_pages([{"title": "A Canticle for Leibowitz", "author_name": ["Walter M. Miller"],
                          "number_of_pages_median": 320, "edition_count": 40}],
                        "A Canticle for Leibowitz", "Walter M. Miller Jr.") == 320)
    check("pick: no match → None", pl.pick_pages(docs, "Dune Messiah", "Frank Herbert") is None)
    one = lambda title, author, pages=100, eds=5: [{"title": title, "author_name": author,
                                                     "number_of_pages_median": pages, "edition_count": eds}]
    check("pick: an apostrophe is dropped, never spaced",
          pl._norm("Ender's Game") == "enders game" == pl._norm("Ender\u2019s Game")
          and pl.pick_pages(one("Ender\u2019s Game", ["Orson Scott Card"], 349), "Ender's Game", "Orson Scott Card") == 349)
    check("pick: Open Library's series prefix is looked past",
          pl.pick_pages(one("Star Wars - Thrawn Trilogy - Heir to the Empire", ["Timothy Zahn"], 410),
                        "Heir to the Empire", "Timothy Zahn") == 410)
    check("pick: the surname may sit anywhere in the catalogue's name",
          pl.pick_pages(one("Don Quixote", ["Miguel de Cervantes Saavedra"], 668), "Don Quixote", "Miguel de Cervantes") == 668)
    check("pick: spacing is ignored (Light Bringer = Lightbringer)",
          pl.pick_pages(one("Light Bringer", ["Pierce Brown"], 682), "Lightbringer", "Pierce Brown") == 682)
    check("pick: a different book in the series is still no match",
          pl.pick_pages(one("Star Wars - Thrawn Trilogy - The Last Command", ["Timothy Zahn"], 432),
                        "Heir to the Empire", "Timothy Zahn") is None)
    check("pick: the query keeps the title as written",
          pl._query_title("Ender's Game: Special Edition") == "Ender's Game")

    import shelf_export as se
    r = se.build_rows(read=[{"title": "A", "author": "B", "score": 8.0, "year_read": 2026, "pages": 504}],
                      to_read=[{"title": "C", "author": "D", "pages": None}])
    check("export: Number of Pages carries a real count, blank without one",
          [x["Number of Pages"] for x in r] == ["504", ""], str([x["Number of Pages"] for x in r]))

    tmp = tempfile.mkdtemp()
    shutil.copy2("books.db", os.path.join(tmp, "books.db"))
    import db_write
    import db_backend
    db_write.DB = os.path.join(tmp, "books.db")
    db_write._backed_up_this_session = True
    import backend.core as bcore
    bcore._COLD_FOLD_SIDECAR = os.path.join(tmp, "cold.json")
    SEED = db_backend.DEFAULT_USER_ID

    import sqlite3
    con = sqlite3.connect(db_write.DB)
    read = con.execute("SELECT title FROM books WHERE user_id=? LIMIT 1", (SEED,)).fetchone()[0]
    rec = con.execute("SELECT title, author FROM recommendations WHERE user_id=? AND done=0 LIMIT 1",
                      (SEED,)).fetchone()
    con.close()

    check("set: a manual count saves", quiet(db_write.set_book_pages, "fiction", read, 412, user_id=SEED)
          and db_write.pages_by_title("fiction", user_id=SEED).get(read) == 412)
    for bad in (0, -3, 20001, 3.5, "abc", True):
        check(f"set: refuses {bad!r}", not quiet(db_write.set_book_pages, "fiction", read, bad, user_id=SEED))
    check("set: refuses an unknown book", not quiet(db_write.set_book_pages, "fiction", "No Such Book Zz", 100, user_id=SEED))
    check("lookup never overwrites the reader's count",
          not db_write.record_looked_up_pages("fiction", read, 999, user_id=SEED)
          and db_write.pages_by_title("fiction", user_id=SEED)[read] == 412)
    check("blank clears", quiet(db_write.set_book_pages, "fiction", read, None, user_id=SEED)
          and read not in db_write.pages_by_title("fiction", user_id=SEED))
    db_write.record_looked_up_pages("fiction", rec[0], None, user_id=SEED)
    missing = {(k, t) for k, t, _ in db_write.books_missing_pages(user_id=SEED)}
    check("a miss is recorded, so it isn't asked again", ("fiction", rec[0]) not in missing)
    check("…unless the lookup improved after it: an older miss is asked once more",
          ("fiction", rec[0]) in {(k, t) for k, t, _ in db_write.books_missing_pages(
              user_id=SEED, retry_misses_before="2999-01-01T00:00:00+00:00")}
          and ("fiction", rec[0]) not in {(k, t) for k, t, _ in db_write.books_missing_pages(
              user_id=SEED, retry_misses_before="2000-01-01T00:00:00+00:00")})
    check("a cleared book is asked again", ("fiction", read) in missing)

    import auth
    import backend.main as bm
    from fastapi.testclient import TestClient
    calls = []
    import backend.pages_fill as pf
    pf.PAUSE_S = 0
    pl_lookup = pl.lookup_pages
    pl.lookup_pages = lambda t, a: (calls.append(t), 321)[1]
    pf_cutoff = pl.MISS_RETRY_BEFORE
    pl.MISS_RETRY_BEFORE = "2000-01-01T00:00:00+00:00"   # only never-looked-up books here
    try:
        with TestClient(bm.app) as c:
            before = {b["title"]: b["wa"] for b in c.get("/api/books").json()["books"]}
            r = c.put("/api/pages", json={"kind": "fiction", "title": read, "pages": 777})
            check("PUT /api/pages saves", r.status_code == 200, r.text[:120])
            r = c.put("/api/pages", json={"kind": "fiction", "title": read, "pages": 0})
            check("PUT /api/pages 422s on a bad count", r.status_code == 422)
            books = c.get("/api/books").json()["books"]
            check("/api/books carries pages", next(b for b in books if b["title"] == read)["pages"] == 777)
            check("engine untouched: every WA identical", {b["title"]: b["wa"] for b in books} == before)
            # a to-read book's count, then it's read: the count carries over.
            two = [x["title"] for x in c.get("/api/read-queue?blurbs=0").json()["recommendations"][:3]]
            quiet(db_write.set_book_pages, "fiction", two[1], 250, user_id=SEED)
            rq = c.get("/api/read-queue?blurbs=0").json()["recommendations"]
            check("/api/read-queue carries pages", next(x for x in rq if x["title"] == two[1])["pages"] == 250)
            # Give the disposable ledger a genuine gap even after a full snapshot refresh.
            quiet(db_write.set_book_pages, "fiction", two[0], None, user_id=SEED)
            n_missing = len(db_write.books_missing_pages(user_id=SEED))
            r = c.post("/api/pages/fill").json()
            check("fill reports what's missing", r["missing"] == n_missing and r["running"], str(r))
            for _ in range(200):
                if SEED not in pf._running:
                    break
                time.sleep(0.05)
            check("fill looked up exactly the books never looked up", len(calls) == n_missing,
                  f"{len(calls)} vs {n_missing}")
            check("…and left the reader's own counts alone",
                  db_write.pages_by_title("fiction", user_id=SEED)[read] == 777)
            check("nothing left to fill", c.post("/api/pages/fill").json() == {"missing": 0, "running": False})
            # rename follows
            quiet(db_write.update_book_metadata, read, "books", {"title": read + " (Renamed)"}, user_id=SEED)
            check("a rename keeps the count", db_write.pages_by_title("fiction", user_id=SEED).get(read + " (Renamed)") == 777)
    finally:
        pl.lookup_pages = pl_lookup
        pl.MISS_RETRY_BEFORE = pf_cutoff
        shutil.rmtree(tmp, ignore_errors=True)

    print(f"  ALL {COUNT[0]} PAGE CHECKS PASSED" if not FAILS else f"  {len(FAILS)} FAILED")
    return 1 if FAILS else 0


if __name__ == "__main__":
    raise SystemExit(main())
