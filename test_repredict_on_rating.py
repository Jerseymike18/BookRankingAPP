"""
test_repredict_on_rating.py — changing a read book's rating re-predicts To-Read books.

The same pass as finishing a book (repredict_on_add.on_book_added), started by the
rating and reread routes. What these checks pin:
  1. A changed rating rewrites the same author's saved predictions, to the number a
     manual refresh would give, and logs them under the audit prefix.
  2. The genre gate measures the OLD rating against the new one, not the book's presence.
  3. Predictions that would show the same score are not rewritten. Saving unchanged
     scores, or a rejected save, starts nothing.
  4. A reread counts as a changed rating.
  5. It never makes a paid call, even for a rated book with no research.
  6. Research and reviews a deploy dropped are restored first, so a reviewed book is
     never re-scored from memory alone.
  7. Only the reader's own predictions move.

Runs in a throwaway directory. No network, no API key.
Run:  python3 test_repredict_on_rating.py     (exit 0 = pass, 1 = fail)
"""
import contextlib
import io
import json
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
    print("\n=== RE-PREDICT ON A CHANGED RATING ===\n")
    tmp = tempfile.mkdtemp(prefix="rerate_")
    for f in ("books.db", "llm_scores_richer.json", "web_grounded_cache.json"):
        shutil.copy2(os.path.join(ROOT, f), tmp)
    import auth
    import backend.main as bm
    import backend.core as core
    import db_backend
    import db_write
    import hybrid_researcher as hybrid
    import repredict_on_add as repred
    import research_predict as rp
    from fastapi.testclient import TestClient

    seed, other = db_backend.DEFAULT_USER_ID, "a0000000-0000-0000-0000-0000000000bb"
    FC = db_write.FICTION_COMPONENTS
    cols = ", ".join(f'"{c}"' for c in FC)
    old = (os.getcwd(), db_write.DB, db_write._backup_once, rp.get_client, core._COLD_FOLD_SIDECAR,
           hybrid._SHARED_WEB)
    paid = []

    def no_api(*a, **k):
        paid.append(1)
        raise FileNotFoundError("no API in tests")
    try:
        os.chdir(tmp)
        db_write.DB = os.path.join(tmp, "books.db")
        db_write._backup_once = lambda *a, **k: None
        rp.get_client = no_api
        hybrid._SHARED_WEB = None
        web = hybrid._shared_web()
        web._client_lazy = no_api
        core._COLD_FOLD_SIDECAR = type(old[4])(os.path.join(tmp, "fold.json"))
        with open(core._COLD_FOLD_SIDECAR, "w") as f:
            json.dump({"folded": [seed]}, f)       # the owner's library is already converted
        for c in (core._engine_cache, core._cold_term_cache, core._own_level_cache, core._corr_statics_cache):
            c.clear()
        bm.app.dependency_overrides[auth.get_current_user_id] = lambda: seed
        bm.app.dependency_overrides[auth.get_current_user_metadata] = lambda: {}

        def sql(q, *a):
            con = sqlite3.connect(db_write.DB)
            try:
                rows = con.execute(q, a).fetchall()
                con.commit()
                return rows
            finally:
                con.close()

        def saved():
            return {r[0]: r[1:] for r in sql(
                f"SELECT title, {cols} FROM recommendations WHERE user_id=? AND done=0", seed)}

        def rating(t):
            return dict(zip(FC, sql(f"SELECT {cols} FROM books WHERE user_id=? AND title=?", seed, t)[0]))

        cache = rp.load_cache()
        # A read book whose author also has saved predictions, all with research and reviews.
        recs = sql("SELECT title, author, genre FROM recommendations WHERE user_id=? AND done=0", seed)
        ready = {}
        for t, a, g in recs:
            if repred._raw_scores_for(t, a, g, cache, web, True, False)[2] == "hybrid":
                ready.setdefault(a, []).append(t)
        everyone = {a: sum(r[1] == a for r in recs) for a in ready}
        book, author, genre = next(
            (t, a, g) for t, a, g in sql("SELECT title, author, genre FROM books WHERE user_id=? ORDER BY id", seed)
            if len(ready.get(a, [])) >= 2 and everyone[a] == len(ready[a]) and repred._fully_cached(cache, t))
        peers = ready[author]
        print(f"  ({book} by {author}: {len(peers)} saved)\n")

        with contextlib.redirect_stdout(io.StringIO()):
            db_write.add_recommendation(peers[0], genre, author, {c: 5.0 for c in FC}, user_id=other)

        with TestClient(bm.app) as cl:
            def rate(t, scores, path="scores", **more):
                r = cl.post(f"/api/books/{t}/{path}", json=dict(scores=scores, **more))
                assert r.status_code == 200, r.text
                h = r.json()["repredict"]
                return cl.get("/api/repredict/recent", params={"token": h["token"]}).json()["report"] if h else None

            # 1 ── a real change
            first = rating(book)
            lower = {c: max(0.5, v - 3) for c, v in first.items() if v}
            report = rate(book, lower)
            now = saved()
            moved = {x["title"]: x for x in report["affected"]}
            check("the author's saved predictions are re-predicted", set(peers) <= set(moved), str(sorted(moved)))
            check("…downwards, for a lower rating", all(moved[t]["reason"] == "author" for t in peers))
            check("the report says the rating changed", report["trigger"]["event"] == "rerated"
                  and report["trigger"]["n_author_before"] == report["trigger"]["n_author_after"])
            again = [cl.post(f"/api/recommendations/{t}/repredict") for t in peers]
            check("a manual refresh finds nothing left to change", all(
                r.status_code == 200 and abs(r.json()["report"]["d_wa"] or 0) < repred.RATING_MIN_MOVE for r in again),
                str([r.json().get("report", {}).get("d_wa") for r in again]))
            tags = {t for t, in sql("SELECT DISTINCT tag FROM delta_log WHERE user_id=? AND title=? AND tag LIKE ?",
                                    seed, peers[0], "baseline_repredict:%")}
            check("logged under the audit prefix", f"baseline_repredict:{book}" in tags)

            # 2 ── the gate compares ratings
            books, gw, gcw = core._get_engine(seed)[:3]
            same = repred._genre_baseline_shift(books, cache, gw, gcw, genre, book, prior_scores=rating(book))[0]
            big = repred._genre_baseline_shift(books, cache, gw, gcw, genre, book, prior_scores=first)[0]
            check("no change of rating, no shift; a big one, a shift", same < 1e-9 < big, f"{same:.4f} / {big:.4f}")

            # 3 ── nothing to do
            before = saved()
            check("saving the same scores starts nothing", rate(book, rating(book)) is None and saved() == before)
            bad = cl.post(f"/api/books/{book}/scores", json={"scores": {"Plot": 14}})
            check("a rejected save starts nothing", bad.status_code == 422 and saved() == before)
            nudge = rate(book, {"Plot": round(rating(book)["Plot"] + 0.01, 2)})
            check("a change too small to show rewrites nothing", nudge["affected"] == [] and saved() == before,
                  str(nudge["affected"]))
            check("the rest of the To-Read list was left alone", all(
                now[t] == before[t] for t in now if t not in moved and t not in peers))

            # 4 ── a reread; 6 ── after a deploy dropped research and reviews
            lost = peers[0]
            real = rp.db_cache_get
            entries = {rp.CACHE: cache[lost], web.cache_path: web.cache[lost]}
            for name, e in entries.items():
                db_write.put_research_cache(name, rp.rl.normalize_title(lost), dict(e, author=author))
            left = json.load(open(rp.CACHE))
            left.pop(lost)
            json.dump(left, open(rp.CACHE, "w"))
            web.cache.pop(lost)
            assert real is rp.db_cache_get
            report = rate(book, {c: first[c] or None for c in FC}, "reread", year_read=2026, read_month=12)
            moved = {x["title"]: x for x in report["affected"]}
            check("a reread re-predicts too", set(peers) <= set(moved), str(sorted(moved)))
            check("a book whose research was dropped is still scored with its reviews",
                  moved.get(lost, {}).get("source") == "hybrid", str(moved.get(lost)))

            # 5 ── no paid call, even for a rated book with no research
            check("no paid call so far", not paid)
            bare = next((t for t, in sql("SELECT title FROM books WHERE user_id=?", seed)
                         if rp.rl.cache_lookup(rp.load_cache(), t) is None), None)
            if bare is None:
                with contextlib.redirect_stdout(io.StringIO()):
                    bare = "No Research Here"
                    db_write.add_book(bare, genre, "Nobody Sample", {c: 6.0 for c in FC}, user_id=seed)
                core._invalidate_engine(seed)
            rate(bare, {"Plot": 9.9 if rating(bare)["Plot"] != 9.9 else 3.0})
            check("…nor for a rated book with no research", not paid, bare)

        # 7
        check("another reader's prediction of the same book is untouched", sql(
            f"SELECT {cols} FROM recommendations WHERE user_id=?", other) == [tuple([5.0] * len(FC))])
    finally:
        bm.app.dependency_overrides.clear()
        os.chdir(old[0])
        db_write.DB, db_write._backup_once, rp.get_client, core._COLD_FOLD_SIDECAR, hybrid._SHARED_WEB = old[1:]
        for c in (core._engine_cache, core._cold_term_cache, core._own_level_cache, core._corr_statics_cache):
            c.clear()
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"\n{'ALL PASS' if not FAILED else 'FAILED: ' + '; '.join(FAILED)}\n")
    return 1 if FAILED else 0


if __name__ == "__main__":
    sys.exit(run())
