"""
test_share.py — signed-out share links (owner-authorized 2026-12-14)
====================================================================
  * the four /api/share routes answer WITHOUT a bearer token for a PUBLIC
    profile, and 404 for a private or missing one (even for the owner's guest);
  * each returns only its slice: one book / one year / top 10 / tier list;
  * the rows are slim — no components, notes, DNF reasons or predictions.

Throwaway copy of books.db; zero API spend. AUTH_ENABLED is forced on so a
missing token would 401 anywhere a route still needs one.
Run:  python3 test_share.py     (exit 0 = pass, 1 = fail)
"""

import os
import shutil
import sys
import tempfile

PROJECT_ROOT = os.path.dirname(os.path.abspath(__file__))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

_results = []
SLIM = {"kind", "title", "author", "genre", "series", "series_number", "words", "pages", "year_read",
        "years", "score", "rank", "tier", "reading_days"}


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
        print("books.db not present — cannot run."); return 1
    tmpd = tempfile.mkdtemp(prefix="share_")
    tmpdb = os.path.join(tmpd, "books.db")
    shutil.copy2(src, tmpdb)

    import backend.main as bm
    import backend.core as bcore
    bcore._COLD_FOLD_SIDECAR = os.path.join(tempfile.mkdtemp(prefix="coldfold_"), ".cold_fold_state.json")
    orig_cwd, orig_db, orig_auth = os.getcwd(), db_write.DB, auth.AUTH_ENABLED
    try:
        os.chdir(tmpd)
        db_write.DB = tmpdb
        db_write._backed_up_this_session = True
        db_write.set_profile(SEED, "seeduser", display_name="Seed Reader", is_public=True)
        with TestClient(bm.app) as c:
            books = c.get("/api/books").json()["books"]
            title, year = books[0]["title"], books[0]["year_read"]
            db_write.set_book_note("fiction", title, "PRIVATE-NOTE-TEXT", user_id=SEED)
            auth.AUTH_ENABLED = True
            check("a normal route now needs sign-in", c.get("/api/books").status_code == 401)

            r = c.get("/api/share/seeduser/book", params={"title": title})
            check("book share opens signed-out", r.status_code == 200, r.text[:160])
            j = r.json()
            check("…one slim row", set(j["book"]) == SLIM, str(sorted(j["book"])))
            check("…with score, tier and rank", j["book"]["score"] and j["book"]["tier"] and j["book"]["rank"] == 1)
            check("…and the profile name", j["profile"]["display_name"] == "Seed Reader")

            r = c.get(f"/api/share/seeduser/year/{year}")
            check("year share opens signed-out", r.status_code == 200)
            check("…only that year's books", all(year in b["years"] for b in r.json()["books"]))
            check("a year with no books 404s", c.get("/api/share/seeduser/year/1901").status_code == 404)

            r = c.get("/api/share/seeduser/top")
            check("top 10 opens signed-out", r.status_code == 200 and len(r.json()["books"]) == min(10, len(books)))
            check("…best first", [b["rank"] for b in r.json()["books"]] == sorted(b["rank"] for b in r.json()["books"]))

            r = c.get("/api/share/seeduser/tiers")
            check("tier list opens signed-out", r.status_code == 200 and r.json()["tier_order"])
            check("…every row slim", all(set(b) == SLIM for b in r.json()["books"]))
            check("nonfiction tier list works", c.get("/api/share/seeduser/tiers", params={"kind": "nonfiction"}).status_code == 200)

            everything = "".join(c.get(u).text for u in (
                f"/api/share/seeduser/book?title={title}", f"/api/share/seeduser/year/{year}",
                "/api/share/seeduser/top", "/api/share/seeduser/tiers"))
            check("no note text in any share payload", "PRIVATE-NOTE-TEXT" not in everything)
            check("no components in any share payload", '"components"' not in everything and "Plot" not in everything)

            check("an unknown book 404s", c.get("/api/share/seeduser/book", params={"title": "Zzq"}).status_code == 404)
            check("a bad kind is refused", c.get("/api/share/seeduser/top", params={"kind": "x"}).status_code == 422)
            check("a missing handle 404s", c.get("/api/share/nobody-zzq/top").status_code == 404)

            auth.AUTH_ENABLED = orig_auth
            db_write.set_profile(SEED, "seeduser", display_name="Seed Reader", is_public=False)
            auth.AUTH_ENABLED = True
            check("a PRIVATE profile 404s on every share route",
                  all(c.get(u).status_code == 404 for u in (
                      f"/api/share/seeduser/book?title={title}", f"/api/share/seeduser/year/{year}",
                      "/api/share/seeduser/top", "/api/share/seeduser/tiers")))
    finally:
        auth.AUTH_ENABLED = orig_auth
        os.chdir(orig_cwd)
        db_write.DB = orig_db
        shutil.rmtree(tmpd, ignore_errors=True)

    n_pass = sum(_results); n = len(_results)
    print("\n" + "=" * 60)
    print(f"  ALL {n} SHARE CHECKS PASSED" if n_pass == n else f"  {n - n_pass}/{n} FAILED")
    print("=" * 60)
    return 0 if n_pass == n else 1


if __name__ == "__main__":
    raise SystemExit(main())
