"""
backend/main.py — FastAPI wrapper around the existing Python engine.
Run from the project root: uvicorn backend.main:app --reload --port 8000

Layout: this file builds the app (lifespan, docs switch, middleware) and
includes the routers. Routes live in backend/routers/<area>.py; shared state
and helpers (engine caches, cold-start term, rate limiting) in backend/core.py.
The engine modules (db_loader, db_write, predict_engine) must be importable,
which they are when you run from the BookRankingAPP directory.

─────────────────────────────────────────────────────────────────────────────
SECURITY POSTURE — localhost single-user only
─────────────────────────────────────────────────────────────────────────────
This server is designed to run on 127.0.0.1 (localhost) for one user. It has
NO authentication and NO authorisation. Every write/delete endpoint (POST
/api/books, DELETE /api/books/{title}, POST /api/queue, etc.) is intentionally
open — that is safe on loopback but catastrophically unsafe on a network.

DO NOT:
  • bind uvicorn to 0.0.0.0 or any non-loopback address
  • put this behind a reverse proxy that exposes it publicly
  • deploy to a remote server

...without first adding authentication and tightening CORS to an explicit
allowlist. The CORS origin and bind host are read from environment variables
(ALLOWED_ORIGIN, BIND_HOST) so a deliberate change is visible and auditable;
the defaults are the safe localhost values and must not be altered here.
─────────────────────────────────────────────────────────────────────────────
"""

from backend import core  # shared setup: sys.path, os.chdir, caches
import prediction_trace as timing
import os
import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
import account_deletion
import cache_sync
import spend_cap
import auth
from backend.routers import (
    books, tuning, nonfiction, to_read, predict, system, account, reading,
    engine, profiles, library_import,
)


@asynccontextmanager
async def lifespan(app_: FastAPI):
    core._get_engine()  # warm the seed engine at startup (build + cache; invalidate is now lazy)
    # Warm the seed's cold-start term off the request path too. Without this the first
    # reader after a deploy pays the whole ~2s fit synchronously (there is no previous
    # value to serve), which is exactly the stall the stale-while-revalidate cache
    # exists to avoid. Best-effort: a failure here just restores the old behaviour.
    if core.COLD_START_TERM_ENABLED and core._rp is not None:
        try:
            core._cold_term_executor.submit(core._fitted_cold_term, core._uid(None))
        except Exception:
            pass
    # Readers deleted in the last week, whose tokens may still verify.
    if core._shared_state():
        try:
            account_deletion.reload()
        except Exception:
            logging.getLogger("uvicorn.error").warning(
                "couldn't load deleted readers; the next sweep will", exc_info=True)
    # Listen for writes handled by OTHER worker processes. No-op on SQLite/local
    # dev (one process, nothing to synchronise) — see cache_sync.
    try:
        if cache_sync.start(core._apply_remote_invalidation):
            logging.getLogger("uvicorn.error").info(
                "cache_sync: cross-process invalidation active (worker %s)",
                cache_sync.WORKER_ID)
    except Exception:
        logging.getLogger("uvicorn.error").warning(
            "cache_sync failed to start; caches are per-process only",
            exc_info=True)
    yield


# API docs (/docs, /redoc, /openapi.json) disclose the full endpoint schema. Keep
# them on for local dev, but OFF on the hosted app (AUTH_ENABLED=1) so an
# unauthenticated caller can't enumerate the API. EXPOSE_DOCS=1 forces them back on
# (e.g. to debug a deploy). Deploy verification uses the token-free /api/version
# route, which is unaffected by this.
_EXPOSE_DOCS = (not auth.AUTH_ENABLED) or os.environ.get("EXPOSE_DOCS", "0").strip() == "1"
app = FastAPI(
    title="Reading Ledger API", version="1.0", lifespan=lifespan,
    docs_url="/docs" if _EXPOSE_DOCS else None,
    redoc_url="/redoc" if _EXPOSE_DOCS else None,
    openapi_url="/openapi.json" if _EXPOSE_DOCS else None,
)

# Safe defaults: localhost only. Override via env vars only for deliberate,
# network-aware deployments that have also added authentication.
_ALLOWED_ORIGIN = os.environ.get("ALLOWED_ORIGIN", "http://localhost:3000")
_BIND_HOST = os.environ.get("BIND_HOST", "127.0.0.1")  # informational; enforced by uvicorn CLI


# ─────────────────────────────────────────────────────────────────────────────
# Unhandled-exception net — MUST be registered BEFORE CORSMiddleware below.
# ─────────────────────────────────────────────────────────────────────────────
# Starlette's own ServerErrorMiddleware sits OUTSIDE every user middleware, so a
# 500 it generates never passes back through CORSMiddleware and goes out with no
# Access-Control-Allow-Origin header. A browser cannot read such a response: it
# reports the request as a network failure — "TypeError: Failed to fetch" — with
# no status and no message. The real error is invisible to the client, and to
# anyone debugging from one.
#
# Registering this first makes CORSMiddleware the OUTER layer (add_middleware
# builds the stack so the LAST registered wraps the earlier ones), so the
# JSONResponse below is a normal response travelling out through CORS and picks
# up the headers. The client then sees an honest 500 with a message instead of a
# phantom connectivity problem.
#
# It changes no successful response, and leaks nothing: the detail is generic and
# the traceback goes to the server log (same discipline as _server_error).
@app.middleware("http")
async def _cors_safe_errors(request: Request, call_next):
    try:
        return await call_next(request)
    except Exception:
        core.log.exception("unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse(
            status_code=500,
            content={"detail": "Something went wrong on the server. "
                                "The error has been logged."},
        )


app.add_middleware(
    CORSMiddleware,
    allow_origins=[_ALLOWED_ORIGIN],
    allow_methods=["*"],
    allow_headers=["*"],
)


# Every AI call this process makes is priced and charged to the reader behind it.
spend_cap.install()
app.add_middleware(spend_cap.BillRequests)


@app.exception_handler(spend_cap.SpendCapReached)
async def _allowance_spent(request: Request, exc: spend_cap.SpendCapReached):
    return JSONResponse(status_code=429, content={"detail": str(exc)},
                        headers={"Retry-After": str(exc.retry_after)})


if os.environ.get("LEDGER_TIMING") == "1":
    app.add_middleware(timing.TraceRequests)


# Routes live in backend/routers/, one module per area, included in the order
# they were originally declared (FastAPI matches the first route that fits).
app.include_router(books.router)
app.include_router(tuning.router)
app.include_router(nonfiction.router)
app.include_router(to_read.router)
app.include_router(predict.router)
app.include_router(system.router)
app.include_router(account.router)
app.include_router(reading.router)
app.include_router(engine.router)
app.include_router(profiles.router)
app.include_router(library_import.router)
