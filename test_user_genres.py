"""
test_user_genres.py — built-in genre seeding, and a reader's own genres.

Pins four things that would fail quietly:
  1. seed_builtin_genres is additive and idempotent, and moves no existing score.
  2. A new genre copies the component splits of the genre it starts like, and a
     bad name (duplicate in any case, slash, blank) is refused.
  3. Renaming a private genre takes its books, to-read rows and logged predictions
     with it, for that reader only, and changes no WA.
  4. A PRIVATE genre can be predicted into, but its name never reaches the research
     cache, which every reader shares.

Runs on a throwaway copy of books.db. No network, no API key.
Run:  python3 test_user_genres.py     (exit 0 = pass, 1 = fail)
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
sys.path.insert(0, os.path.join(ROOT, "backend"))

FAILED = []


def check(name, ok, detail=""):
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f"  — {detail}" if detail else ""))
    if not ok:
        FAILED.append(name)


def quiet(fn, *a, **k):
    with contextlib.redirect_stdout(io.StringIO()):
        return fn(*a, **k)


def run():
    print("\n=== BUILT-IN AND PRIVATE GENRES ===\n")
    tmp = tempfile.mkdtemp()
    db = os.path.join(tmp, "books.db")
    shutil.copy(os.path.join(ROOT, "books.db"), db)

    import db_backend
    import db_loader
    import db_write
    import user_weights
    old_db, old_backup = db_write.DB, db_write._backup_once
    db_write.DB = db
    db_write._backup_once = lambda *a, **k: None
    me, other = db_backend.DEFAULT_USER_ID, "00000000-0000-0000-0000-0000000000ff"

    def q(sql, args=()):
        con = sqlite3.connect(db)
        try:
            return con.execute(sql, args).fetchall()
        finally:
            con.close()

    def library():
        books, _, _ = db_loader.load_from_db(db, me, user_weights.load_overrides(me, db))[:3]
        return dict(zip(books["Book"], books["WA"].round(9)))

    try:
        # 1 ── seeding (start from a database without them, whatever this copy holds)
        con = sqlite3.connect(db)
        for g in db_write.NEW_BUILTIN_GENRES:
            con.execute("DELETE FROM genre_weights WHERE genre=?", (g,))
            con.execute("DELETE FROM gcomp_weights WHERE genre=?", (g,))
        con.commit()
        con.close()
        before_rows = q("SELECT * FROM genre_weights ORDER BY genre")
        before_wa = library()
        added = quiet(db_write.seed_builtin_genres)
        check("seeding adds every new built-in", sorted(added or []) == sorted(db_write.NEW_BUILTIN_GENRES))
        check("existing genre rows are untouched",
              [r for r in q("SELECT * FROM genre_weights ORDER BY genre")
               if r[0] not in db_write.NEW_BUILTIN_GENRES] == before_rows)
        check("no existing book's WA moves", library() == before_wa, f"{len(before_wa)} books")
        n = q("SELECT COUNT(*) FROM gcomp_weights")
        check("seeding again adds nothing",
              quiet(db_write.seed_builtin_genres) == [] and q("SELECT COUNT(*) FROM gcomp_weights") == n)
        sums = q("SELECT genre,category,SUM(weight) FROM gcomp_weights GROUP BY genre,category")
        check("every component split sums to 1", all(abs(r[2] - 1) < 1e-6 for r in sums))
        check("every reader can use them", "Romance" in quiet(db_write.list_valid_genres, other))

        # 2 ── creating one "like" another
        eff = {g["genre"]: g for g in user_weights.effective_weights(me, db)["genres"]}
        base = eff["Mystery"]
        comps = {c["category"]: c["effective"] for c in base["categories"]}
        ok = quiet(db_write.add_genre, "  Cozy   Crime ", base["category_weights"]["effective"],
                   user_id=me, component_weights=comps)
        eff = {g["genre"]: g for g in user_weights.effective_weights(me, db)["genres"]}
        mine = eff.get("Cozy Crime")
        check("a genre can start like another", bool(ok and mine and mine["custom"]))
        check("its component splits are copied, not equal",
              mine and {c["category"]: c["effective"] for c in mine["categories"]} == comps)
        cats = base["category_weights"]["effective"]
        for bad in ("cozy crime", "ROMANCE", "Sci-Fi/Fantasy", "   ", "x" * 61):
            check(f"refuses the name {bad[:20]!r}",
                  quiet(db_write.add_genre, bad, cats, user_id=me) is False)
        check("refuses a split naming the wrong components",
              quiet(db_write.add_genre, "Broken", cats, user_id=me,
                    component_weights={"Story": {"Plot": 1}}) is False
              and "Broken" not in quiet(db_write.list_valid_genres, me))
        check("another reader doesn't see it",
              "Cozy Crime" not in quiet(db_write.list_valid_genres, other))

        # 3 ── renaming
        quiet(db_write.add_genre, "Cozy Crime", cats, user_id=other)
        title = q("SELECT title FROM books WHERE user_id=? LIMIT 1", (me,))[0][0]
        rec = q("SELECT title FROM recommendations WHERE user_id=? LIMIT 1", (me,))[0][0]
        log = q("SELECT rowid FROM delta_log WHERE user_id=? LIMIT 1", (me,))[0][0]
        con = sqlite3.connect(db)
        con.execute("UPDATE books SET genre='Cozy Crime' WHERE user_id=? AND title=?", (me, title))
        con.execute("UPDATE recommendations SET genre='Cozy Crime' WHERE user_id=? AND title=?", (me, rec))
        con.execute("UPDATE delta_log SET pred_genre='Cozy Crime' WHERE rowid=?", (log,))
        con.commit()
        con.close()
        wa = library()
        check("renames a private genre", quiet(db_write.rename_user_genre, "Cozy Crime", "Village Murders", me))
        check("its book, to-read row and logged prediction follow",
              q("SELECT genre FROM books WHERE user_id=? AND title=?", (me, title)) == [("Village Murders",)]
              and q("SELECT genre FROM recommendations WHERE user_id=? AND title=?", (me, rec)) == [("Village Murders",)]
              and q("SELECT pred_genre FROM delta_log WHERE rowid=?", (log,)) == [("Village Murders",)])
        check("no WA moves", library() == wa)
        check("another reader's genre of the same name is untouched",
              "Cozy Crime" in quiet(db_write.list_valid_genres, other))
        check("a change of case alone is allowed",
              quiet(db_write.rename_user_genre, "Village Murders", "village murders", me))
        check("refuses to rename a built-in",
              quiet(db_write.rename_user_genre, "Romance", "Love Stories", me) is False)
        check("refuses a name already in use",
              quiet(db_write.rename_user_genre, "village murders", "horror", me) is False)
        check("refuses to delete a genre still in use",
              quiet(db_write.delete_user_genre, "village murders", me) is False)

        nf = {"Substance": 1, "Reasoning": 1, "Exposition": 1, "Aesthetics": 1, "Impact": 1}
        check("nonfiction: add, rename, delete",
              quiet(db_write.add_nonfiction_genre, "Histories", nf, user_id=me)
              and quiet(db_write.rename_nonfiction_user_genre, "Histories", "History", me)
              and quiet(db_write.delete_nonfiction_user_genre, "History", me))

        # 4 ── the shared research cache
        check("a built-in genre may go into the shared cache", db_write.shared_genre("Romance") == "Romance")
        check("a private genre may not", db_write.shared_genre("village murders") is None)

        from fastapi import HTTPException
        from backend import core
        import backend.routers.predict as r_predict

        class Stop(Exception):
            pass

        seen = []

        class FakeRP:
            AuthorConflict = type("AuthorConflict", (Exception,), {})
            get_client = staticmethod(lambda: None)
            load_cache = staticmethod(dict)

            @staticmethod
            def research_book(title, author, genre, client, cache, **kw):
                seen.append((genre, kw["allowed_genres"]))
                raise FakeRP.AuthorConflict("stop here")

        saved = core._rp, core._get_engine, core._rate_limit
        core._rp, core._get_engine, core._rate_limit = FakeRP, (lambda u: None), (lambda *a, **k: None)
        try:
            def predict(genre, uid):
                try:
                    r_predict.predict_research(
                        r_predict.ResearchRequest(title="T", author="A", genre=genre), None, uid, {})
                except HTTPException as e:
                    return e.status_code
            check("Predict accepts a reader's own genre", predict("village murders", me) == 409)
            check("…researched without its name, and not offered to auto-detection",
                  seen and seen[-1][0] is None and "village murders" not in seen[-1][1])
            check("…but refuses it for a reader who doesn't have it", predict("village murders", other) == 422)
            check("a built-in is still researched by name",
                  predict("Romance", me) == 409 and seen[-1][0] == "Romance")
        finally:
            core._rp, core._get_engine, core._rate_limit = saved
    finally:
        db_write.DB, db_write._backup_once = old_db, old_backup
        shutil.rmtree(tmp, ignore_errors=True)

    print()
    if FAILED:
        print(f"  {len(FAILED)} CHECK(S) FAILED")
        return 1
    print("  ALL CHECKS PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(run())
