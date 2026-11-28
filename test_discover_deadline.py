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
check("result passes through", bm._with_discover_deadline(lambda x: x * 2, 21) == 42)

# 2. the overall deadline turns a hung generator into a readable 504
orig = bm._DISCOVER_DEADLINE_S
bm._DISCOVER_DEADLINE_S = 0.2
t = time.time()
st = status_of(bm._with_discover_deadline, time.sleep, 2)
check("deadline -> 504 with a readable message",
      st is not None and st[0] == 504 and "too long" in st[1], str(st))
check("the request returns at the deadline, not when the call ends", time.time() - t < 1.5)
bm._DISCOVER_DEADLINE_S = orig

# 3. one call's own timeout is also a readable 504, not a 500
def times_out():
    raise anthropic.APITimeoutError(request=httpx.Request("POST", "https://api.anthropic.com"))
st = status_of(bm._with_discover_deadline, times_out)
check("an SDK timeout -> 504", st is not None and st[0] == 504, str(st))

# 4. other errors are left for the endpoint's existing handling
def boom():
    raise ValueError("x")
try:
    bm._with_discover_deadline(boom)
    check("other errors propagate unchanged", False)
except ValueError:
    check("other errors propagate unchanged", True)

# 5. the client handed to the generators is bounded
c = bm._discover_client(anthropic.Anthropic(api_key="test"))
check("per-call timeout set", c.timeout == bm._DISCOVER_CALL_TIMEOUT_S, str(c.timeout))
check("at most one retry", c.max_retries == 1, str(c.max_retries))

print(f"\n{passed}/{passed + failed} passed")
raise SystemExit(1 if failed else 0)
