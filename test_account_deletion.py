"""
test_account_deletion.py — deleting an account must erase ONE reader, completely
===============================================================================
The ways this goes wrong are all quiet:

  * a table nobody remembered keeps the reader's rows;
  * someone else's rows, or the owner's library, go too;
  * the account is removed but its data isn't (nobody can ever finish the job);
  * a device still holding a valid token, or a late background job, writes rows back;
  * a signed-in device alone is enough, with no password.

Throwaway database, no Supabase, no network. Run:  python3 test_account_deletion.py
"""
import contextlib
import io
import itertools
import json
import os
import re
import shutil
import sys
import tempfile
import urllib.error

ROOT = os.path.dirname(os.path.abspath(__file__))
for p in (ROOT, os.path.join(ROOT, "backend")):
    if p not in sys.path:
        sys.path.insert(0, p)

import main  # noqa: E402,F401  (runs the shared setup)
import account_deletion  # noqa: E402
import auth  # noqa: E402
import cache_sync  # noqa: E402
import db_backend  # noqa: E402
import db_write  # noqa: E402
import signup  # noqa: E402
import backend.core as core  # noqa: E402
import backend.routers.account as r_account  # noqa: E402
from fastapi import HTTPException  # noqa: E402

GONE = "11111111-1111-4111-8111-111111111111"
KEPT = "22222222-2222-4222-8222-222222222222"
OWNER = db_backend.DEFAULT_USER_ID
_results = []


def check(name, condition, detail=""):
    _results.append(bool(condition))
    print(f"  [{'PASS' if condition else 'FAIL'}] {name}" + (f"  — {detail}" if detail else ""))


def status(fn, *a, **k):
    try:
        return fn(*a, **k)
    except HTTPException as exc:
        return exc.status_code


# ── A scratch copy holding every table, each with a row for both readers ──────
tmp = tempfile.mkdtemp(prefix="ledger-delete-")
db = os.path.join(tmp, "books.db")
shutil.copy(os.path.join(ROOT, "books.db"), db)
db_write.DB = db
os.environ["SQLITE_PATH"] = db

with contextlib.redirect_stdout(io.StringIO()):
    for name in dir(db_write):
        if name.startswith("_ensure_"):
            fn = getattr(db_write, name)
            if fn.__code__.co_argcount == 0:
                fn()
    db_write._notes_connect().close()


_n = itertools.count(9000)      # some columns are unique across readers


def fill(con, table, uid):
    """One row for `uid`, with a stand-in for every column that insists on a value."""
    row = {"user_id": uid}
    for _, col, typ, notnull, default, _pk in con.execute(f'PRAGMA table_info("{table}")').fetchall():
        if col == "user_id" or col == "id" and "INT" in (typ or "").upper():
            continue
        if notnull or _pk or col == "title":
            number = any(t in (typ or "").upper() for t in ("INT", "REAL", "NUM", "DOUB"))
            row[col] = next(_n) if number else f"{col}-{uid[:4]}-{next(_n)}"
    cols = ", ".join(f'"{c}"' for c in row)
    con.execute(f'INSERT INTO "{table}" ({cols}) VALUES ({", ".join("?" * len(row))})', list(row.values()))


def rows(table, uid, path=db):
    con = db_backend.connect(path)
    n = con.execute(f'SELECT COUNT(*) FROM "{table}" WHERE user_id=?', (uid,)).fetchone()[0]
    con.close()
    return n


con = db_backend.connect(db)
tables = db_backend.tables_with_column(con, "user_id")
for t in tables:
    for uid in (GONE, KEPT):
        fill(con, t, uid)
con.commit()
con.close()
con = db_write._notes_connect()
for uid in (GONE, KEPT):
    fill(con, "book_notes", uid)
con.commit()
con.close()
notes_db = db_write._private_db_path()


def keys(uid):
    return [f"epoch:fiction:{uid}", f"repredict:{uid}:tok", f"coldfold:v1:{uid}", f"spend:{uid}:20261230:w1"]


for uid in (GONE, KEPT):
    for k in keys(uid):
        db_write.app_state_put(k, "1")
    db_write.rate_limit_try("llm", f"user:{uid}", 5, 60)
db_write.app_state_put("cover:Dune|Frank Herbert", "https://example.org/c.jpg")

print("\nnothing is missed")
declared = set(re.findall(r"CREATE TABLE IF NOT EXISTS (\w+)", open(db_write.__file__).read()))
declared -= {"retest_ratings", "book_text", "jobs", "book_notes"}   # files of their own
shared = {"research_cache", "component_corrections", "genre_weights", "gcomp_weights",
          "nonfiction_genre_weights", "nonfiction_gcomp_weights", "app_state", "rate_limit_hits"}
con = db_backend.connect(db)
every = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table' "
                                   "AND name NOT LIKE 'sqlite_%'").fetchall()}
con.close()
check("the scratch copy has every table the app makes", declared <= every, str(declared - every))
check("every table names its reader, or is known to be shared", every - set(tables) == shared,
      str((every - set(tables)) ^ shared))

print("\nwho can't be erased")
owner_before = {t: rows(t, OWNER) for t in tables}
for bad in (OWNER, OWNER.upper(), "", None, "%", "all"):
    try:
        db_write.delete_reader(bad)
        ok = False
    except db_write.ValidationError:
        ok = True
    check(f"refuses {bad!r:.24}", ok)

print("\nthe erase")
erased = db_write.delete_reader(GONE)
left = [t for t in tables if rows(t, GONE)] + (["book_notes"] if rows("book_notes", GONE, notes_db) else [])
check(f"no rows left in any of {len(tables) + 1} tables", not left, str(left))
check("reports what it erased", all(erased[t] == 1 for t in tables) and erased["book_notes"] == 1)
check("operational keys and rate-limit rows go too",
      all(db_write.app_state_get(k) is None for k in keys(GONE)) and erased["rate_limit_hits"] == 1)
check("another reader keeps every row", all(rows(t, KEPT) == 1 for t in tables)
      and rows("book_notes", KEPT, notes_db) == 1
      and all(db_write.app_state_get(k) == "1" for k in keys(KEPT)))
check("the owner's library is untouched", owner_before == {t: rows(t, OWNER) for t in tables}
      and owner_before["books"] > 100)
check("shared book data stays", db_write.app_state_get("cover:Dune|Frank Herbert") is not None)
check("erasing again is harmless", sum(db_write.delete_reader(GONE).values()) == 0)

con = db_backend.connect(db)
fill(con, "books", GONE)
con.execute("CREATE TRIGGER stop BEFORE DELETE ON series_meta BEGIN SELECT RAISE(ABORT, 'no'); END")
fill(con, "series_meta", GONE)
con.commit()
try:
    db_write.delete_reader(GONE)
    ok = False
except Exception:
    ok = rows("books", GONE) == 1
check("a failure part-way erases nothing", ok)
con.execute("DROP TRIGGER stop")
con.commit()
con.close()
db_write.delete_reader(GONE)

# ── The route, with Supabase replaced ─────────────────────────────────────────
print("\nthe route")
auth.AUTH_ENABLED = True
signup.ADMIN_ENABLED = True
core._shared_state = lambda: True
core._rate_limit = lambda *a, **k: True
published = []
cache_sync.publish = lambda scope, uid: published.append((scope, uid))
CLAIMS = {
    "gone": {"sub": GONE, "email": "gone@example.com", "app_metadata": {}},
    "guest": {"sub": GONE, "email": "g@example.com", "app_metadata": {"guest_of": OWNER}},
    "owner": {"sub": OWNER, "email": "o@example.com", "app_metadata": {}},
    "faker": {"sub": GONE, "email": "gone@example.com", "user_metadata": {"guest_of": OWNER}},
}
auth._verify = lambda tok: CLAIMS[tok]
calls = []
fail_delete = []


def supabase(path, method, body=None):
    calls.append((method, path))
    if path.startswith("token"):
        if body["password"] != "right":
            raise urllib.error.HTTPError(path, 400, "bad", {}, None)
        return {"user": {"id": GONE}}
    # What must already be true by the time the sign-in is removed:
    calls.append(("rows", rows("books", GONE)))
    if fail_delete:
        raise urllib.error.HTTPError(path, fail_delete[0], "x", {}, None)
    return {}


signup._admin_request = supabase


class Req:
    client = None

    def __init__(self, tok):
        self.headers = {"authorization": f"Bearer {tok}"}


def refill():
    c = db_backend.connect(db)
    fill(c, "books", GONE)
    c.commit()
    c.close()


def delete(tok, **body):
    uid = auth.get_current_user_id(f"Bearer {tok}")
    calls.clear()
    return r_account.delete_account(r_account.DeleteAccountRequest(**body), Req(tok), uid)


refill()
check("a reader is asked for their password", r_account.get_account(Req("gone"), GONE) == {"confirm": "password"})
check("a guest is asked for the word", r_account.get_account(Req("guest"), GONE) == {"confirm": "word"})
check("calling yourself a guest in editable metadata doesn't skip the password",
      r_account.get_account(Req("faker"), GONE) == {"confirm": "password"})
check("the owner gets 404, both ways", status(r_account.get_account, Req("owner"), OWNER) == 404
      and status(delete, "owner", password="right") == 404)
check("no password, a wrong one, or just the word: refused, nothing erased",
      [status(delete, "gone", **b) for b in ({}, {"password": "wrong"}, {"confirm": "DELETE"})] == [400] * 3
      and rows("books", GONE) == 1 and not account_deletion.is_blocked(GONE))
check("a guest without the word: refused", status(delete, "guest", confirm="yes") == 400 and rows("books", GONE) == 1)

fail_delete.append(500)
check("if the sign-in can't be removed they are told, and can still get in to retry",
      status(delete, "gone", password="right") == 502 and rows("books", GONE) == 0
      and status(auth.get_current_user_id, "Bearer gone") == GONE)
fail_delete[:] = [404]
refill()
check("a retry finishes even when the sign-in is already gone", status(delete, "gone", password="right") == {"ok": True})
check("the data went before the sign-in did", ("rows", 0) in calls)
check("the other workers were told", (account_deletion.SCOPE, account_deletion.EVERYONE) in published)

print("\nstaying deleted")
check("a token that outlives the account is refused", status(auth.get_current_user_id, "Bearer gone") == 401)
CLAIMS["kept"] = {"sub": KEPT}
check("everyone else still gets in", status(auth.get_current_user_id, "Bearer kept") == KEPT)
account_deletion._blocked = set()
core._apply_remote_invalidation(account_deletion.SCOPE, account_deletion.EVERYONE)
check("another worker learns of it from the notification", account_deletion.is_blocked(GONE))
refill()
account_deletion.sweep()
check("a late background write is swept away", rows("books", GONE) == 0 and rows("books", KEPT) == 1)
check("the marker outlives the sweep, and names only the id",
      json.loads(db_write.app_state_get(f"deleted:{GONE}")) > 0)
refill()
db_write.app_state_put(f"deleted:{GONE}", "1.0")
account_deletion.sweep()
check("the sweep stops after an hour", rows("books", GONE) == 1)

core._shared_state = lambda: False
check("off the hosted app there is nothing to delete", status(r_account.get_account, Req("gone"), GONE) == 404)

shutil.rmtree(tmp, ignore_errors=True)
print(f"\n{sum(_results)}/{len(_results)} checks passed")
sys.exit(0 if all(_results) else 1)
