"""
test_own_level.py — a small library's own level (research_predict.own_level).

Below MIN_OWN_FIT books a reader is predicted from a borrowed library, where three to
five ratings of their own are lost. Their LEVEL (how far they score above or below that
library's calibration) is learned from those few books and added to every prediction.

What these checks pin:
  1. The offset is the shrunk mean residual, capped, and None without evidence.
  2. It exists only for a small library: never the seed's, never at MIN_OWN_FIT.
  3. A served prediction carries it once, in its components (WA = their roll-up), and
     it is taken out of the ratings that train beside the borrowed library.
  4. Finishing a book refreshes a small library's OTHER saved predictions, to the same
     number Predict would serve. (That pass used to train on the reader's own few books.)
  5. Research a deploy dropped from the file cache is restored from the database.
  6. "Not sure when" (year_read and read_month null) stores neither.

Runs in a throwaway directory. No network, no API key.
Run:  python3 test_own_level.py     (exit 0 = pass, 1 = fail)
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


def quiet(fn, *a, **k):
    with contextlib.redirect_stdout(io.StringIO()):
        return fn(*a, **k)


def run():
    print("\n=== OWN LEVEL ===\n")
    tmp = tempfile.mkdtemp(prefix="own_level_")
    shutil.copy2(os.path.join(ROOT, "books.db"), tmp)
    shutil.copy2(os.path.join(ROOT, "llm_scores_richer.json"), tmp)
    import auth
    import backend.main as bm
    import backend.core as core
    import db_backend
    import db_write
    import repredict_on_add as repred
    import research_predict as rp
    from fastapi.testclient import TestClient

    seed, me = db_backend.DEFAULT_USER_ID, "a0000000-0000-0000-0000-0000000000aa"
    old = (os.getcwd(), db_write.DB, db_write._backup_once, rp.get_client, core._COLD_FOLD_SIDECAR)

    def no_api(*a, **k):
        raise FileNotFoundError("no API in tests")
    try:
        os.chdir(tmp)
        db_write.DB = os.path.join(tmp, "books.db")
        db_write._backup_once = lambda *a, **k: None
        rp.get_client = no_api
        core._COLD_FOLD_SIDECAR = type(old[4])(os.path.join(tmp, "fold.json"))
        for c in (core._engine_cache, core._cold_term_cache, core._own_level_cache, core._corr_statics_cache):
            c.clear()
        bm.app.dependency_overrides[auth.get_current_user_id] = lambda: me
        bm.app.dependency_overrides[auth.get_current_user_metadata] = lambda: {}

        seed_books, gw, gcw = core._get_engine(seed)[:3]
        cache = rp.load_cache()
        pairs, models = core._corr_statics(seed, seed_books)
        known = [r for _, r in seed_books.iterrows() if repred._fully_cached(cache, r["Book"])
                 and (gw[r["Genre"]].get("Worldbuilding") or 0) > 0]

        def alone(r):
            """What the borrowed library by itself predicts for a book."""
            return rp.correct_and_predict(r["Book"], r["Author"], r["Genre"], cache[r["Book"]]["scores"], "?", 0.0,
                                          seed_books, gw, gcw, cache, corr_models=models, pairs=pairs)
        # Five books by five authors, each rated exactly 1.2 below what it predicts.
        mine = list({r["Author"]: r for r in known if 6 < alone(r)["wa"] < 9.5}.values())[:5]

        def rate(r, gap):
            s = {c: max(0.1, v - gap) for c, v in alone(r)["scores"].items()}
            return {"title": r["Book"], "author": r["Author"], "genre": r["Genre"], "scores": s, "words": 100000}

        # 1 ── the number
        import pandas as pd
        own = pd.DataFrame([dict(r, WA=alone(r)["wa"] - 1.2) for r in mine])
        level = rp.own_level(own, seed_books, gw, gcw, cache, corr_models=models, pairs=pairs)
        check("five books 1.2 low give 5/9 of 1.2", level["n"] == 5 and abs(level["offset"] + 1.2 * 5 / 9) < 1e-6,
              f"{level['offset']:.3f}")
        wild = pd.DataFrame([dict(r, WA=0.5) for r in mine])
        check("the offset is capped", rp.own_level(wild, seed_books, gw, gcw, cache, corr_models=models,
                                                   pairs=pairs)["offset"] == -rp.OWN_LEVEL_CAP)
        check("no research, no level", rp.own_level(own, seed_books, gw, gcw, {}, corr_models=models, pairs=pairs) is None)

        with TestClient(bm.app) as cl:
            mine_t = {r["Book"] for r in mine}; mine_a = {r["Author"] for r in mine}
            con = sqlite3.connect(db_write.DB)
            recs = [r for r in con.execute("SELECT title, author, genre FROM recommendations WHERE user_id=? AND done=0",
                                           (seed,)) if repred._fully_cached(cache, r[0]) and r[1] not in mine_a
                    and repred._raw_scores_for(r[0], r[1], r[2], cache, None, True, False)[0]]
            con.close()

            def predict(t):
                r = cl.post("/api/predict/research", json={"title": t[0], "author": t[1], "genre": t[2]})
                assert r.status_code == 200, r.text
                return r.json()

            def flat(p):
                return {c: v for cat in p["components"].values() for c, v in cat.items()}
            probe = recs[0]
            before = predict(probe)
            check("no ratings yet: no level", "own_level" not in before)
            # Save two predictions before rating anything.
            for t in recs[:2]:
                quiet(db_write.add_recommendation, t[0], t[2], t[1], flat(predict(t)), user_id=me)

            # 2–3 ── rate them
            for r in mine:
                res = cl.post("/api/books", json=dict(rate(r, 1.2), year_read=None, read_month=None))
                assert res.status_code == 200, res.text
            after = predict(probe)
            lv = after.get("own_level") or {}
            check("the response says what the ratings did", lv.get("n_books") == 5 and lv.get("offset", 0) < -0.5, str(lv))
            check("a harsher reader's prediction drops by about that much",
                  abs((after["wa"] - before["wa"]) - lv.get("offset", 0)) < 0.12, f"{before['wa']} → {after['wa']}")
            check("the WA is still the roll-up of the components",
                  abs(rp._wa_from_components(flat(after), probe[2], gw, gcw) - after["wa"]) < 0.01)
            books_e = core._get_engine(me)[0]
            pool = core._correction_pool(me, books_e).set_index("Book")
            off = core._own_level(me)["offset"]
            check("the level is taken out of the ratings that train", all(
                abs(pool.loc[r["Book"], "Plot"] - (books_e.set_index("Book").loc[r["Book"], "Plot"] - off)) < 1e-9
                for r in mine))
            check("the seed has none and keeps its own library",
                  core._own_level(seed) is None and core._correction_pool(seed, seed_books) is seed_books)
            params = cl.get("/api/engine-parameters").json()["cold_start"]
            check("Methodology is told", params.get("own_level", {}).get("n_books") == 5)

            # 4 ── saved predictions followed
            con = sqlite3.connect(db_write.DB); con.row_factory = sqlite3.Row
            for t in recs[:2]:
                row = dict(con.execute("SELECT * FROM recommendations WHERE user_id=? AND title=?", (me, t[0])).fetchone())
                saved = rp._wa_from_components({c: row[c] for c in rp.LIVE}, t[2], gw, gcw)
                raw = repred._raw_scores_for(t[0], t[1], t[2], cache, repred.hybrid._shared_web(), True, False)
                same = raw[2] == "memory"
                want = predict(t)["wa"]
                check(f"saved prediction moved with the reader ({raw[2]})",
                      abs(saved - want) < (repred.LEVEL_MIN_MOVE + 0.01 if same else 0.6), f"{saved:.2f} vs {want:.2f}")
            months = con.execute("SELECT year_read, read_month FROM books WHERE user_id=?", (me,)).fetchall()
            con.close()
            check("'not sure when' stores no year and no month", all(tuple(m) == (None, None) for m in months))

            # 5 ── a deploy resets the file cache; the database still has the research
            gone = mine[0]["Book"]
            entry = dict(cache[gone], author=mine[0]["Author"])
            db_write.put_research_cache(rp.CACHE, rp.rl.normalize_title(gone), entry)
            with open(rp.CACHE) as fh:
                blob = json.load(fh)
            blob.pop(gone)
            with open(rp.CACHE, "w") as fh:
                json.dump(blob, fh)
            check("dropped research is restored", core._own_level(me)["n"] == 5
                  and repred._fully_cached(rp.load_cache(), gone))

            # 2 ── gone once the library calibrates itself
            more = [r for r in known if r["Book"] not in mine_t][:core.MIN_OWN_FIT - 5]
            for r in more:
                assert cl.post("/api/books", json=dict(rate(r, 1.2), year_read=2020)).status_code == 200
            check("at the threshold the reader's own library takes over",
                  core._own_level(me) is None and "own_level" not in predict(probe)
                  and len(core._correction_pool(me, core._get_engine(me)[0])) == core.MIN_OWN_FIT)
    finally:
        bm.app.dependency_overrides.clear()
        os.chdir(old[0])
        db_write.DB, db_write._backup_once, rp.get_client, core._COLD_FOLD_SIDECAR = old[1:]
        for c in (core._engine_cache, core._cold_term_cache, core._own_level_cache, core._corr_statics_cache):
            c.clear()
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    run()
    print(f"\n{'ALL PASS' if not FAILED else 'FAILED: ' + ', '.join(FAILED)}")
    sys.exit(1 if FAILED else 0)
