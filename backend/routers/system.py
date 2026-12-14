"""
backend/routers/system.py — Health, version and the cover cache.

Split out of backend/main.py. Shared state and helpers are read as
`core.<name>` so a rebinding in backend.core is seen here.
"""

from backend import core  # first: runs the shared setup (sys.path, os.chdir)
import os
import time
import db_backend
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, AfterValidator, Field
from typing import Annotated
import db_write
import auth

router = APIRouter()


@router.get("/health")
def health(db: int = 0):
    """Liveness. `?db=1` additionally measures the round trip to Postgres.

    The DB probe is OPT-IN and must stay that way: this is the platform's health
    check endpoint, so making it depend on the database would turn a transient
    Postgres blip into a failed health check and a container restart — trading a
    slow request for an outage.

    `?db=1` exists because backend latency is dominated by how far the database is
    and how many round trips a request makes, and neither is measurable from
    outside the deployment. `connect_ms` is a pool borrow (near zero when the pool
    is warm and the connection was verified recently); `query_ms` is one SELECT 1,
    i.e. one round trip to Postgres. Read-only and cheap."""
    out = {"ok": True}
    if db:
        try:
            t0 = time.perf_counter()
            con = db_backend.connect(db_write.DB)
            t1 = time.perf_counter()
            con.execute("SELECT 1").fetchone()
            t2 = time.perf_counter()
            con.close()
            # The same query on a READ-ONLY connection. Reported alongside the
            # transactional one because the difference IS the cost of the implicit
            # BEGIN a pooled connection needs after its return rollback — roughly
            # 2 of every 3 round trips. Without both numbers this probe measures a
            # path most reads no longer take (see db_backend.readonly()).
            t3 = time.perf_counter()
            rcon = db_backend.connect(db_write.DB, readonly=True)
            rcon.execute("SELECT 1").fetchone()
            t4 = time.perf_counter()
            rcon.close()
            out["connect_ms"] = round((t1 - t0) * 1000, 1)
            out["query_ms"] = round((t2 - t1) * 1000, 1)
            out["query_readonly_ms"] = round((t4 - t3) * 1000, 1)
            out["backend"] = db_backend.backend()
            out["pool"] = {"min": getattr(db_backend, "DB_POOL_MIN", None),
                           "max": db_backend.DB_POOL_MAX,
                           "health_ttl_s": getattr(db_backend, "HEALTH_TTL_S", None),
                           # Which pgbouncer mode query traffic is on. 'session'
                           # here means the split silently fell back — the query
                           # pool is then sharing the 15-client cap with the
                           # listeners again. See db_backend's two-pooler note.
                           "query_pooler": db_backend.query_pooler_mode()}
        except Exception as e:
            out["db_error"] = type(e).__name__
    return out


def _resolve_version() -> dict:
    """Build identity of the running backend, resolved ONCE at process start.

    Source order: Railway injects the deployed commit at build time
    (RAILWAY_GIT_COMMIT_SHA / RAILWAY_GIT_BRANCH) — the authoritative hosted
    value; local dev falls back to reading git HEAD; else 'unknown'. Cheap and
    side-effect-free at import (one git call only when the env var is absent)."""
    sha = os.environ.get("RAILWAY_GIT_COMMIT_SHA", "").strip()
    branch = os.environ.get("RAILWAY_GIT_BRANCH", "").strip()
    source = "railway"
    if not sha:
        source = "git"
        try:
            import subprocess
            sha = subprocess.check_output(
                ["git", "rev-parse", "HEAD"], cwd=core.PROJECT_ROOT,
                stderr=subprocess.DEVNULL, timeout=5).decode().strip()
            if not branch:
                branch = subprocess.check_output(
                    ["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd=core.PROJECT_ROOT,
                    stderr=subprocess.DEVNULL, timeout=5).decode().strip()
        except Exception:
            sha, source = "", "unknown"
    return {
        "commit": sha or "unknown",
        "short": sha[:7] if sha else "unknown",
        "branch": branch or "unknown",
        "source": source,
        # Worker count AS THE PROCESS SEES IT. Without this the deployed worker
        # count is only inferrable from the database side (counting cache_sync
        # listener sessions), and that count is misleading behind the Supabase
        # pooler — its server backends outlive a redeploy, so they report the
        # POOLER's age and population rather than the app's. This is the number
        # that actually matters: main.py and db_backend divide the per-process
        # budgets by it, so if it ever disagrees with the Procfile's
        # LEDGER_WORKERS, the Procfile is not the thing starting the server.
        "workers": core.WORKERS,
        "workers_pinned": bool(os.environ.get("LEDGER_WORKERS")
                               or os.environ.get("WEB_CONCURRENCY")),
    }


_VERSION = _resolve_version()


class CoverBook(BaseModel):
    title: core._CleanText
    author: Annotated[str, AfterValidator(lambda v: core._sanitize_user_text(v, 120))] = ""


class CoversRequest(BaseModel):
    books: list[CoverBook] = Field(default_factory=list, max_length=60)


# Generous: /api/covers is a cache read now (no upstream call), and a reader
# scrolling a long list fires a batch every few rows — 120/min was hit by one
# reader browsing (429 measured 2026-11-27).
_RL_COVERS = dict(max_calls=int(os.environ.get("COVERS_RL_MAX", "600")), window_s=60.0)


@router.post("/api/covers")
def get_covers(req: CoversRequest, request: Request):
    """Cover-image URLs for a batch of books, keyed by `book_covers.cover_key`.

    Presentation only: no tenant data is read or written, which is why it is
    unauthenticated (public profiles and /try show covers too). It costs nothing
    but a free Open Library lookup, so it sits on an in-memory per-IP bucket, not a
    shared money bucket. Results are cached per worker and, on the hosted app, in
    `app_state` under `cover:` (never on local SQLite; see book_covers)."""
    core._rate_limit(request, "covers", **_RL_COVERS, user_id=None)
    import book_covers
    shared = core._shared_state()
    # Cache only (max_fetch=0): Open Library tarpits this server's egress, so
    # every unknown book comes back `pending` and the BROWSER looks it up, then
    # reports it via /api/covers/report. See book_covers' module docstring.
    return book_covers.resolve_many(
        [(b.title, b.author) for b in req.books if b.title],
        shared=shared,
        max_fetch=0,
        store_load=db_write.app_state_prefix if shared else None,
        store_put=db_write.app_state_put if shared else None,
    )


class CoverReport(BaseModel):
    title: core._CleanText
    author: Annotated[str, AfterValidator(lambda v: core._sanitize_user_text(v, 120))] = ""
    # An Open Library or Apple Books cover URL, or "" = searched and none exists. Validated
    # strictly in book_covers.record_reported; anything else is dropped.
    url: Annotated[str, Field(max_length=400)] = ""   # Apple artwork URLs run ~150
    # The browser's search version (lib/covers.ts SEARCH_VERSION). A "no cover"
    # from an older search is not stored. 0 = a bundle from before versioning.
    v: int = 0


class CoverReportRequest(BaseModel):
    items: list[CoverReport] = Field(default_factory=list, max_length=60)


@router.post("/api/covers/report")
def report_covers(req: CoverReportRequest, request: Request,
                  user_id: str = Depends(auth.get_current_user_id)):
    """A signed-in reader's browser reporting the covers it looked up, so the
    shared cache fills for everyone. Auth-gated (only invited readers can write
    the shared cache) and first-writer-wins (a known cover is never replaced)."""
    core._rate_limit(request, "covers_report", **_RL_COVERS, user_id=user_id)
    import book_covers
    shared = core._shared_state()
    n = book_covers.record_reported(
        [(i.title, i.author, i.url, i.v) for i in req.items if i.title],
        shared=shared,
        store_load=db_write.app_state_prefix if shared else None,
        store_put=db_write.app_state_put if shared else None,
    )
    return {"stored": n}


@router.get("/api/version")
def version():
    """Deployed backend build identity — the git commit SHA the running process
    was built from, so a deploy is verifiable with one curl:
    `GET /api/version` → {"short": "<sha7>", "commit": ..., "branch": ..., "source": ...}.

    PUBLIC/unauthenticated by design: a build id is less revealing than the
    already-public /openapi.json, and deploy verification must work without a
    token. Resolved once at process start (see _resolve_version), so this is a
    constant-time dict return — no git call per request. NOT snapshotted to the
    static showcase (it's a live-backend deploy marker, meaningless there)."""
    return _VERSION
