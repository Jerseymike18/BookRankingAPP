"""
test_discover_deadline.py — Discover's LLM calls are time-bounded (offline)
==========================================================================
Regression gate for 2026-11-28: a slow Goodreads web_search on "Legend of the
Galactic Heroes" held /api/discover/candidates open for 10+ minutes (no per-call
timeout, 4 retries) until the connection was cut, and the reader saw only
"Couldn't reach the server". Discover now runs under a deadline with a bounded
client. No network: the generators here are fakes.
"""
import os
import sys
import time

PROJECT_ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, PROJECT_ROOT)

import anthropic
import httpx
from fastapi import HTTPException

import backend.main as bm
import backend.core as bcore  # noqa: E402
import backend.routers.predict as r_predict  # noqa: E402

passed = failed = 0


def check(name, cond, detail=""):
    global passed, failed
    if cond:
        passed += 1
        print(f"  [PASS] {name}")
    else:
        failed += 1
        print(f"  [FAIL] {name}  {detail}")


def status_of(fn, *a):
    try:
        fn(*a)
        return None
    except HTTPException as e:
        return e.status_code, e.detail


# 1. a normal result passes straight through
check("result passes through", bcore._with_discover_deadline(lambda x: x * 2, 21) == 42)

# 2. the overall deadline turns a hung generator into a readable 504
orig = bcore._DISCOVER_DEADLINE_S
bcore._DISCOVER_DEADLINE_S = 0.2
t = time.time()
st = status_of(bcore._with_discover_deadline, time.sleep, 2)
check("deadline -> 504 with a readable message",
      st is not None and st[0] == 504 and "too long" in st[1], str(st))
check("the request returns at the deadline, not when the call ends", time.time() - t < 1.5)
bcore._DISCOVER_DEADLINE_S = orig

# 3. one call's own timeout is also a readable 504, not a 500
def times_out():
    raise anthropic.APITimeoutError(request=httpx.Request("POST", "https://api.anthropic.com"))
st = status_of(bcore._with_discover_deadline, times_out)
check("an SDK timeout -> 504", st is not None and st[0] == 504, str(st))

# 4. other errors are left for the endpoint's existing handling
def boom():
    raise ValueError("x")
try:
    bcore._with_discover_deadline(boom)
    check("other errors propagate unchanged", False)
except ValueError:
    check("other errors propagate unchanged", True)

# 5. the client handed to the generators is bounded
c = bcore._discover_client(anthropic.Anthropic(api_key="test"))
check("per-call timeout set", c.timeout == bcore._DISCOVER_CALL_TIMEOUT_S, str(c.timeout))
check("at most one retry", c.max_retries == 1, str(c.max_retries))

# 6. the memory-only fallback (discover_fallback.generate_from_memory)
import json as _json
import discover_fallback as dfb


class _Msg:
    def __init__(self, text):
        self.content = [type("B", (), {"text": text})()]


class FakeClient:
    """Stands in for anthropic.Anthropic: records calls, returns canned JSON."""
    def __init__(self, payload):
        self.payload, self.calls = payload, []
        self.messages = self

    def create(self, **kw):
        self.calls.append(kw)
        return _Msg(self.payload)

    def with_options(self, **kw):
        return self


payload = _json.dumps({"candidates": [
    {"title": "Ambition", "author": "Yoshiki Tanaka", "series": "Legend of the Galactic Heroes",
     "series_number": 2, "genre": "Science Fiction (Soft)"},
    {"title": "Dawn", "author": "Yoshiki Tanaka", "series": "Legend of the Galactic Heroes",
     "series_number": 1, "genre": "Not A Real Genre"},
    {"title": "Already Read", "author": "X", "series": None, "series_number": None, "genre": "Fantasy"},
]})
fc = FakeClient(payload)
r = dfb.generate_from_memory("Legend of the Galactic Heroes", ["Science Fiction (Soft)", "Fantasy"],
                             ["already read"], fc, "model-x")
titles = [c["title"] for c in r["candidates"]]
check("fallback orders a series by number", titles == ["Dawn", "Ambition"], str(titles))
check("fallback drops read/saved titles", "Already Read" not in titles)
check("fallback nulls a genre outside the reader's list", r["candidates"][0]["genre"] is None)
check("fallback carries the memory note", r["note"] == dfb.FALLBACK_NOTE and r["sources"] == [])
check("fallback makes one tool-free call", len(fc.calls) == 1 and "tools" not in fc.calls[0])
check("unreadable reply -> empty list, still noted",
      dfb.generate_from_memory("x", ["Fantasy"], [], FakeClient("not json"), "m")["candidates"] == [])

# 7. end to end: a hung Goodreads search falls back instead of failing.
# The route drops titles the reader has read or saved, and it reads the real
# library (books.db). So this payload uses made-up titles: real ones (Dawn,
# Ambition) were silently filtered once they were saved to the To-Read list.
from fastapi.testclient import TestClient
e2e_payload = _json.dumps({"candidates": [
    {"title": "Zzyqx Ascendant", "author": "Test Author", "series": "The Zzyqx Cycle",
     "series_number": 2, "genre": "Science Fiction (Soft)"},
    {"title": "Zzyqx Rising", "author": "Test Author", "series": "The Zzyqx Cycle",
     "series_number": 1, "genre": "Science Fiction (Soft)"},
]})
orig = (bcore._DISCOVER_DEADLINE_S, r_predict._DISCOVER_FALLBACK_S, bcore._rp.generate_candidates, bcore._rp.get_client)
bcore._DISCOVER_DEADLINE_S, r_predict._DISCOVER_FALLBACK_S = 1.5, 1.0
bcore._rp.generate_candidates = lambda *a, **k: time.sleep(5)
bcore._rp.get_client = lambda *a, **k: FakeClient(e2e_payload)
try:
    with TestClient(bm.app) as tc:
        t = time.time()
        resp = tc.post("/api/discover/candidates", json={"request": "The Zzyqx Cycle"})
        body = resp.json()
        check("slow search -> 200 with the fallback list",
              resp.status_code == 200 and [c["title"] for c in body.get("candidates", [])] == ["Zzyqx Rising", "Zzyqx Ascendant"],
              f"{resp.status_code} {str(body)[:160]}")
        check("the fallback note reaches the client", body.get("note") == dfb.FALLBACK_NOTE)
        check("answered within the deadline", time.time() - t < 4)
finally:
    bcore._DISCOVER_DEADLINE_S, r_predict._DISCOVER_FALLBACK_S, bcore._rp.generate_candidates, bcore._rp.get_client = orig

print(f"\n{passed}/{passed + failed} passed")
raise SystemExit(1 if failed else 0)
