"""
test_spend_cap.py — every paid AI call is charged to a reader, and stops at a ceiling
=====================================================================================
What can go wrong here costs real money or blames the wrong person:

  * a paid route or background job whose calls nobody is charged for;
  * a price that is too low, or a model with no price;
  * a second worker, or a burst of parallel calls, not counting;
  * a refusal that damages something: junk scores stored, an import row marked
    failed, a cached book blocked, or a free page turned into an error.

Offline: the SDK's create() is replaced before the cap wraps it, so nothing is spent,
and the database is a throwaway copy. Run:  python3 test_spend_cap.py
"""
import datetime as dt
import glob
import json
import os
import re
import shutil
import sys
import tempfile
import threading
import time
import types

ROOT = os.path.dirname(os.path.abspath(__file__))
for p in (ROOT, os.path.join(ROOT, "backend")):
    if p not in sys.path:
        sys.path.insert(0, p)

TMP = tempfile.mkdtemp(prefix="ledger-spend-")
shutil.copy(os.path.join(ROOT, "books.db"), os.path.join(TMP, "t.db"))
os.environ.update(AUTH_ENABLED="1", SUPABASE_JWT_SECRET="test-secret-that-is-long-enough-32b",
                  SQLITE_PATH=os.path.join(TMP, "t.db"), DB_BACKEND="sqlite",
                  PRIVATE_DB_PATH=os.path.join(TMP, "private.db"))

import anthropic
from anthropic.resources.messages import Messages

CALLS = []
COST = {"in": 1000, "out": 1000}      # Opus: $0.005 + $0.025 = $0.03


def usage(i=0, o=0, searches=0, **kw):
    return types.SimpleNamespace(input_tokens=i, output_tokens=o,
                                 server_tool_use=types.SimpleNamespace(web_search_requests=searches), **kw)


REPLY = {"author": "A. Writer", "series": "", "series_number": 0, "blurb": "A blurb.",
         "keywords": "one, two", "words": 90000, "confidence": "high", "candidates": [],
         "ambiguous": True, "reason": "test", "kind": "fiction", "genre": "Epic Fantasy"}


def fake_create(self, *a, **kw):
    CALLS.append(kw.get("model"))
    if kw.get("model") == "timeout":
        raise anthropic.APITimeoutError(request=None)
    return types.SimpleNamespace(
        content=[types.SimpleNamespace(type="text", text=json.dumps(REPLY))],
        stop_reason="end_turn", usage=usage(COST["in"], COST["out"]))


Messages.create = fake_create          # BEFORE the app installs the cap around it

import backend.main as main            # noqa: E402
import backend.core as core            # noqa: E402
import db_write                        # noqa: E402
import import_enrich                   # noqa: E402
import research_layer as rl            # noqa: E402
import research_predict as rp          # noqa: E402
import spend_cap as sc                 # noqa: E402
import jwt                             # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

db_write.DB = os.path.join(TMP, "t.db")
REPLY.update({c: 7.0 for c in db_write.FICTION_COMPONENTS})
REPLY.update({c: 7.0 for c in db_write.NONFICTION_COMPONENTS})
# Never the repo's own research files, and no key needed.
rp.save_cache = lambda *a, **k: None
rp.db_cache_put = lambda *a, **k: None
rl.load_key = lambda *a, **k: "test-key"
rp.get_client = lambda *a, **k: anthropic.Anthropic(api_key="test-key")
core._COLD_FOLD_SIDECAR = os.path.join(TMP, "fold.json")

_results = []


def check(name, ok, detail=""):
    _results.append(bool(ok))
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + (f"  — {detail}" if detail and not ok else ""))


clock = {"t": dt.datetime(2026, 12, 25, 12, tzinfo=dt.timezone.utc).timestamp()}


def reset():
    sc._mine.clear(); sc._held.clear(); sc._others.clear(); sc._guests.clear(); CALLS.clear()
    core._rl_hits.clear()
    for k in db_write.app_state_prefix("spend:"):
        db_write.app_state_delete(k)


def spend(user, usd, worker=None):
    if worker:
        db_write.app_state_put(f"spend:{user}:{sc._today()}:{worker}", str(usd), ttl_s=9e6)
        sc._others.clear()
    else:
        sc._charge(user, usd)


def refused(user):
    try:
        with sc.paid_by(user):
            anthropic.Anthropic(api_key="k").messages.create(model="claude-opus-4-8", max_tokens=1, messages=[])
        return None
    except sc.SpendCapReached as e:
        return e


print("\nprices")
near = lambda a, b: abs(a - b) < 1e-6
# Three real calls from docs/prediction-provider-calls.csv, with their recorded cost.
check("Sonnet matches a real call", near(sc.price("claude-sonnet-4-6", usage(12647, 217)), 0.041196))
check("Opus matches a real call", near(sc.price("claude-opus-4-8", usage(1495, 300)), 0.014975))
check("a web search is included", near(sc.price("claude-opus-4-8", usage(40506, 1141, 1)), 0.241055))
check("cached input is priced", near(sc.price("claude-opus-4-8", usage(
    cache_read_input_tokens=1_000_000, cache_creation_input_tokens=1_000_000)), 6.75))
check("an unknown model is priced above every known one, never free",
      sc.price("some-new-model", usage(1000, 1000)) > max(sc.price(m, usage(1000, 1000)) for m in sc.RATES))
src = {f: open(f, encoding="utf-8").read() for f in glob.glob(os.path.join(ROOT, "*.py"))
       + glob.glob(os.path.join(ROOT, "backend", "**", "*.py"), recursive=True)
       if not os.path.basename(f).startswith("test_")}
models = {m for s in src.values() for m in re.findall(r'^[A-Z_]*MODEL\s*=\s*"(claude-[^"]+)"', s, re.M)}
check("every model the app uses has a price", len(models) >= 2 and all(
    sc.rate_for(m) != sc.UNKNOWN_RATE for m in models), str(models))
other = [os.path.basename(f) for f, s in src.items()
         if re.search(r"messages\.(stream|parse|batches)\b|\.beta\.|AsyncAnthropic", s)]
check("no code uses an SDK call the cap doesn't wrap", not other, str(other))

print("\nlocal development")
check("nothing is metered on local SQLite", not sc.enabled())
with sc.paid_by("local"):
    anthropic.Anthropic(api_key="k").messages.create(model="claude-opus-4-8", max_tokens=1, messages=[])
check("…or written to its database", not db_write.app_state_prefix("spend:") and len(CALLS) == 1)

sc.enabled = lambda: True              # from here on, behave like the hosted app
sc._now = lambda: clock["t"]

print("\nthe ceiling")
reset()
check("a reader with allowance left is served", refused("r1") is None and near(sc.spent("r1")[1], 0.03))
spend("r1", 2.98)
n = len(CALLS)
e = refused("r1")
check("over the day's allowance, the call is never made", e is not None and len(CALLS) == n)
check("the message says when it refills", "today’s AI allowance" in str(e) and "midnight UTC" in str(e))
check("…and Retry-After is that long", e.retry_after == 12 * 3600 + 1, str(e.retry_after))
check("another reader is unaffected", refused("r2") is None)
clock["t"] += 86400
check("it refills the next day", refused("r1") is None)
spend("r1", 12.0)
clock["t"] += 86400
e = refused("r1")
check("the month's allowance holds across days", e is not None and "1 January" in str(e), str(e))
clock["t"] += 5 * 86400
check("it refills the next month", refused("r1") is None, str(clock["t"]))
clock["t"] = dt.datetime(2026, 12, 25, 12, tzinfo=dt.timezone.utc).timestamp()
reset()
sc._guests.add("g1")
spend("g1", 0.5); spend("r1", 0.5); spend(core.SEED_USER_ID, 9.0)
check("a guest account gets less", refused("g1") is not None and refused("r1") is None)
check("the owner gets more", refused(core.SEED_USER_ID) is None)
os.environ["X_CAP"] = "4/20"
check("limits come from the environment", sc._limits("X_CAP", (1, 2)) == (4.0, 20.0))
os.environ["X_CAP"] = "lots"
check("a bad setting keeps the default, not 'unlimited'", sc._limits("X_CAP", (1, 2)) == (1, 2))

print("\ncounting")
reset()
spend("r1", 1.6); spend("r1", 1.5, worker="another-worker")
check("another worker's spending counts", refused("r1") is not None, str(sc.spent("r1")))
reset()
ts = [threading.Thread(target=sc._charge, args=("r1", 0.01)) for _ in range(40)]
[t.start() for t in ts]; [t.join() for t in ts]
rows = db_write.app_state_prefix("spend:r1:")
check("parallel charges are all kept, in one row", len(rows) == 1 and near(float(list(rows.values())[0]), 0.40), str(rows))
reset()
spend("r1", 2.90)
sc._held["r1"] = 0.15
check("calls still running count", refused("r1") is not None)
reset()
try:
    with sc.paid_by("r1"):
        anthropic.Anthropic(api_key="k").messages.create(model="timeout", max_tokens=1, messages=[], tools=[1])
except anthropic.APITimeoutError:
    pass
check("a timed-out call is charged at its estimate and released",
      near(sc.spent("r1")[1], sc.HOLD_SEARCH_USD) and not sc._held)
reset()
put = db_write.app_state_put
db_write.app_state_put = lambda *a, **k: (_ for _ in ()).throw(RuntimeError("db down"))
spend("r1", 3.0)
check("a database failure still counts against this process", refused("r1") is not None)
db_write.app_state_put = put
spend("r1", 0.01)
check("…and the full total is saved on the next charge",
      near(float(list(db_write.app_state_prefix("spend:r1:").values())[0]), 3.01))

print("\nevery paid route is charged to the reader who asked")
READER = "11111111-1111-4111-8111-111111111111"


def headers(user=READER, **claims):
    return {"Authorization": "Bearer " + jwt.encode(
        {"sub": user, "aud": "authenticated", "exp": time.time() + 3600, **claims},
        os.environ["SUPABASE_JWT_SECRET"], algorithm="HS256")}


api = TestClient(main.app, raise_server_exceptions=False)
SCORES = {c: 7.0 for c in db_write.FICTION_COMPONENTS}
NF_SCORES = {c: 7.0 for c in db_write.NONFICTION_COMPONENTS}
db_write.add_recommendation("Zzz Saved", "Epic Fantasy", "A. Writer", SCORES, user_id=READER)
db_write.add_nonfiction_recommendation(title="Zzz Nf Saved", author="A. Writer", genre="Nonfiction",
                                       scores=NF_SCORES, user_id=READER)
PAID = {
    "lookup": ("/api/lookup", {"title": "Zzz Unknown One"}),
    "predict": ("/api/predict/research", {"title": "Zzz Unknown Two", "author": "A", "genre": "Epic Fantasy"}),
    "find books": ("/api/discover/candidates", {"request": "three gloomy books about lighthouses"}),
    "nonfiction predict": ("/api/nonfiction/predict/research", {"title": "Zzz Unknown Three", "author": "A"}),
    "nonfiction find books": ("/api/nonfiction/discover/candidates", {"request": "three books about tides"}),
    "add a series": ("/api/queue/add-series", {"series_name": "Zzz Unknown Series"}),
    "write a blurb": ("/api/recommendations/generate-meta",
                      {"title": "Zzz Saved", "author": "A. Writer", "genre": "Epic Fantasy"}),
    "nonfiction re-predict": ("/api/nonfiction/recommendations/Zzz%20Nf%20Saved/repredict", {}),
}


def reviewed(response):
    """Wait for a save's background review and return how it ended."""
    token = response.json().get("review_id")
    for _ in range(300):
        state = api.get(f"/api/prediction-reviews/{token}", headers=headers()).json().get("status")
        if state != "queued":
            return state
        time.sleep(0.1)
    return "still queued"


def billed():
    return {k.split(":")[1] for k in db_write.app_state_prefix("spend:")}


for name, (path, body) in PAID.items():
    reset()
    r = api.post(path, json=body, headers=headers())
    check(f"{name}: charged to them", CALLS and billed() == {READER}, f"{r.status_code} {r.text[:120]} {billed()} {len(CALLS)}")
    reset()
    spend(READER, 3.0)
    r = api.post(path, json=body, headers=headers())
    check(f"{name}: refused with the reason, nothing spent",
          r.status_code == 429 and "AI allowance" in r.json()["detail"] and not CALLS
          and int(r.headers.get("retry-after", 0)) > 0, f"{r.status_code} {r.text[:160]} {len(CALLS)}")

reset()
r = api.post("/api/lookup", json={"title": "Zzz Unknown Four"},
             headers=headers("guest-1", app_metadata={"guest_of": core.SEED_USER_ID}))
check("a guest is recognised from their verified token", sc.limits_for("guest-1") == sc.GUEST_USD)
api.post("/api/lookup", json={"title": "Zzz Unknown Five"},
         headers=headers("sneaky", user_metadata={"guest_of": "x"}))
check("…and only from there", sc.limits_for("sneaky") == sc.READER_USD)

print("\nbackground work is charged too")
reset()
r = api.post("/api/recommendations", json={"title": "Zzz New Save", "genre": "Epic Fantasy",
             "author": "B. Writer", "scores": SCORES}, headers=headers())
state = reviewed(r)
check("saving a prediction (its blurb, series and reviews)", r.status_code == 200 and state == "updated"
      and len(CALLS) >= 3 and billed() == {READER}, f"{r.status_code} {state} {CALLS} {billed()}")
reset()
r = api.post("/api/books", json={"title": "Zzz Finished", "genre": "Epic Fantasy", "author": "C. Writer",
             "words": 90000, "year_read": 2026, "scores": SCORES}, headers=headers())
check("finishing a book", r.status_code == 200 and CALLS and billed() == {READER}, f"{r.status_code} {r.text[:120]} {billed()} {CALLS}")
reset()
core._author_prior_cache.clear() if hasattr(core._author_prior_cache, "clear") else None
core._build_author_prior(["Zzz Favourite"], READER)
check("the favourite-authors lookup", CALLS and billed() == {READER}, str(billed()))
reset()
anthropic.Anthropic(api_key="k").messages.create(model="claude-opus-4-8", max_tokens=1, messages=[])
check("a call nobody claims is still counted and capped",
      billed() == {sc.UNCLAIMED} and sc.limits_for(sc.UNCLAIMED) == sc.READER_USD)

print("\nrunning out does no damage")
reset(); spend(READER, 3.0)
r = api.get("/api/read-queue", headers=headers())
check("free pages still load", r.status_code == 200, r.text[:120])
cached, load = "Zzz Cached", rp.load_cache
entry = {"author": "A. Writer", "genre": "Epic Fantasy", "scores": SCORES, "conf": "high",
         "blurb": "b", "keywords": "k", "words": 90000}
rp.load_cache = lambda *a, **k: rp.ResearchCache({**load(*a, **k), cached: entry})
r = api.post("/api/predict/research", json={"title": cached, "author": entry["author"],
             "genre": entry["genre"]}, headers=headers())
check("a book already looked up still predicts", r.status_code == 200 and r.json()["from_cache"] and not CALLS,
      f"{r.status_code} {r.text[:160]}")
core._author_prior_cache = core._LRUCache(core._TENANT_CACHE_MAX)
prior = core._build_author_prior(["Zzz Someone"], READER)
check("the favourite-authors lookup weakens quietly", prior["map"] == {"zzz someone": 1.0} and not CALLS)
check("…and the weaker one isn't remembered", core._author_prior_cache.get(("Zzz Someone",)) is None)


def stored():
    con = db_write._connect()
    row = con.execute("SELECT * FROM recommendations WHERE title='Zzz Saved' AND user_id=?", (READER,)).fetchone()
    con.close()
    return tuple(row)


before = stored()
rp.load_cache = load
r = api.post("/api/recommendations/Zzz%20Saved/repredict", headers=headers())
check("re-predict is refused, and the stored scores stay",
      r.status_code == 429 and stored() == before and not CALLS, f"{r.status_code} {r.text[:160]}")
r = api.post("/api/recommendations", json={"title": "Zzz Saved Broke", "genre": "Epic Fantasy",
             "author": "D", "scores": SCORES}, headers=headers())
state = reviewed(r)
check("a book can still be saved, keeping its quick estimate",
      r.status_code == 200 and state == "unavailable" and not CALLS, f"{state} {r.text[:120]}")

db_write.stage_import_rows(READER, [
    {"title": f"Zzz Import {i}", "author": "E", "shelf": "to-read"} for i in range(3)], source="goodreads")
res = import_enrich.enrich_pending(READER)
states = {x["enrich_state"] for x in db_write.get_staging_rows(READER, limit=99)}
check("import rows wait for later instead of failing",
      res["deferred"] == 3 and res["errors"] == 0 and states == {"pending"}, f"{res} {states}")
r = api.post("/api/import/enrich", headers=headers())
check("…and 'classify the rest' says why it can't yet", r.status_code == 429 and "allowance" in r.text)
reset()
res = import_enrich.enrich_pending(READER)
check("with allowance back, they classify", res["classified"] == 3 and billed() == {READER}, str(res))

reset(); spend(sc.DEMO, 99.0)
with sc.paid_by(sc.DEMO):
    ok = anthropic.Anthropic(api_key="k").messages.create(model="claude-opus-4-8", max_tokens=1, messages=[])
check("the public demo keeps its own separate limit", ok is not None)

shutil.rmtree(TMP, ignore_errors=True)
print(f"\n{sum(_results)}/{len(_results)} checks passed")
sys.exit(0 if all(_results) else 1)
