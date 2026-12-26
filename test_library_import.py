"""
test_library_import.py — the library import reads a Goodreads OR a StoryGraph export
====================================================================================
  * the site is told from the header row; any other file is refused in plain words.
  * the Goodreads path is parse_goodreads_csv's output, unchanged.
  * StoryGraph: quarter stars kept, the latest of several reads, partial dates,
    extra editions (no status) and duplicates counted, paused -> to-read.
  * a did-not-finish book is committed to the DNF shelf, never to To-Read; one with
    no year is held back rather than half-written.
  * an imported book dated only by year is saved with no month, not this month.

testdata/*.csv are INVENTED (this repo is public: never commit a real export).
Throwaway copy of books.db; zero API spend.
Run:  python3 test_library_import.py     (exit 0 = pass, 1 = fail)
"""

import datetime
import os
import shutil
import sqlite3
import sys
import tempfile

os.environ["IMPORT_AUTOENRICH"] = "0"      # no classifier: zero spend

PROJECT_ROOT = os.path.dirname(os.path.abspath(__file__))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

import goodreads_import as gi
import library_csv as lc

_results = []


def check(name, condition, detail=""):
    _results.append(bool(condition))
    print(f"  [{'PASS' if condition else 'FAIL'}] {name}" + (f"  — {detail}" if detail else ""))
    return bool(condition)


def sample(name):
    with open(os.path.join(PROJECT_ROOT, "testdata", name), encoding="utf-8") as f:
        return f.read()


def test_parse(gr, sg):
    print("\n  which site")
    check("Goodreads told from its header", lc.detect_format(gr) == "goodreads")
    check("StoryGraph told from its header", lc.detect_format(sg) == "storygraph")
    check("a BOM and bytes make no difference",
          lc.detect_format(b"\xef\xbb\xbf" + sg.encode()) == "storygraph")
    check("an old Goodreads export (Bookshelves only) is still Goodreads",
          lc.detect_format("Title,Author,Bookshelves\nX,Y,read\n") == "goodreads")
    for label, text in (("another CSV", "Date,Amount\n2024/01/01,3\n"), ("an empty file", ""),
                        ("a title list", "Title,Author\nX,Y\n"), ("not a CSV", "<html>")):
        try:
            lc.parse_library_csv(text)
            check(f"{label} is refused", False)
        except lc.UnrecognisedExport as e:
            check(f"{label} is refused", "Goodreads or StoryGraph" in str(e))

    print("\n  Goodreads")
    source, rows, summary = lc.parse_library_csv(gr)
    check("same rows and summary as parse_goodreads_csv",
          source == "goodreads" and (rows, summary) == gi.parse_goodreads_csv(gr))
    check("rows as expected",
          [(r["title"], r["shelf"], r["series_number"], r["goodreads_rating"], r["year_read"],
            r["read_month"], r["words"]) for r in rows]
          == [("The Glass Harbour", "read", 2.5, 4, 2021, 7, 60000),
              ("Winter Ledger", "to-read", None, None, None, None, None),
              ("Paper Lighthouse", "currently-reading", None, None, None, None, 93000)],
          str(rows))
    check("an unknown shelf is counted", summary["dropped_bad_shelf"] == 1)

    print("\n  StoryGraph")
    source, rows, s = lc.parse_library_csv(sg)
    by = {r["title"]: r for r in rows}
    when = {t: (r["year_read"], r["read_month"]) for t, r in by.items()}
    check("same row shape as Goodreads", set(rows[0]) == set(gi.parse_goodreads_csv(gr)[0][0]))
    check("shelves", s["by_shelf"] == {"read": 3, "did-not-finish": 2, "to-read": 2,
                                       "currently-reading": 1}, str(s["by_shelf"]))
    check("paused goes to to-read", by["Halfway Island"]["shelf"] == "to-read")
    check("quarter stars kept", by["The Lantern Coast"]["goodreads_rating"] == 4.75
          and by["Salt and Cedar"]["goodreads_rating"] == 3.25)
    check("blank rating is unrated", by["A Year of Rivers"]["goodreads_rating"] is None)
    check("a rating outside 0-5 is unrated",
          [lc._star_rating(v) for v in ("0", "5", "7.5", "nan", "x")] == [None, 5.0, None, None, None])
    check("review kept", by["The Lantern Coast"]["goodreads_review"] == "Loved the ending, and the storm.")
    check("first author kept", by["Salt and Cedar"]["author"] == "Ben Sample")
    check("one read: its finish, not its start", when["The Lantern Coast"] == (2024, 3))
    check("several reads: the latest, and counted",
          when["Salt and Cedar"] == (2023, 12) and s["rereads"] == 1)
    check("a year alone has no month", when["A Year of Rivers"] == (2018, None))
    check("an open read has no finish", when["The Clockmaker's Debt"] == (None, None))
    check("DNF dated by when it was abandoned", when["The Unlit Room"] == (2025, 2))
    check("undated DNF takes the year added, no month, and is counted",
          when["Nine Slow Doors"] == (2022, None) and s["dnf_year_guessed"] == 1)
    check("extra edition and duplicate counted",
          (s["total_data_rows"], s["kept"], s["dropped_bad_shelf"], s["dropped_dupe_in_csv"])
          == (10, 8, 1, 1), str(s))
    check("reads listed out of order: still the latest",
          lc._finish_dates("2022/05/01-2022/05/09, 2019, 2020/02") == [(2022, 5, 9), (2019, 0, 0), (2020, 2, 0)])
    check("a reordered header still parses", lc.parse_library_csv(
        "Read Status,Title\nread,Moved Columns\n")[1][0]["title"] == "Moved Columns")


def test_flow(gr, sg):
    import auth  # noqa: F401  (backend import order)
    import db_backend
    import db_write
    from fastapi.testclient import TestClient

    print("\n  upload -> review -> commit")
    tmpd = tempfile.mkdtemp(prefix="libimport_")
    tmpdb = os.path.join(tmpd, "books.db")
    shutil.copy2(os.path.join(PROJECT_ROOT, "books.db"), tmpdb)
    import backend.main as bm
    import backend.core as bcore
    bcore._COLD_FOLD_SIDECAR = os.path.join(tmpd, ".cold_fold_state.json")
    uid = db_backend.DEFAULT_USER_ID
    orig_cwd, orig_db = os.getcwd(), db_write.DB
    try:
        os.chdir(tmpd)
        db_write.DB = tmpdb
        db_write._backed_up_this_session = True
        db_write._import_staging_ensured = False
        with TestClient(bm.app) as c:
            def upload(text):
                return c.post("/api/import/goodreads", json={"csv_text": text})

            r = upload("Date,Amount\n2024/01/01,3\n")
            check("an unrecognised file → 422 with the plain message",
                  r.status_code == 422 and "Goodreads or StoryGraph" in r.json()["detail"], r.text[:160])

            r = upload(gr).json()
            check("Goodreads upload staged", (r["source"], r["staged"]) == ("goodreads", 3), str(r))

            r = upload(sg).json()
            check("StoryGraph upload staged", (r["source"], r["staged"]) == ("storygraph", 8), str(r))
            batch = r["batch_id"]
            rows = c.get(f"/api/import/staging?batch_id={batch}").json()["rows"]
            check("staged rows say where they came from", {x["source"] for x in rows} == {"storygraph"})
            check("quarter stars survive staging",
                  next(x for x in rows if x["title"] == "The Lantern Coast")["goodreads_rating"] == 4.75)
            check("the same file again stages nothing", upload(sg).json()["staged"] == 0)

            # Classify by hand, as the review page does; clear one DNF year.
            nf_genre = db_write.list_valid_genres(uid, "nonfiction")[0]
            for x in rows:
                nonfiction = x["title"] == "The Unlit Room"
                fields = {"kind": "nonfiction" if nonfiction else "fiction",
                          "genre": nf_genre if nonfiction else "Epic Fantasy"}
                if x["title"] == "Nine Slow Doors":
                    fields["year_read"] = None
                    slow = x["id"]
                r = c.put(f"/api/import/staging/{x['id']}", json=fields)
                assert r.status_code == 200, r.text
            res = c.post("/api/import/commit", json={"batch_id": batch}).json()
            check("commit: 3 predictions, 1 DNF, 3 read books waiting",
                  (res["committed"], res["dnf"], res["backlog"]) == (3, 1, 3), str(res))
            check("a DNF with no year is held back and says why",
                  [x["title"] for x in res["skipped"]] == ["Nine Slow Doors"]
                  and "year" in res["skipped"][0]["reason"], str(res["skipped"]))
            con = sqlite3.connect(tmpdb)
            half = con.execute("SELECT 1 FROM recommendations WHERE title='Nine Slow Doors'").fetchone()
            con.close()
            check("… without leaving it on To-Read", half is None)

            c.put(f"/api/import/staging/{slow}", json={"year_read": 2022})
            res = c.post("/api/import/commit", json={"batch_id": batch}).json()
            check("with its year it commits", (res["committed"], res["dnf"]) == (0, 1), str(res))
            shelf = {(b["title"], b["kind"], b["year"], b["month"]) for b in c.get("/api/dnf").json()["books"]}
            check("both are on Did Not Finish",
                  {("The Unlit Room", "nonfiction", 2025, 2), ("Nine Slow Doors", "fiction", 2022, None)}
                  <= shelf, str(shelf))
            queue = {b["title"] for b in c.get("/api/read-queue").json()["recommendations"]}
            check("To-Read has the to-read, current and paused books, not the DNF one",
                  {"Tomorrow's Orchard", "The Clockmaker's Debt", "Halfway Island"} <= queue
                  and "Nine Slow Doors" not in queue)

            print("\n  a book dated only by year")
            fic = {k: 7.0 for k in db_write.FICTION_COMPONENTS}
            non = {k: 7.0 for k in db_write.NONFICTION_COMPONENTS}
            for table, path, scores in (("books", "/api/books", fic),
                                        ("nonfiction_books", "/api/nonfiction/books", non)):
                genre = "Epic Fantasy" if table == "books" else nf_genre
                base = {"genre": genre, "author": "Eli Placeholder", "scores": scores, "year_read": 2018}
                codes = [c.post(path, json={**base, "title": "ZZ Year Only", "read_month": None}).status_code,
                         c.post(path, json={**base, "title": "ZZ Month Left Out"}).status_code]
                con = sqlite3.connect(tmpdb)
                got = dict(con.execute(f"SELECT title, read_month FROM {table} WHERE title LIKE 'ZZ %'"))
                con.close()
                check(f"{table}: a null month stays unknown; a missing one is still this month",
                      got == {"ZZ Year Only": None, "ZZ Month Left Out": datetime.date.today().month},
                      f"{codes} {got}")
    finally:
        os.chdir(orig_cwd)
        db_write.DB = orig_db
        shutil.rmtree(tmpd, ignore_errors=True)


def main():
    gr, sg = sample("goodreads_export.csv"), sample("storygraph_export.csv")
    test_parse(gr, sg)
    test_flow(gr, sg)
    n_pass, n = sum(_results), len(_results)
    print(f"\n  {n_pass}/{n} library-import checks passed")
    return 0 if n_pass == n else 1


if __name__ == "__main__":
    sys.exit(main())
