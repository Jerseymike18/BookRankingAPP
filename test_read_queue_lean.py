"""
test_read_queue_lean.py — the To-Read list sends only what a list shows.

  * the default response is unchanged (the static export and public profiles read it)
  * lean=1 differs from it ONLY by: no blurb, no why, components to 4 decimals
  * /api/recommendations/{title}/detail returns exactly the full row's blurb and why
  * the detail is the caller's own: a title that isn't theirs is a 404

Runs on a temp copy of books.db. No network, no API key.
"""
import contextlib
import io
import os
import shutil
import sys
import tempfile
from urllib.parse import quote

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import db_write  # noqa: E402

_results = []


def check(name, ok, detail=""):
    _results.append(bool(ok))
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f"  — {detail}" if detail and not ok else ""))


def main():
    from fastapi.testclient import TestClient
    import auth
    import backend.core as core
    import backend.main as bm

    tmp = tempfile.mkdtemp(prefix="lean_")
    orig_db, orig_side = db_write.DB, core._COLD_FOLD_SIDECAR
    shutil.copy(os.path.join(HERE, "books.db"), os.path.join(tmp, "books.db"))
    db_write.DB = os.path.join(tmp, "books.db")
    core._COLD_FOLD_SIDECAR = os.path.join(tmp, "fold.json")
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            client = TestClient(bm.app)
            get = lambda path: client.get(path)
            full = get("/api/read-queue").json()
            lean_res = get("/api/read-queue?lean=1")
            lean = lean_res.json()
            old = get("/api/read-queue?blurbs=0").json()
        frows, lrows = full["recommendations"], lean["recommendations"]

        print("\nLIST")
        check("the default still carries blurb and why on every book",
              frows and all("blurb" in r and "why" in r for r in frows))
        check("lean carries neither", all("blurb" not in r and "why" not in r for r in lrows))
        check("same books, same order", [r["title"] for r in frows] == [r["title"] for r in lrows])

        def trimmed(r):
            out = {k: v for k, v in r.items() if k not in ("blurb", "why")}
            out["components"] = {c: None if v is None else round(v, 4) for c, v in r["components"].items()}
            return out
        bad = [a["title"] for a, b in zip(frows, lrows) if trimmed(a) != b]
        check("nothing else differs: scores, ranks, ranges and tiers are identical", not bad, str(bad[:3]))
        check("genres are the same", full["genres"] == lean["genres"])
        check("blurbs=0 (an older open page) still sends why",
              all("why" in r and "blurb" not in r for r in old["recommendations"]))

        print("\nDETAIL")
        titles = [r["title"] for r in frows]
        one = [r for r in frows if titles.count(r["title"]) == 1]
        # A spread across the list, plus the awkward titles.
        sample = one[:: max(1, len(one) // 25)] + [r for r in one if any(c in r["title"] for c in "?#%&/")][:5]
        with contextlib.redirect_stdout(io.StringIO()):
            got = [(r, get(f"/api/recommendations/{quote(r['title'], safe='')}/detail")) for r in sample]
        reachable = [(r, g) for r, g in got if "/" not in r["title"]]
        wrong = [r["title"] for r, g in reachable
                 if g.status_code != 200 or g.json() != {"blurb": r["blurb"], "why": r["why"]}]
        check(f"each opened book gets exactly its full row's blurb and why ({len(reachable)} books)",
              reachable and not wrong, str(wrong[:3]))
        with contextlib.redirect_stdout(io.StringIO()):
            missing = get("/api/recommendations/No%20Such%20Book%20ZZ/detail").status_code
            bm.app.dependency_overrides[auth.get_current_user_id] = lambda: "someone-else"
            bm.app.dependency_overrides[auth.get_current_user_metadata] = lambda: {}
            other = get(f"/api/recommendations/{quote(sample[0]['title'], safe='')}/detail").status_code
        check("a title that isn't on the list is a 404", missing == 404, str(missing))
        check("another reader's book is a 404", other == 404, str(other))
    finally:
        bm.app.dependency_overrides.clear()
        db_write.DB, core._COLD_FOLD_SIDECAR = orig_db, orig_side
        shutil.rmtree(tmp, ignore_errors=True)

    n = len(_results)
    print(f"\n  {sum(_results)}/{n} lean To-Read checks passed")
    return 0 if all(_results) else 1


if __name__ == "__main__":
    sys.exit(main())
