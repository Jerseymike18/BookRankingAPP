"""
test_read_together.py — "What should we read?": picks for two readers.

PURE (read_together.py)
  * ranked by the LOWER of the two scores; books either has read or gave up on are out
  * a series volume is offered only when both readers are up to it
  * stopping early gives exactly the picks that scoring every book gives

ENDPOINT, on a temp copy of books.db (no network, no API key)
  * a private or missing handle is a 404, like every cross-user route
  * a saved prediction is served as that reader's own list serves it; a missing one equals
    what Refresh prediction would give that reader
  * the did-not-finish shelf is honoured but never named, and nothing is written
"""
import contextlib
import hashlib
import io
import os
import random
import shutil
import sqlite3
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import db_write  # noqa: E402
import read_together as rt  # noqa: E402

_results = []
quiet = lambda: contextlib.redirect_stdout(io.StringIO())


def check(name, ok, detail=""):
    _results.append(bool(ok))
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f"  — {detail}" if detail and not ok else ""))


def bk(title, wa=None, series="", n=None, author="A. Writer"):
    return {"title": title, "author": author, "series": series, "series_number": n, "wa": wa}


def none(_row):
    return None


def titles(found):
    return [p["row"]["title"] for p in found]


def pure():
    print("\nPICKS")
    me = rt.Reader(read=[bk("Read By Me")], gave_up=["Dropped By Me"], to_read=[
        bk("Loved And Loathed", 9.5), bk("Solid", 8.0), bk("Read By Them", 9.9), bk("Dropped By Them", 9.8)])
    you = rt.Reader(read=[bk("Read by Them")], gave_up=["Dropped By Them"], to_read=[
        bk("The Loved and Loathed", 6.0), bk("Solid", 7.9), bk("Read By Me", 9.9), bk("Dropped By Me", 9.7)])
    got = rt.picks(rt.candidates(me, you), none, none)
    check("ranked by the lower score: solid for both beats one's favourite the other dislikes",
          titles(got) == ["Solid", "Loved And Loathed"], str(titles(got)))
    check("a book either has read, or gave up on, is never offered", len(got) == 2)
    check("one book on two lists is one pick, whatever the article or capitals",
          got[1]["on"] == "both" and (got[1]["mine"], got[1]["theirs"]) == (9.5, 6.0))

    a = rt.Reader([], [], [bk("Mine", 9.0), bk("Unknown", 9.4)])
    b = rt.Reader([], [], [bk("Theirs", 8.5)])
    got = rt.picks(rt.candidates(a, b), lambda r: 8.1, lambda r: None if r["title"] == "Unknown" else 8.8)
    check("a book on one list takes the other reader's worked-out score",
          [(p["row"]["title"], p["mine"], p["theirs"], p["on"]) for p in got]
          == [("Mine", 9.0, 8.8, "mine"), ("Theirs", 8.1, 8.5, "theirs")], str(got))
    check("a book that can't be scored for one of them is left out", "Unknown" not in titles(got))

    print("\nSERIES")
    s = lambda n: bk(f"Saga {n}", 9.0, "Saga", n)
    ahead = rt.Reader([s(1), s(2)], [], [s(3)])
    same = rt.Reader([bk("Saga 1", series="The Saga", n=1), bk("Saga 2", series="The Saga", n=2)], [], [])
    behind = rt.Reader([s(1)], [], [])
    offered = lambda x, y: [r[1] for r in rt.candidates(x, y)]
    check("the next volume is offered when both are up to it", len(offered(ahead, same)) == 1)
    check("not when one of them is behind", offered(ahead, behind) == [] == offered(behind, ahead))
    fresh = rt.Reader([], [], [s(1), s(2), bk("Lost", 9, "Saga", None), bk("Alone", 9, "Standalone", None)])
    check("newcomers get volume one, and a standalone, but no unnumbered volume",
          sorted(k.split("|")[0] for k in offered(fresh, rt.Reader([], [], []))) == ["alone", "saga 1"])

    print("\nEARLY STOP")
    rng, same_as_all, calls, books = random.Random(7), True, 0, 0
    for _ in range(200):
        mine = [bk(f"M{i}", round(rng.uniform(5, 9.5), 2)) for i in range(60)]
        both = [bk(f"M{i}", round(rng.uniform(5, 9.5), 2)) for i in range(0, 60, 4)]
        other = [bk(f"T{i}", round(rng.uniform(5, 9.5), 2)) for i in range(30)]
        truth = {b["title"]: round(rng.uniform(5, 9.5), 2) if rng.random() > .1 else None for b in mine + other}
        n = [0]

        def score(row):
            n[0] += 1
            return truth[row["title"]]
        pool = rt.candidates(rt.Reader([], [], mine), rt.Reader([], [], both + other))
        got = rt.picks(pool, score, score)
        calls, books = calls + n[0], books + sum(1 for p in pool if not (p[2] and p[3]))
        every = rt.picks(pool, score, score, limit=10 ** 6, max_scored=10 ** 6)[:rt.PICKS]
        floor = lambda ps: [min(p["mine"], p["theirs"]) for p in ps]
        same_as_all &= floor(got) == floor(every)
    check("stopping early finds the same picks as scoring every book", same_as_all)
    check("while scoring far fewer", calls < books * .8, f"{calls} of {books}")


def endpoint():
    import auth
    import backend.core as core
    import backend.main as bm
    from fastapi.testclient import TestClient
    import research_predict as rp

    tmp = tempfile.mkdtemp(prefix="together_")
    orig_db, orig_side, orig_client = db_write.DB, core._COLD_FOLD_SIDECAR, rp.get_client
    db = os.path.join(tmp, "books.db")
    shutil.copy(os.path.join(HERE, "books.db"), db)
    for cache in ("llm_scores_richer.json", "web_grounded_cache.json"):   # the saved research
        shutil.copy(os.path.join(HERE, cache), tmp)
    db_write.DB, db_write._backed_up_this_session = db, True
    db_write._profiles_ensured = False
    core._COLD_FOLD_SIDECAR = os.path.join(tmp, "fold.json")

    def no_paid_calls(*_a, **_k):
        raise AssertionError("asked for the paid client")
    rp.get_client = no_paid_calls
    SEED, SAM = core.SEED_USER_ID, "11111111-1111-1111-1111-111111111111"
    who = {"id": SAM}
    orig_cwd = os.getcwd()
    try:
        os.chdir(tmp)                  # books.db and the research open from the working folder
        with quiet():
            db_write._ensure_profiles()
            client = TestClient(bm.app)
            bm.app.dependency_overrides[auth.get_current_user_id] = lambda: who["id"]
            bm.app.dependency_overrides[auth.get_current_user_metadata] = lambda: {}
            con = sqlite3.connect(db)
            con.execute("DELETE FROM profiles")
            seed_recs = con.execute("SELECT title, author, genre FROM recommendations WHERE done=0 "
                                    "AND user_id=? ORDER BY id", (SEED,)).fetchall()
            rated = con.execute("SELECT title, author, genre FROM books WHERE user_id=? LIMIT 4",
                                (SEED,)).fetchall()
            con.commit()
            con.close()
            db_write.set_profile(SEED, "owner", display_name="Owner", is_public=False)
            get = lambda h="owner": client.get(f"/api/users/{h}/together")
            private, missing = get().status_code, get("nobody").status_code
            db_write.set_profile(SEED, "owner", display_name="Owner", is_public=True)
            empty = get().json()
            comps = db_write.FICTION_COMPONENTS
            for i, (t, a, g) in enumerate(rated):
                db_write.add_book(t, g, a, {c: 6.0 + i * .7 for c in comps}, year_read=2024, user_id=SAM)
            core._invalidate_engine(SAM)
        print("\nWHO MAY ASK")
        check("a private profile is a 404", private == 404, str(private))
        check("so is a missing one", missing == 404, str(missing))
        check("no picks until both have rated a book", empty == {"picks": []}, str(empty))

        print("\nSCORES")
        digest = lambda: {t: hashlib.sha256(repr(sqlite3.connect(db).execute(
            f"SELECT * FROM {t} ORDER BY 1,2,3").fetchall()).encode()).hexdigest()
            for t in ("books", "recommendations", "delta_log", "read_queue")}
        with quiet():
            get()                      # any one-time conversion happens here
            before = digest()
            res = get()
            after = digest()
        picks = res.json()["picks"]
        check("picks come back", res.status_code == 200 and len(picks) == rt.PICKS, res.text[:300])
        floor = [min(p["yours"], p["theirs"]) for p in picks]
        check("best worst-case first", floor == sorted(floor, reverse=True), str(floor))
        check("nothing was written to either reader", before == after)
        with quiet():
            who["id"] = SEED
            served = {r["title"]: r["wa"] for r in client.get("/api/read-queue").json()["recommendations"]}
            who["id"] = SAM
        check("their scores are the ones their own To-Read list serves",
              picks and all(p["theirs"] == served[p["title"]] for p in picks))

        # Put the picks on Sam's own list and refresh them: the ordinary path must agree.
        mismatch = []
        with quiet():
            for p in picks[:4]:
                genre = next(g for t, _a, g in seed_recs if t == p["title"])
                db_write.add_recommendation(p["title"], genre, p["author"], {c: 5.0 for c in comps},
                                            series=p["series"] or None, series_number=p["series_number"],
                                            words=p["words"], user_id=SAM)
                r = client.post(f"/api/recommendations/{p['title']}/repredict")
                wa = r.json()["report"]["new_wa"] if r.status_code == 200 else None
                if wa is None or abs(wa - p["yours"]) > 1e-3:
                    mismatch.append((p["title"], p["yours"], wa, r.status_code))
        check("a worked-out score equals what Refresh prediction gives that reader", not mismatch, str(mismatch))
        with quiet():
            now = {p["title"]: p for p in get().json()["picks"]}
        check("and then reads as on both lists", all(now[p["title"]]["on"] == "both" for p in picks[:4] if p["title"] in now))

        print("\nDID NOT FINISH")
        top = picks[0]["title"]
        with quiet():
            db_write.mark_dnf("fiction", top, 2025, user_id=SEED)
            res = get()
        check("a book they gave up on drops out, unnamed", top not in res.text)
        with quiet():
            who["id"] = SEED
            own = get().json()
        check("your own profile has no picks", own == {"picks": []})
    finally:
        os.chdir(orig_cwd)
        bm.app.dependency_overrides.clear()
        rp.get_client = orig_client
        db_write.DB, core._COLD_FOLD_SIDECAR = orig_db, orig_side
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    pure()
    endpoint()
    print(f"\n  {sum(_results)}/{len(_results)} read-together checks passed")
    sys.exit(0 if all(_results) else 1)
