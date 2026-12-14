"""
test_guest_link.py — the owner's guest link must open exactly one door
======================================================================
A guest link mints a fresh account that may read the OWNER's library even while
the owner's profile is private. The ways this can go wrong are all about scope:

  * a wrong / old / missing token still working;
  * the private-profile exception leaking to ordinary viewers, or to a guest of a
    DIFFERENT owner;
  * the grant being read from somewhere a user can write (user_metadata);
  * the owner-only routes answering anyone else, or answering on local dev.

Offline: no Supabase, no network. Run:  python3 test_guest_link.py
"""

import json
import os
import sys

PROJECT_ROOT = os.path.dirname(os.path.abspath(__file__))
for p in (PROJECT_ROOT, os.path.join(PROJECT_ROOT, "backend")):
    if p not in sys.path:
        sys.path.insert(0, p)

import guest_link as gl

_results = []


def check(name, condition, detail=""):
    _results.append(bool(condition))
    print(f"  [{'PASS' if condition else 'FAIL'}] {name}" + (f"  — {detail}" if detail else ""))


print("\ntoken + record")
t = gl.new_token()
rec = gl.record_for(t, now=123.0)
check("a fresh token is long and URL-safe", len(t) >= 40 and all(c.isalnum() or c in "-_" for c in t))
check("only the hash is stored", t not in rec and json.loads(rec)["hash"] == gl.hash_token(t))
check("the right token verifies", gl.verify(t, rec))
check("a wrong token doesn't", not gl.verify(gl.new_token(), rec))
check("an empty token doesn't", not gl.verify("", rec))
check("no link stored → nothing verifies", not gl.verify(t, None))
check("a malformed record → nothing verifies", not gl.verify(t, '{"hash": "short"}') and not gl.verify(t, "not json"))
check("replacing the link kills the old token", not gl.verify(t, gl.record_for(gl.new_token())))

print("\nguest accounts")
e1, p1 = gl.guest_credentials()
e2, p2 = gl.guest_credentials()
check("unique guest emails on the guest domain", e1 != e2 and e1.endswith("@" + gl.GUEST_EMAIL_DOMAIN))
check("random, long passwords", p1 != p2 and len(p1) >= 40)
check("guest_of reads app_metadata", gl.guest_of({"guest_of": "owner"}) == "owner")
check("guest_of ignores junk", gl.guest_of(None) == "" and gl.guest_of({"guest_of": 5}) == "")

print("\nprofile resolver")
import main  # noqa: E402  (after sys.path setup)
import backend.routers.account as r_account  # noqa: E402
import backend.core as bcore  # noqa: E402
import backend.routers.profiles as r_profiles  # noqa: E402
from fastapi import HTTPException  # noqa: E402

PROFILES = {
    "owner": {"user_id": "OWNER", "handle": "owner", "is_public": False, "display_name": None},
    "other": {"user_id": "OTHER", "handle": "other", "is_public": False, "display_name": None},
    "open": {"user_id": "OPEN", "handle": "open", "is_public": True, "display_name": None},
}
bcore.db_write.get_profile_by_handle = lambda h: PROFILES.get(h)


def resolves(handle, guest_of=""):
    try:
        return r_profiles._resolve_public_target(handle, guest_of=guest_of)
    except HTTPException as exc:
        return exc.status_code


check("a public profile resolves for anyone", resolves("open") == "OPEN")
check("a private profile 404s for an ordinary viewer", resolves("owner") == 404)
check("a private profile opens for ITS owner's guest", resolves("owner", guest_of="OWNER") == "OWNER")
check("…but not for a guest of someone else", resolves("other", guest_of="OWNER") == 404)
check("a missing handle 404s even for a guest", resolves("nobody", guest_of="OWNER") == 404)


class _Req:
    def __init__(self, auth_header):
        self.headers = {"authorization": auth_header}
        self.client = None


bcore._rate_limit = lambda *a, **k: True
seen = []
bcore.auth.app_metadata_from_header = lambda h: (seen.append(h) or {"guest_of": "OWNER"} if h == "Bearer guest" else {})
check("_cross_user_target grants via verified app_metadata",
      r_profiles._cross_user_target("owner", _Req("Bearer guest"), "G1") == "OWNER" and seen == ["Bearer guest"])
try:
    r_profiles._cross_user_target("owner", _Req("Bearer someone"), "U1")
    ok = False
except HTTPException as exc:
    ok = exc.status_code == 404
check("_cross_user_target still 404s a private profile for a non-guest", ok)
check("user_metadata is never consulted for the grant",
      "user_metadata" not in open(os.path.join(PROJECT_ROOT, "guest_link.py")).read().split("def guest_of")[1])

print("\nowner-only routes")
try:
    r_account._require_owner(bcore.SEED_USER_ID)
    ok = False
except HTTPException as exc:
    ok = exc.status_code == 404
check("local dev (no auth / admin / shared state) → 404 even for the owner", ok)
r_account._guest_links_available = lambda: True
try:
    r_account._require_owner("SOMEONE-ELSE")
    ok = False
except HTTPException as exc:
    ok = exc.status_code == 404
check("a non-owner gets 404", ok)
try:
    r_account._require_owner(bcore.SEED_USER_ID)
    ok = True
except HTTPException:
    ok = False
check("the owner gets through", ok)

print()
n_fail = _results.count(False)
print(f"{len(_results) - n_fail}/{len(_results)} passed")
sys.exit(1 if n_fail else 0)
