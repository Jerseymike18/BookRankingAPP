"""
backend/core.py — shared state and helpers for the API: the per-tenant engine
caches, the cold-start term, rate limiting, error mapping and the helpers more
than one router needs. Split out of backend/main.py (2026-12-14); the module-
level setup below (sys.path, os.chdir, optional LLM imports) runs on first
import, before any router loads.

Routers reference these names as `core.<name>` (never `from backend.core
import ...`) so a test or a runtime toggle that rebinds one here is seen
everywhere — exactly as when everything lived in one module.
"""

import sys
import prediction_trace as timing
import os
import math
import io
import contextlib
import json
import logging
import time
from collections import defaultdict, deque, OrderedDict
import db_backend
import threading

# Make the project root importable regardless of where uvicorn is launched from
PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)
os.chdir(PROJECT_ROOT)  # books.db is resolved relative to cwd

from fastapi import HTTPException, Request
from pydantic import BaseModel, AfterValidator
from typing import Optional, Annotated

import pandas as pd
import numpy as np
# The project modules below are imported here, once, even where only a router
# uses them: importing core loads the whole engine chain up front, as before.
import db_loader
import db_write
import account_deletion
import cache_sync
import spend_cap
import goodreads_import
import shelf_export
import score_explain
import import_enrich
import star_priors
import user_weights
import score_anchors as sa
import predict_engine as pe
import views as views_mod
import validate_engine as ve
import nonfiction_engine as nfe
import auth
import signup as signup_mod
import guest_link
import track_record as tr
import engine_validation as ev
import engine_parameters as ep
import delta_log_view
import timeline_month
import genre_affinity as gaff

# research_predict is optional: it requires apikey.txt and heavy LLM deps.
# Imported at module level so the import cost is paid once, not per request.
# Handlers that need it check `_rp` is not None before using.
try:
    import research_predict as _rp
    import research_layer as _rl
    import nonfiction_research as _nr
    import nonfiction_walkforward as _nfw  # read-only LOO helper (nonfiction interval)
except ImportError:
    _rp = None  # server starts fine; LLM endpoints return 503
    _rl = None
    _nr = None
    _nfw = None

# repredict_on_add pulls in the LLM research path (rp + hybrid); guarded the same
# way so the server still starts when those deps are absent (feature just no-ops).
try:
    import repredict_on_add as _repred
except Exception:
    _repred = None

# How many uvicorn worker PROCESSES this deployment runs (Procfile:
# --workers ${WEB_CONCURRENCY:-2}). Read here, not to spawn anything, but because
# several in-process budgets have to be divided by it to keep their AGGREGATE the
# same — see _rate_limit and the background-grounding executor below.
WORKERS = max(1, int(os.environ.get("WEB_CONCURRENCY", "1")))

# Serializes background cohort re-predictions so overlapping adds never contend on
# the writer. The work runs off the request thread; the add-book response returns
# first. CrossProcessLock, not threading.Lock: under --workers this has to hold
# across PROCESSES too, which on Postgres it does via a session advisory lock (on
# SQLite it degrades to exactly the threading.Lock it replaced).
_repred_lock = db_write.CrossProcessLock("repredict")

# After-save background grounding (Phase 3 of the latency work): when a book is
# saved to recommendations with memory-only scores, ground it server-side and
# upgrade its stored prediction — off the interactive path. A DEDICATED small
# executor (not FastAPI's request threadpool) drains the work so pending
# groundings queue here instead of holding request threads, and its width bounds
# how many web_search calls run at once. That bound is deliberate and load-bearing:
# the concurrency A/B (2026-07-21) showed grounded calls trip the Anthropic rate
# limiter and self-throttle past ~5-6 concurrent, so background grounding stays
# LOW (default 3) to leave rate-budget headroom for a user's live Discover refine.
# BACKGROUND_GROUND_CONCURRENCY=0 disables the feature (saves stay memory-scored).
from concurrent.futures import ThreadPoolExecutor as _ThreadPoolExecutor
# Divided by the worker count: this bound is a rate-budget bound against the
# Anthropic API, and the 2026-07-21 A/B found grounded calls self-throttle past
# ~5-6 concurrent. Each worker owns its own executor, so N workers at the full
# width would be N x the concurrency the A/B actually validated.
_BG_GROUND_CONCURRENCY = int(os.environ.get("BACKGROUND_GROUND_CONCURRENCY", "3"))
_BG_GROUND_CONCURRENCY = (max(1, _BG_GROUND_CONCURRENCY // max(1, int(
    os.environ.get("WEB_CONCURRENCY", "1")))) if _BG_GROUND_CONCURRENCY > 0 else 0)
_metadata_executor = _ThreadPoolExecutor(max_workers=2, thread_name_prefix="metadata")


_metadata_slots = threading.BoundedSemaphore(32)


def submit_metadata(fn, *args):
    """Only queue optional work after a successful commit."""
    from contextvars import copy_context
    if not _metadata_slots.acquire(blocking=False):
        timing.emit("metadata_rejected")
        return None

    def run():
        try:
            return fn(*args)
        except Exception:
            timing.emit("metadata_failed")
        finally:
            _metadata_slots.release()

    try:
        return _metadata_executor.submit(copy_context().run, run)
    except RuntimeError:
        _metadata_slots.release()
        timing.emit("metadata_rejected")
        return None


_ground_executor = (_ThreadPoolExecutor(max_workers=_BG_GROUND_CONCURRENCY,
                                        thread_name_prefix="bg-ground")
                    if _BG_GROUND_CONCURRENCY > 0 else None)

# Hybrid per-component sourcing (data-driven policy). Separately guarded so a
# failure here never disables the core research path; predict falls back to
# pure-memory scores if it is unavailable or disabled.
try:
    import hybrid_researcher as _hybrid
except Exception:
    _hybrid = None


# ─────────────────────────────────────────────────────────────────────────────
# CONFORMAL PREDICTION INTERVALS  (additive — never changes a point prediction)
# ─────────────────────────────────────────────────────────────────────────────
# calibration/residuals.json is a precomputed OFFLINE snapshot of leave-one-out
# residuals bucketed by data density, built by:
#     python3 validate_engine.py --write-residuals
# We load it ONCE at import (never per request — LOO refits ~127 times) and use
# it to attach an 80% interval to /api/predict/instant. If the file is missing,
# the interval fields are simply omitted; a width is never invented. If the file
# was built by a different engine (hash mismatch) we warn once and mark served
# intervals "stale".
import intervals as _intervals

_RESIDUALS_PATH = os.path.join(PROJECT_ROOT, "calibration", "residuals.json")
_RESIDUALS = _intervals.load_residuals(_RESIDUALS_PATH)
_ENGINE_HASH = _intervals.engine_hash(PROJECT_ROOT)
if _RESIDUALS is not None and _RESIDUALS.get("engine_hash") != _ENGINE_HASH:
    import logging
    logging.getLogger("uvicorn.error").warning(
        "calibration/residuals.json was built by a different engine "
        "(table=%s, serving=%s); prediction intervals will be marked 'stale'. "
        "Regenerate with `python3 validate_engine.py --write-residuals`.",
        _RESIDUALS.get("engine_hash"), _ENGINE_HASH)

# Fraction of the 80% interval half-width added to the point estimate for the
# read-queue "Upside" rank. 0.45 ≈ the P76 outcome — a good result you'd beat
# ~1 in 4 (above the median P50, which is ~the point). Higher is more optimistic
# (1.0 ≈ the ~P90 ceiling — beaten only ~1 in 10, over-optimistic across a whole
# TBR). Still scaled per author-density bucket, so thin-author / frontier picks
# keep proportionally more upside. Calibrated on the researched LOO residuals
# (P76 upside offset / P80 half-width = 0.45).
UPSIDE_FRAC = 0.45


# ─────────────────────────────────────────────────────────────────────────────
# ENGINE CACHE
# ─────────────────────────────────────────────────────────────────────────────
# The engine tuple (books, gw, gcw, coeffs, r2, resid_sd, ginfo, upstream) is
# expensive to produce: it reads the DB, fits a regression, and computes genre
# bias. We build it once at startup and serve all endpoints from the cache.
# Write endpoints call _invalidate_engine() after a successful db_write so the
# next read reflects the change.

# Per-TENANT engine caches, keyed by user_id. Each user's engine is built from
# THEIR scoped books (db_loader / nonfiction_engine filter by user_id), so one
# tenant's data can never leak into another's ranking/prediction. Local single-
# user dev (AUTH_ENABLED off) uses the one DEFAULT_USER_ID key, so its behavior
# is unchanged. Endpoints pass the token-derived user_id; a missing one falls
# back to the default so not-yet-threaded call sites stay correct locally.
_TENANT_CACHE_MAX = int(os.environ.get("TENANT_CACHE_MAX", "256"))


class _LRUCache:
    """Thread-safe, size-capped LRU exposing the dict subset the cache sites use:
    c[k], c[k]=v, c.get(k), c.pop(k, default), k in c, len(c). Evicts the least-
    recently-used entry past `maxsize`. Its lock guards ONLY the tiny dict ops,
    never the expensive value construction (callers build values outside the
    cache) — so it adds no contention to engine builds and cannot deadlock on the
    seed-model recursion inside _build_engine_for."""

    def __init__(self, maxsize: int):
        self._d = OrderedDict()
        self._max = max(1, maxsize)
        self._lock = threading.Lock()

    def get(self, key, default=None):
        with self._lock:
            if key not in self._d:
                return default
            self._d.move_to_end(key)
            return self._d[key]

    def __getitem__(self, key):
        with self._lock:
            self._d.move_to_end(key)
            return self._d[key]

    def __setitem__(self, key, value):
        with self._lock:
            self._d[key] = value
            self._d.move_to_end(key)
            while len(self._d) > self._max:
                self._d.popitem(last=False)   # evict least-recently-used

    def pop(self, key, default=None):
        with self._lock:
            return self._d.pop(key, default)

    def clear(self):
        with self._lock:
            self._d.clear()

    def __contains__(self, key):
        with self._lock:
            return key in self._d

    def __len__(self):
        with self._lock:
            return len(self._d)


# Capped so total memory can't grow without bound as the tenant count rises (each
# engine tuple holds a books DataFrame + a fitted regression). Eviction is always
# safe — every value is a pure function of committed DB state, so a miss rebuilds
# the identical object. The monotonic _engine_epoch token (defined below) is
# deliberately NOT capped: it must never reset, or _corr_statics staleness
# detection could be fooled.
_engine_cache = _LRUCache(_TENANT_CACHE_MAX)
_nf_engine_cache = _LRUCache(_TENANT_CACHE_MAX)

# Guards the single-flight in _get_engine: which (uid, epoch-key) pairs are being
# built right now, and the condition concurrent callers wait on. The token carries
# BOTH the uid and the epoch key — the uid because _build_engine_for recurses into
# the seed's engine and a new tenant shares the seed's (0, 0) epoch key (see
# _get_engine), and the epoch key so a caller waiting on a build that a fresh write
# has already superseded rebuilds rather than accepting a stale tuple. Only the tiny
# set operations happen under the lock — never the build itself.
_engine_building: set = set()
_engine_build_cv = threading.Condition()


def _uid(user_id):
    return user_id or db_backend.DEFAULT_USER_ID


# Cold-start prior (Phase-4 K_USER_PRIOR, v2 — SMOOTH). A tenant without enough
# books to fit a stable model of their own shrinks toward the seed tenant's fitted
# prediction model (coeffs / genre bias+trust / upstream) instead of switching to
# it wholesale. Their OWN books + weights are still used for listing and WA ranking
# — WA is computed from their EFFECTIVE weights (the global defaults overlaid with
# any of their own overrides) + their own scores in db_loader, so rankings stay
# correctly per-user. This crash-proofs the 0-book case (pe.fit_regression on an
# empty frame raises — the multi-tenant cold-start 500) and gives brand-new users
# working predictions from book #1.
#
# The seed is the local single-user (Michael / DEFAULT_USER_ID), who ALWAYS fits
# his own model with no blending at all (the short-circuit in _build_engine_for),
# so his behavior is byte-identical and the walk-forward gate is intact.
#
# v1 was a hard switch at MIN_OWN_FIT: below it a tenant ran on 100% of someone
# else's calibration, at it they snapped to 100% of their own. v2 replaces that
# cliff with empirical-Bayes shrinkage, which is also what the engine already does
# internally (pe._shrink, genre trust n/(n+8)) — this just extends the same idea to
# the per-tenant model itself. NOTHING here reimplements prediction math: the
# read-only engine's fit functions are called unchanged and only their OUTPUTS are
# combined, exactly as the v1 borrow already did.
SEED_USER_ID = db_backend.DEFAULT_USER_ID
spend_cap.OWNER_ID = SEED_USER_ID      # the owner's own, higher AI allowance
# Retained as the CORRECTION-POOL threshold (_correction_pool) and as the figure
# reported on /api/engine-parameters — no longer a model on/off switch.
MIN_OWN_FIT = 15

# Below this many books no own fit is ATTEMPTED — not a taste judgement but a
# numerical floor: fit_regression solves 5 parameters and takes np.std(resid,
# ddof=5), so a smaller frame is underdetermined and its resid_sd degenerate.
OWN_FIT_FLOOR = 8
# Model-level shrinkage constant. Chosen so the own-fit weight is exactly ½ at the
# legacy MIN_OWN_FIT=15 threshold: the old switch point is now the MIDPOINT of the
# ramp rather than a cliff (15 - OWN_FIT_FLOOR = 7 = K_MODEL -> w = 7/14).
K_MODEL = 7.0
# Per-GENRE shrinkage constant for the genre bias/trust blend. Deliberately equal
# to the constant inside pe.genre_bias_and_trust (trust = n/(n+8)) so the blend and
# the engine's own genre weighting have the same shape.
K_GENRE = 8.0


def _own_fit_weight(n_books: int) -> float:
    """Weight on the tenant's OWN model-level fit; 1 - w rides the seed prior.

    Ramps from 0 at OWN_FIT_FLOOR (continuous — no jump at the floor, because the
    numerator starts at 0 there) toward 1 as the library grows. Governs only the
    near-deterministic pieces (the WA-from-categories regression, R^2 ~ 0.99, and
    the upstream component models); per-GENRE taste shrinks separately on its own
    count in _blend_ginfo, which is where a reader's actual preferences live."""
    m = max(0, int(n_books) - OWN_FIT_FLOOR)
    return m / (m + K_MODEL)


def _blend_ginfo(own: dict, seed: dict) -> dict:
    """Per-genre blend of pe.genre_bias_and_trust output.

    The denominator is each genre's OWN count, not the library-wide one: a tenant
    with 12 books may hold 9 in one genre and 0 in six others, and shrinking those
    identically would both hold back the genre they have real evidence for and
    over-trust the ones they have none for. A genre absent from `own` has n=0 and
    collapses exactly to the seed entry (v1's behaviour), and one absent from the
    seed passes through unshrunk."""
    out = {}
    for g in set(own) | set(seed):
        o, s = own.get(g), seed.get(g)
        if o is None or s is None:
            out[g] = o if s is None else s
            continue
        n = float(o.get("n", 0) or 0)
        wg = n / (n + K_GENRE)
        out[g] = {"bias": wg * float(o["bias"]) + (1.0 - wg) * float(s["bias"]),
                  "n": o["n"],   # the tenant's own count — a displayed fact, not a weight
                  "trust": wg * float(o["trust"]) + (1.0 - wg) * float(s["trust"])}
    return out


def _blend_upstream(own: dict, seed: dict, w: float) -> dict:
    """Blend pe.fit_upstream output (target -> {coef, drivers}) on the model-level
    weight. A target present in only one side, or fitted on a different driver set,
    is taken whole rather than mixing incomparable coefficient vectors."""
    out = dict(seed)
    for target, o in own.items():
        s = seed.get(target)
        if s is None or list(s.get("drivers", ())) != list(o.get("drivers", ())):
            out[target] = o
            continue
        out[target] = {
            "coef": w * np.asarray(o["coef"], dtype=float)
                    + (1.0 - w) * np.asarray(s["coef"], dtype=float),
            "drivers": o["drivers"],
        }
    return out


def _shape_empty_books(books, categories):
    """A brand-new tenant's scoped load is a 0-row frame with NO columns, so the
    read-only views (which index by name: WA, Series, Year, Words, …) KeyError.
    Reindex it to the columns the loader would have produced — zero rows, right
    shape — so those views return empty naturally. Loaders/views stay untouched;
    this is caller-layer shaping only. `categories` is the per-track category
    order (fiction vs nonfiction). Preserves the .attrs the engine reads."""
    cc = books.attrs.get("category_components", {})
    allc = list(books.attrs.get("all_components", []))
    cols = (["Book", "Genre", "Author", "Series", "Words", "Year", "Status"]
            + ["W" + cat for cat in categories]
            + allc + ["WA"])
    books = books.reindex(columns=cols)
    books.attrs["category_components"] = cc
    books.attrs["all_components"] = allc
    return books


def _build_engine_for(uid) -> tuple:
    """pe.build(source='db') for ONE tenant: a user-scoped load fed to the
    read-only engine fit functions. No prediction math is reimplemented here —
    predict_engine stays tenant-agnostic and simply receives scoped data. The
    tenant's own weight overrides (if any) are overlaid on the global weights
    before the load computes WA (see user_weights). A data-poor tenant shrinks
    toward the seed's fitted model (see SEED_USER_ID / _own_fit_weight)."""
    # Read-only scope: this whole build only SELECTs, so its connections run in
    # autocommit and each query costs one round trip instead of BEGIN + query. Same
    # SQL, same rows, same numbers — see db_backend.readonly(). Wrapping it HERE
    # rather than inside db_loader keeps the read-only engine file untouched.
    with db_backend.readonly():
        books, gw, gcw = db_loader.load_from_db(
            user_id=uid, weight_overrides=user_weights.load_overrides(uid))
    if len(books) == 0:
        books = _shape_empty_books(books, db_loader.CATEGORY_OF_INTEREST)

    if uid == SEED_USER_ID:
        # The seed never blends — it IS the prior. Byte-identical to pre-Phase-4.
        coeffs, r2, resid_sd = pe.fit_regression(books)
        ginfo = pe.genre_bias_and_trust(books, coeffs)
        upstream = pe.fit_upstream(books)
        return books, gw, gcw, coeffs, r2, resid_sd, ginfo, upstream

    w = _own_fit_weight(len(books))
    _, _, _, s_coeffs, s_r2, s_resid_sd, s_ginfo, s_upstream = _get_engine(SEED_USER_ID)
    if w <= 0.0:
        # Too few books to fit anything of their own: ride the prior whole.
        return books, gw, gcw, s_coeffs, s_r2, s_resid_sd, s_ginfo, s_upstream

    o_coeffs, o_r2, o_resid_sd = pe.fit_regression(books)
    coeffs = w * np.asarray(o_coeffs, dtype=float) + (1.0 - w) * np.asarray(s_coeffs, dtype=float)
    r2 = w * float(o_r2) + (1.0 - w) * float(s_r2)
    resid_sd = w * float(o_resid_sd) + (1.0 - w) * float(s_resid_sd)
    # Genre bias is recomputed against the BLENDED coeffs, not the tenant's own:
    # a bias term has to correct the regression that is actually going to be used.
    ginfo = _blend_ginfo(pe.genre_bias_and_trust(books, coeffs), s_ginfo)
    upstream = _blend_upstream(pe.fit_upstream(books), s_upstream, w)
    return books, gw, gcw, coeffs, r2, resid_sd, ginfo, upstream


@timing.timed
def _get_engine(user_id=None) -> tuple:
    """The tenant's warm engine tuple, keyed on BOTH its own epoch and the SEED's.

    A non-seed tenant's tuple embeds a shrunken share of the seed's fitted model,
    so a write by the seed makes every other tenant's cached engine stale — under
    the v1 hard switch that only affected sub-threshold tenants, but under smooth
    shrinkage it reaches every tenant below the asymptote. Mirrors the two-epoch
    key _corr_statics already uses for the same reason. Values stay pure functions
    of committed DB state, so a miss just rebuilds the identical object."""
    uid = _uid(user_id)
    key = (_engine_epoch.get(uid, 0), _engine_epoch.get(SEED_USER_ID, 0))
    hit = _engine_cache.get(uid)
    if hit is not None and hit[0] == key:
        return hit[1]
    # SINGLE-FLIGHT. Every page fans out into several endpoint calls at once (the
    # Stats page alone makes three), and a write invalidates the cache for all of
    # them — so without this, N concurrent requests each ran a FULL rebuild of the
    # identical object, and since the rebuild is CPU-bound Python they serialised
    # on the GIL and each request waited for all N. Measured on the Stats page
    # right after an inline rating edit: three requests, three rebuilds, every one
    # of them blocked ~1470ms. One builder, the rest wait for its result.
    #
    # The token MUST include the uid. _build_engine_for recurses into
    # _get_engine(SEED_USER_ID) to blend a data-poor tenant toward the seed's
    # fitted model, and a fresh tenant's epoch key is (0, 0) — identical to the
    # seed's. Keyed on the epoch pair alone, that recursive call finds its OWN
    # token already present and the thread waits for itself, forever.
    token = (uid, key)
    with _engine_build_cv:
        while token in _engine_building:
            _engine_build_cv.wait()
            hit = _engine_cache.get(uid)          # the builder finished — reuse it
            if hit is not None and hit[0] == key:
                return hit[1]
        _engine_building.add(token)
    try:
        built = _build_engine_for(uid)
        _engine_cache[uid] = (key, built)
        return built
    finally:
        with _engine_build_cv:
            _engine_building.discard(token)
            _engine_build_cv.notify_all()


def _invalidate_engine(user_id=None) -> None:
    # LAZY (P2): drop the tenant's cached engine + derived caches so the NEXT read
    # rebuilds from the just-committed DB — instead of rebuilding synchronously in
    # the write request path. A burst of writes then costs ONE rebuild (on the next
    # read), not one per write. The rebuild is deterministic, so read-after-write is
    # correct. Startup warms the seed explicitly via _get_engine() (see lifespan).
    _invalidate_engine_local(_uid(user_id))
    # Tell the OTHER worker processes (see cache_sync). Local first, published
    # second, so this worker is already correct before anyone else is told — and
    # so a publish failure degrades to single-worker behaviour rather than to a
    # worker serving a library it knows is stale.
    cache_sync.publish("fiction", _uid(user_id))


def _invalidate_engine_local(uid) -> None:
    """Drop one tenant's fiction caches in THIS process only.

    The local half of _invalidate_engine, split out because cache_sync calls it for
    an invalidation that originated on another worker — where re-publishing would
    make two workers notify each other in a loop."""
    _engine_cache.pop(uid, None)
    _engine_epoch[uid] = _engine_epoch.get(uid, 0) + 1   # stale-keys _corr_statics
    _corr_statics_cache.pop(uid, None)
    # The cold-start term is NOT evicted here. It costs ~2s to fit (a full LOO pass
    # over the library), and evicting it charged that to the next reader — on a
    # single-process, GIL-bound server that stalled EVERY concurrent request, not
    # just the one that needed the term. The epoch bump above already marks the
    # cached term stale; _get_cold_term serves the previous fit and refreshes it off
    # the request path. See _cold_term_cache.


# Nonfiction engine cache — the (books, gw, gcw) tuple from the SEPARATE
# nonfiction engine, per tenant. Built lazily; rebuilt after any nonfiction write.
def _load_nf(uid) -> tuple:
    with db_backend.readonly():             # SELECT-only, see _build_engine_for
        books, gw, gcw = nfe.load_nonfiction_from_db(
            user_id=uid, weight_overrides=user_weights.load_overrides_nf(uid))
    if len(books) == 0:  # brand-new tenant: shape the empty frame (see fiction)
        books = _shape_empty_books(books, nfe.NONFICTION_CATEGORY_ORDER)
    return books, gw, gcw


@timing.timed
def _get_nf_engine(user_id=None) -> tuple:
    uid = _uid(user_id)
    cached = _nf_engine_cache.get(uid)
    if cached is None:
        cached = _nf_engine_cache[uid] = _load_nf(uid)
    return cached


def _invalidate_nf_engine(user_id=None) -> None:
    # LAZY (P2), mirroring _invalidate_engine: drop → rebuild on next nonfiction read.
    _invalidate_nf_engine_local(_uid(user_id))
    cache_sync.publish("nf", _uid(user_id))


def _invalidate_nf_engine_local(uid) -> None:
    """The local half — see _invalidate_engine_local."""
    _nf_engine_cache.pop(uid, None)


# ─────────────────────────────────────────────────────────────────────────────
# WORD-COUNT COLD-START TERM  (per-tenant, cached)
# ─────────────────────────────────────────────────────────────────────────────
# The validated word-count cold-start adjustment (experiments/cold_start_wordcount_spec.md):
# on the cold slice (a book with no same-author analog) the correction is blind to book
# length, and this reader's residual correlates with word count. We fit the term per tenant
# on their OWN library and apply it in research_predict.correct_and_predict (n_author==0
# only). Data-rich tenants get a fitted term; cold-start tenants (too few books to fit) fall
# back to their onboarding word-count preference if set, else None (term off / unchanged).
# Kill switch: COLD_START_TERM=0.
# STALE-WHILE-REVALIDATE. The fit is a leave-one-out pass over the whole library
# (~140 correct_and_predict calls, ~2s), so it must never sit in a request path that
# a write has just invalidated. Each entry is (epoch, term): the _engine_epoch this
# term was fitted at, and the fitted coefs (or None — a legitimate "too few books to
# fit" result, which is why absence and None must stay distinguishable).
#
#   fresh (epoch matches)  -> serve it
#   stale (epoch moved on) -> serve it anyway, refit in the background
#   absent (never fitted)  -> fit synchronously; there is no previous value and one
#                             is never invented (same rule as the conformal interval)
#
# Consequence, accepted deliberately (owner decision, 2026-08-20): for the ~2s after
# a write, the served term is the one fitted on the library as it stood one write
# ago. It is an OLS slope over the whole library, so a single book moves it by a
# hair — and the alternative was a multi-second stall of the entire backend on the
# first read after every write.
_cold_term_cache: dict = {}
# One condition variable guards the cache, the in-flight set, and the wait/notify a
# first-ever fit uses to make concurrent callers share one fit instead of racing.
_cold_term_cv = threading.Condition()
_cold_term_refitting: set = set()          # uids with a refit in flight
# Single worker: the refit is CPU-bound Python, so widening this would only add GIL
# contention. Serializing refits across tenants is fine — each is best-effort and the
# stale value keeps serving until its own refit lands.
_cold_term_executor = _ThreadPoolExecutor(max_workers=1,
                                          thread_name_prefix="coldterm")
COLD_START_TERM_ENABLED = os.environ.get("COLD_START_TERM", "1") != "0"
# New-user favorite-author prior (Part B): a positive WA bump on the cold slice
# (n_author==0) when the unread book's author is a stated favorite (weight 1.0) or an
# LLM-found analog of one (discounted). Sanity-calibrated on the seed (favorite-author
# lift +0.5..+1.4; first-books-by-favorites under-predicted −0.66) → a conservative base.
# Capped, not a plain dict: the KEY is the reader's own favorites tuple, so every
# time anyone edits their favorites this gains a permanent entry that nothing ever
# evicts. Brief 3 bounded the per-tenant caches for exactly this reason; these two
# were keyed on user input and missed. _TENANT_CACHE_MAX is the same ceiling.
_author_prior_cache = _LRUCache(_TENANT_CACHE_MAX)   # normalized-favorites tuple → {base, map}
_AUTHOR_OFFSET_BASE = 0.5               # WA bump for a direct favorite
_ANALOG_WEIGHT = 0.5                    # analogs get this fraction of the favorite bump
# New-user favorite-GENRE prior: the genre analog of the author prior — a positive WA bump
# on the GENRE cold slice (n_genre==0) when the unread book's genre is a stated favorite.
# Same magnitude as the author favorite bump ("nudge like fav_authors"); genre is a broader
# bucket, so dial this down here if it reads as too strong. Direct favorites only — no LLM
# "analog genre" expansion (genre is already coarse; keeps this deterministic + API-free).
_genre_prior_cache = _LRUCache(_TENANT_CACHE_MAX)     # normalized-fav-genres tuple → {base, map}
_GENRE_OFFSET_BASE = 0.5                # WA bump for a book in a favorite genre

# Star-derived genre prior (Workstream B, genre-only). When a reader has imported a
# Goodreads export we can do better than their five self-reported favorites: shrunken
# per-genre offsets computed from their own star ratings (star_priors.py), filling the
# SAME genre_prior slot. Graded instead of binary, covers every genre they've read
# instead of five, and — the substantive difference — SIGNED, so a genre they rate below
# their own average pushes a cold-slice prediction DOWN.
#
# The per-AUTHOR equivalent was measured and REJECTED (2026-08-08): ~9% to-read coverage
# vs genre's ~91%. Don't reintroduce it without new coverage evidence.
#
# Kill switch: STAR_GENRE_PRIOR=0 falls straight back to the favorites prior. With no
# stored offsets this path is inert, so every existing tenant is byte-identical.
STAR_GENRE_PRIOR_ENABLED = os.environ.get("STAR_GENRE_PRIOR", "1") != "0"
# Metadata key written at import-commit; read on every predict via user_metadata.
STAR_GENRE_OFFSETS_KEY = "genre_offsets"


# Center for a preference-only term: log10 of a typical novel (~160k words), so a
# stated slope pivots around a mid-length book (matches the seed's fitted mu ≈ 5.2).
_PREF_LOG_MU = 5.2


def _fit_cold_term_for(uid):
    """Fit the word-count term on a tenant's OWN library. Returns coefs, or None when
    the tenant has too few books to fit (a cold-start tenant → preference fallback)."""
    try:
        books, gw, gcw = _get_engine(uid)[:3]
        cache = _rp.load_cache()
        return _rp.fit_cold_start_term(
            books, cache, gw, gcw, corr_models=_rp.build_corr_models(books, cache))
    except Exception:
        return None


def _preference_cold_term(word_count_pref):
    """A cold-start term from a NEW user's stated word-count preference (welcome page):
    a pure slope on centered log10(words), sign+magnitude from the preference in [-1, 1]
    (long-preferring → positive). None when unset/zero. Applies only to tenants too new
    to fit their own term, and only on the cold slice (n_author==0)."""
    try:
        slope = float(word_count_pref)
    except (TypeError, ValueError):
        return None
    if not slope:
        return None
    slope = max(-2.0, min(2.0, slope))              # guard absurd values
    return {"intercept": 0.0, "slopes": [slope], "mu": [_PREF_LOG_MU],
            "use_series": 0, "n": 0}


def _expand_author_prior(favs, widen=True):
    """Build {base, map} from favorite author names, widened to LLM analogs (discounted).
    Favorites weight 1.0; analogs _ANALOG_WEIGHT (never downgrading a direct favorite).
    Best-effort — an LLM failure just yields favorites alone; empty input → None.

    `widen=False` skips the paid analog call and returns the direct favorites alone —
    the same shape a failed call already produces. The caller decides, because it is
    the caller that holds the rate-limit principal."""
    m = {}
    for a in favs:
        na = _rp.normalize_author(a)
        if na:
            m[na] = 1.0
    if not m:
        return None
    if not widen:
        return {"base": _AUTHOR_OFFSET_BASE, "map": m}
    try:
        analogs = _rp.find_author_analogs(list(favs), _rp.get_client())
        for sims in analogs.values():
            for s in sims:
                ns = _rp.normalize_author(s)
                if ns and ns not in m:
                    m[ns] = _ANALOG_WEIGHT
    except Exception:
        pass
    return {"base": _AUTHOR_OFFSET_BASE, "map": m}


def _build_author_prior(fav_authors, user_id=None):
    """Cached author prior for a favorites list, keyed by the normalized-favorites tuple
    so it rebuilds when the reader changes them. None when there are no usable favorites.

    THE ANALOG WIDENING IS A PAID ANTHROPIC CALL, and this runs from three endpoints
    that carry no rate limit of their own (/api/read-queue, /api/reading/status,
    /api/engine-parameters — none of them look like a spend path). The cache key is
    the reader's own favorites list, so a reader who edits their favorites and
    reloads gets a fresh call every time, unmetered. It is now behind the shared
    `llm` bucket like every other paid call — the "does exceeding it cost money"
    rule in _SHARED_BUCKETS.

    Throttling FAILS CLOSED to the direct-favorites prior, which is exactly what a
    failed analog call already produces, so a throttled reader gets a slightly
    weaker cold-start nudge and never an error. That un-widened prior is
    deliberately NOT cached: caching it would freeze the weaker version in place
    long after the window reopened. A reader over their daily or monthly AI
    allowance (spend_cap) is treated the same way."""
    favs = tuple(str(a).strip() for a in (fav_authors or []) if str(a).strip())[:5]
    if not favs:
        return None
    hit = _author_prior_cache.get(favs)
    if hit is not None:
        return hit
    # `request` is unused when a principal is supplied, and one always is here.
    uid = _uid(user_id)
    widen = (_rate_limit(None, "llm", **_RL_LLM, user_id=uid, raise_on_limit=False)
             and spend_cap.allowed(uid))
    # Named here because a cold-term refit runs off the request.
    with spend_cap.paid_by(uid):
        built = _expand_author_prior(favs, widen=widen)
    if widen:
        _author_prior_cache[favs] = built
    return built


def _expand_genre_prior(favs):
    """Build {base, map} from favorite genre names (each weight 1.0). The genre analog of
    _expand_author_prior, minus the LLM analog widening — genre is already a coarse bucket,
    so favorites alone keep the nudge deterministic and API-free. Empty input → None."""
    m = {}
    for g in favs:
        ng = _rp.normalize_genre(g)
        if ng:
            m[ng] = 1.0
    if not m:
        return None
    return {"base": _GENRE_OFFSET_BASE, "map": m}


def _build_genre_prior(fav_genres, genre_offsets=None):
    """The genre_prior slot: star-derived offsets when the reader has imported, else their
    self-reported favorites.

    REPLACE, never stack. Both fill the same slot, so adding them would double-count a genre
    that is both a stated favorite AND highly rated — and the star offsets are strictly better
    evidence for exactly the thing the favorites list was a proxy for. Favorites remain the
    fallback for readers who never import.

    Star offsets are NOT cached in _genre_prior_cache: that cache is keyed by the favorites
    tuple, which says nothing about a tenant's offsets. The star path is a cheap dict
    comprehension over ~10 genres, so it just rebuilds per call."""
    if STAR_GENRE_PRIOR_ENABLED and genre_offsets and _rp is not None:
        gp = star_priors.to_genre_prior(genre_offsets, _rp.normalize_genre)
        if gp:
            return gp
    favs = tuple(str(g).strip() for g in (fav_genres or []) if str(g).strip())[:5]
    if not favs:
        return None
    if favs not in _genre_prior_cache:
        _genre_prior_cache[favs] = _expand_genre_prior(favs)
    return _genre_prior_cache[favs]


def _fitted_cold_term(uid):
    """The tenant's fitted word-count term, stale-while-revalidate (see _cold_term_cache).

    Fits synchronously ONLY when the tenant has no previously fitted term at all;
    otherwise the stored value is served immediately and a refit is scheduled off the
    request path. Refits are single-flighted per tenant, so a page that fans out to
    several cold-term endpoints at once triggers one fit, not one per request."""
    want = _engine_epoch.get(uid, 0)
    with _cold_term_cv:
        entry = _cold_term_cache.get(uid)
        if entry is not None and entry[0] == want:
            return entry[1]                          # fresh
        if entry is not None:                        # stale: serve it, refresh behind
            schedule = uid not in _cold_term_refitting
            if schedule:
                _cold_term_refitting.add(uid)
            if schedule:
                try:
                    _cold_term_executor.submit(_refit_cold_term, uid)
                except Exception:                    # executor shut down / rejected
                    _cold_term_refitting.discard(uid)
            return entry[1]
        # Never fitted for this tenant. There is nothing honest to serve but the real
        # thing, so fit it here — but only once: a concurrent first-request waits for
        # the in-flight fit rather than starting a second one.
        while uid in _cold_term_refitting:
            _cold_term_cv.wait()
            entry = _cold_term_cache.get(uid)
            if entry is not None:
                return entry[1]
        _cold_term_refitting.add(uid)
    return _refit_cold_term(uid)


def _refit_cold_term(uid):
    """Fit the term for `uid`, store it against the epoch it was fitted at, and return it.

    Reads the epoch BEFORE fitting: if a write lands mid-fit, the result is stored as
    belonging to the older epoch, so the next read sees it as stale and schedules another
    refit rather than pinning a value that never saw the newer data. A failed fit never
    clobbers a good previous value — the tenant keeps serving the older term."""
    at = _engine_epoch.get(uid, 0)
    failed = False
    try:
        term = _fit_cold_term_for(uid)               # fitted coefs, or None (too few books)
    except Exception:
        logging.getLogger(__name__).warning(
            "cold-start term refit failed for a tenant", exc_info=True)
        term, failed = None, True
    with _cold_term_cv:
        prev = _cold_term_cache.get(uid)
        if not (failed and prev is not None):
            _cold_term_cache[uid] = (at, term)
        _cold_term_refitting.discard(uid)
        _cold_term_cv.notify_all()
        return _cold_term_cache.get(uid, (at, term))[1]


def _get_cold_term(user_id=None, word_count_pref=None, fav_authors=None, fav_genres=None,
                   genre_offsets=None):
    """Per-tenant cold-start term — INDEPENDENT components, each applied only on its own
    cold slice by correct_and_predict:
      * word count (AUTHOR slice, n_author==0): the tenant's FITTED slope once they have
        enough books, else their onboarding word-count preference (new users);
      * author prior (AUTHOR slice, n_author==0): favorite authors + analogs, attached
        whenever set. It fades PER AUTHOR (the moment you rate that author), NOT with library
        size — so a favorite you still haven't read keeps its nudge even once you're data-rich;
      * genre prior (GENRE slice, n_genre==0): the reader's STAR-DERIVED per-genre offsets
        when they've imported a Goodreads export, else their stated favorite genres — see
        _build_genre_prior. Attached whenever set; fades PER GENRE (the moment you rate a
        book in that genre), independent of the author gate.
    None when no component applies."""
    if not COLD_START_TERM_ENABLED or _rp is None:
        return None
    uid = _uid(user_id)
    fitted = _fitted_cold_term(uid)
    # Word-count component: fitted (data-rich) else the stated preference (new user).
    # dict(...) copies so attaching a prior never mutates the cached fitted term.
    term = dict(fitted if fitted is not None
                else (_preference_cold_term(word_count_pref) or {}))
    ap = _build_author_prior(fav_authors, uid)              # independent of library size
    if ap:
        term["author_prior"] = ap
    gp = _build_genre_prior(fav_genres, genre_offsets)      # independent of library size
    if gp:
        term["genre_prior"] = gp
    lv = _own_level(uid)                                    # small libraries only
    if lv:
        term["own_level"] = lv
    return term or None                                     # {} → nothing to apply


def _refresh_genre_offsets(user_id, user_md):
    """Recompute the reader's star-derived per-genre offsets from their staged `read`
    rows and persist them to Supabase user_metadata. Returns the count stored (0 when
    nothing qualified or the write didn't stick).

    Best-effort on purpose: this is an enrichment on top of a commit that has ALREADY
    succeeded, so any failure here is swallowed rather than surfaced — a reader must
    never see their import fail because a prior couldn't be saved. They simply keep the
    favorites-based prior.

    Recomputes from scratch rather than merging, so re-importing or fixing genres in
    review converges instead of compounding. A later commit sees fewer `read` rows (each
    one is deleted as its book gets ranked), which is fine and self-correcting: a genre
    the reader has actually rated has n_genre > 0, so the star prior is already gated off
    for it.

    TIMING: auth.get_current_user_metadata reads the JWT CLAIMS, not the database — so a
    freshly-written offset takes effect on the reader's next token refresh, not on their
    next request. That suits this feature (importing then ranking a backlog spans far
    longer than a token lifetime) but it does mean the prior is not instantaneous. Nothing
    to invalidate locally: _cold_term_cache holds only the fitted word-count term, while
    the priors are rebuilt per call from whatever metadata the request carries."""
    if not STAR_GENRE_PRIOR_ENABLED:
        return 0
    try:
        rows = db_write.get_staging_rows(user_id, shelf="read", limit=10 ** 9)
        offsets = star_priors.genre_offsets(rows)
        if not offsets:
            return 0
        ok = signup_mod.set_user_metadata(
            user_id, {STAR_GENRE_OFFSETS_KEY: offsets}, existing=user_md)
        return len(offsets) if ok else 0
    except Exception:
        logging.getLogger(__name__).warning(
            "genre-offset refresh failed for a tenant", exc_info=True)
        return 0


def _user_cold_term(user_id, user_md):
    """The reader's cold-start term from their metadata (None when nothing applies)."""
    md = user_md or {}
    return _get_cold_term(user_id, md.get("word_count_pref"), md.get("fav_authors"),
                          md.get("fav_genres"), md.get(STAR_GENRE_OFFSETS_KEY))


# ── Cold-start term folded into stored components (2026-11-29) ────────────────
# A predicted WA must be the roll-up of the predicted components. The cold-start
# term used to be ADDED to a saved rec's WA at display time, on top of stored
# components that never carried it; correct_and_predict now folds it into the
# components it returns (research_predict.fold_into_components), so new and
# re-predicted rows already carry it. Rows saved before that are converted ONCE
# per reader: _fold_saved_recs rewrites each cold rec's components to carry the
# adjustment it was being shown with, then sets a per-reader done flag. Until the
# flag is set, display keeps adding the term (so nothing jumps); after, it never
# does. The flag lives in app_state on shared (Postgres) deployments and in a
# gitignored sidecar file on local SQLite, which never writes app_state.
_COLD_FOLD_FLAG = "coldfold:v1:{}"
_COLD_FOLD_SIDECAR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                                  ".cold_fold_state.json")
_cold_folded: set = set()            # uids known converted (positive cache only)
_cold_fold_started: set = set()      # uids with a conversion submitted in this process
_cold_fold_mu = threading.Lock()


def _cold_fold_flag_get(uid) -> bool:
    if _shared_state():
        return db_write.app_state_get(_COLD_FOLD_FLAG.format(uid)) is not None
    try:
        with open(_COLD_FOLD_SIDECAR) as f:
            return uid in set(json.load(f).get("folded", []))
    except (OSError, ValueError):
        return False


def _cold_fold_flag_set(uid) -> None:
    if _shared_state():
        db_write.app_state_put(_COLD_FOLD_FLAG.format(uid), "1")
        return
    try:
        with open(_COLD_FOLD_SIDECAR) as f:
            state = json.load(f)
    except (OSError, ValueError):
        state = {}
    state["folded"] = sorted(set(state.get("folded", [])) | {uid})
    with open(_COLD_FOLD_SIDECAR, "w") as f:
        json.dump(state, f)


def _cold_fold_done(uid) -> bool:
    if uid in _cold_folded:
        return True
    try:
        done = _cold_fold_flag_get(uid)
    except Exception:
        return False
    if done:
        _cold_folded.add(uid)
    return done


def _without_own_level(cold_term):
    """The term as it was when WAs were adjusted beside their components."""
    return {k: v for k, v in (cold_term or {}).items() if k != "own_level"} or None


def _fold_saved_recs(uid, cold_term) -> None:
    """Convert one reader's saved recs (see the block comment above). Holds the
    re-predict write lock for the whole pass so no background re-predict or grounding
    can interleave a write, re-checks the flag inside it (another worker may have just
    finished), and sets the flag BEFORE writing so display never adds the term on top
    of a row this has already converted. Best-effort per row."""
    if _rp is None:
        return
    with _repred_lock:
        if _cold_fold_flag_get(uid):
            _cold_folded.add(uid)
            return
        if cold_term is None:
            _cold_fold_flag_set(uid)
            _cold_folded.add(uid)
            return
        books, gw, gcw = _get_engine(uid)[:3]
        author_counts = books["Author"].value_counts()
        genre_counts = books["Genre"].value_counts()
        COMPONENTS = db_write.FICTION_COMPONENTS
        comp_cols = ", ".join(f'"{c}"' for c in COMPONENTS)
        con = db_backend.connect(db_write.DB, readonly=True)
        rows = con.execute(
            f'SELECT title, author, genre, series_number, words, {comp_cols} '
            f'FROM recommendations WHERE done=0 AND user_id=?', (uid,)).fetchall()
        con.close()
        # Freeze the legacy rows before allowing new, already-adjusted saves.
        if _cold_fold_flag_get(uid):
            _cold_folded.add(uid)
            return
        _cold_fold_flag_set(uid)
        _cold_folded.add(uid)
        moved = failed = 0
        for r in rows:
            title, author, genre, series_number, words = r[:5]
            comps = dict(zip(COMPONENTS, r[5:]))
            if any(v is None for v in comps.values()):
                continue
            genre_str = (genre or "Unknown").strip()
            n_author = int(author_counts.get((author or "").strip(), 0))
            n_genre = int(genre_counts.get(genre_str, 0))
            if n_author != 0 and n_genre != 0:
                continue
            try:
                base = _rp._wa_from_components(comps, genre_str, gw, gcw)
                target = _rp.apply_cold_start_term(base, words, series_number, author,
                                                   genre_str, n_author, n_genre, cold_term)
                if abs(target - base) < 1e-9:
                    continue
                folded = _rp.fold_into_components(comps, genre_str, gw, gcw, target)
                db_write.update_recommendation_scores(title, folded, user_id=uid)
                moved += 1
            except Exception:
                failed += 1
        print(f"  (cold-fold: {moved} saved recs converted, {failed} failed)")


def _ensure_cold_folded(user_id, user_md) -> None:
    """Start the one-time conversion for this reader in the background (non-blocking).
    Only from the reader's own requests: a public-profile view carries no metadata."""
    if (user_md or {}).get("_public"):
        return
    # The static-snapshot export reads through these endpoints; a snapshot must never
    # rewrite the data it is exporting (scripts/export_static_data.py sets this).
    if os.environ.get("LEDGER_STATIC_EXPORT") == "1":
        return
    uid = _uid(user_id)
    if _cold_fold_done(uid):
        return
    with _cold_fold_mu:
        if uid in _cold_fold_started:
            return
        _cold_fold_started.add(uid)
    # Rows from before the fold predate own_level, and later ones already carry it.
    cold_term = _without_own_level(_user_cold_term(uid, user_md))
    # Local SQLite: convert in-line (fast, one process), so no request ever sees a
    # half-converted library. Shared deployments convert in the background.
    if not _shared_state():
        try:
            _fold_saved_recs(uid, cold_term)
        except Exception as exc:
            print(f"  (cold-fold failed: {exc})")
            with _cold_fold_mu:
                _cold_fold_started.discard(uid)
        return

    def run():
        try:
            _fold_saved_recs(uid, cold_term)
        except Exception as exc:
            print(f"  (cold-fold failed: {exc})")
            with _cold_fold_mu:
                _cold_fold_started.discard(uid)
    threading.Thread(target=run, daemon=True, name="cold-fold").start()


def _cold_adjust_rec_wa(wa, words, series_number, author, genre, n_author, n_genre, cold_term,
                        user_id=None):
    """A SAVED recommendation's displayed WA. Once the reader's saved recs carry the
    cold-start term in their components (see _fold_saved_recs) this is the plain
    roll-up it was given. Before that one-time conversion it still adds the term, the
    old way, so nothing jumps while the conversion is pending."""
    if _cold_fold_done(_uid(user_id)):
        return wa
    cold_term = _without_own_level(cold_term)
    if cold_term is None or _rp is None or (n_author != 0 and n_genre != 0):
        return wa
    return _rp.apply_cold_start_term(wa, words, series_number, author, genre,
                                     n_author, n_genre, cold_term)


_own_level_cache = _LRUCache(_TENANT_CACHE_MAX)      # uid -> (key, level or None)


def _small_library(user_id, n_books) -> bool:
    """Still predicted from the borrowed library (see _correction_pool)?"""
    return _uid(user_id) != SEED_USER_ID and n_books < MIN_OWN_FIT


def _warm_research(works) -> None:
    """Put durable research for these (title, author) pairs back into the file cache.
    A deploy resets that file, and the corrections only see books that are in it. One
    query, no API call; best-effort."""
    try:
        cache = _rp.load_cache()
        missing = {_rp.rl.normalize_title(t): (t, a) for t, a in works
                   if t and _rp.rl.cache_lookup(cache, t) is None}
        if not missing:
            return
        for key, entry in db_write.get_research_cache_many(_rp.CACHE, list(missing)).items():
            title, author = missing.get(key, (None, None))
            if title and isinstance(entry, dict) and not _rp.author_mismatch(entry, author):
                cache[title] = entry
        _rp.save_cache(cache)
    except Exception:
        log.exception("durable research not restored to the file cache")


def _warm_reviews(works) -> None:
    """The same for the review-based scores, which the shared web researcher holds in
    memory. A background re-prediction only uses the ones already there; without this, a
    book reviewed since the last deploy would be re-scored from memory alone."""
    try:
        import hybrid_researcher
        web = hybrid_researcher._shared_web()
        missing = {_rp.rl.normalize_title(t): (t, a) for t, a in works
                   if t and _rp.rl.cache_lookup(web.cache, t) is None}
        for key, entry in db_write.get_research_cache_many(web.cache_path, list(missing)).items():
            title, author = missing.get(key, (None, None))
            if title and isinstance(entry, dict) and not _rp.author_mismatch(entry, author):
                web.cache[title] = entry
    except Exception:
        log.exception("durable reviews not restored to memory")


def _own_level(user_id):
    """How far a small-library reader scores above or below the borrowed calibration
    (research_predict.own_level), or None: no rated book with research yet, or a library
    big enough to calibrate itself. Cached like _corr_statics; never an API call."""
    uid = _uid(user_id)
    if uid == SEED_USER_ID or _rp is None:
        return None
    books, gw, gcw = _get_engine(uid)[:3]
    if not len(books) or not _small_library(uid, len(books)):
        return None
    anchors = sa.load_anchors(uid)

    def key():
        return (_engine_epoch.get(uid, 0), _engine_epoch.get(SEED_USER_ID, 0),
                _research_cache_mtime(), tuple(sorted(anchors.items())))
    hit = _own_level_cache.get(uid)
    if hit is not None and hit[0] == key():
        return hit[1]
    try:
        _warm_research(zip(books["Book"], books["Author"]))
        at = key()
        seed_books = _get_engine(SEED_USER_ID)[0]
        pairs, corr_models = _corr_statics(SEED_USER_ID, seed_books)
        level = _rp.own_level(books, seed_books, gw, gcw, _rp.load_cache(),
                              corr_models=corr_models, pairs=pairs,
                              remap=lambda s: sa.remap_scores(s, anchors))
    except Exception:
        log.exception("own level not computed; predicting without it")
        return None
    _own_level_cache[uid] = (at, level)
    return level


def _correction_pool(user_id, books_e):
    """Training pool for the research-path author+genre correction. A tenant with too few
    books to fit their own model would otherwise correct against a tiny/empty library —
    which is degenerate (near-raw), noisy (a handful of idiosyncratic ratings swing the
    prediction wildly), or an outright crash on an empty pool. So a below-threshold tenant
    borrows the SEED's calibrated books UNIONed with their own (their reads still add
    analogs; the seed's 129 dominate the calibration). This completes the model-level
    cold-start prior in _build_engine_for for the research path. The seed and any
    data-rich tenant use their own books unchanged, byte-identical predictions.

    NOTE: this is still a HARD switch at MIN_OWN_FIT, deliberately — _build_engine_for
    blends fitted PARAMETERS, which mix linearly; a training POOL does not, so the same
    smooth ramp does not transfer here. Softening it (e.g. sample-weighting the seed rows
    by 1 - _own_fit_weight) is a separate piece of work with its own accuracy gate."""
    if user_id == SEED_USER_ID or len(books_e) >= MIN_OWN_FIT:
        return books_e
    seed_books = _get_engine(SEED_USER_ID)[0]
    # Their overall level is added at the end (the cold-start term's own_level), so it
    # comes OUT of the ratings that train here, or it would be counted twice.
    level = _own_level(user_id)
    own = _rp.remove_own_level(books_e, level["offset"]) if level else books_e
    pool = pd.concat([seed_books, own]).drop_duplicates(
        subset=["Book"], keep="last").reset_index(drop=True)
    pool.attrs["own_level"] = level["offset"] if level else None     # part of _corr_statics' key
    return pool


# ─────────────────────────────────────────────────────────────────────────────
# Per-run correction statics (latency only — no math change)
# ─────────────────────────────────────────────────────────────────────────────
# The research-predict path used to rebuild the correction-training pairs table
# and the 14 correlation-smoothing models on EVERY request (and once per book in
# bulk passes) even though their inputs only change when the tenant's library
# changes (engine invalidation) or the research cache file gains entries. Both
# are now computed once and cached per tenant, keyed by (own engine epoch, seed
# engine epoch, research-cache mtime) — the seed epoch matters because a
# cold-start tenant's correction pool borrows the seed's books. Same inputs →
# same pairs/models; a stale key just recomputes. Latency only.
_corr_statics_cache = _LRUCache(_TENANT_CACHE_MAX)   # uid -> (key, pairs, corr_models)
_engine_epoch: dict = {}         # uid -> int, bumped by _invalidate_engine (NOT capped)


def _research_cache_mtime() -> float:
    try:
        return os.path.getmtime(_rp.CACHE)
    except (OSError, AttributeError):    # missing file / _rp unavailable
        return 0.0


@timing.timed
def _corr_statics(user_id, corr_pool):
    """(pairs, corr_models) for this tenant's correction pool, cached per engine
    epoch + research-cache mtime. `corr_pool` must be _correction_pool(...)'s
    result for this tenant — the key tracks exactly the inputs that frame is
    built from. Returns (None, None) if the build fails (callers fall back to
    per-call behavior)."""
    uid = _uid(user_id)
    key = (_engine_epoch.get(uid, 0), _engine_epoch.get(SEED_USER_ID, 0),
           _research_cache_mtime(), corr_pool.attrs.get("own_level"))
    hit = _corr_statics_cache.get(uid)
    if hit is not None and hit[0] == key:
        return hit[1], hit[2]
    try:
        cache = _rp.load_cache()
        pairs = _rp.rm.build_pairs(corr_pool, cache)
        corr_models = _rp.build_corr_models(corr_pool, cache, pairs=pairs)
    except Exception:
        return None, None
    _corr_statics_cache[uid] = (key, pairs, corr_models)
    return pairs, corr_models


def _apply_remote_invalidation(scope, user_id) -> None:
    """cache_sync callback: another worker wrote, so drop this process's caches for
    that tenant. LOCAL ONLY — it must never publish, or workers would ping-pong."""
    if scope == account_deletion.SCOPE:
        account_deletion.reload()
    elif scope == "nf":
        _invalidate_nf_engine_local(user_id)
    else:
        _invalidate_engine_local(user_id)

log = logging.getLogger("reading_ledger")


# Predict turns this exact answer into a link to the book (lib/to-read-link.ts).
ALREADY_LISTED = "Already in To-Read."


def save_refusal(kind: str, title: str, message: str, user_id) -> HTTPException:
    """The 422 for a prediction that wasn't saved. A duplicate that is on To-Read right
    now says so; one that was finished or given up on keeps the plain message."""
    if "already exists" in message:
        table = "recommendations" if kind == "fiction" else "nonfiction_recommendations"
        uid = user_id or db_backend.DEFAULT_USER_ID
        con = db_backend.connect(db_write.DB, readonly=True)
        try:
            live = con.execute(f"SELECT 1 FROM {table} WHERE user_id=? AND title=? AND COALESCE(done,0)=0",
                               (uid, title.strip())).fetchone()
        finally:
            con.close()
        if live and title.strip() not in db_write.dnf_titles(kind, uid):
            message = ALREADY_LISTED
    return HTTPException(status_code=422, detail=message)


def _server_error(exc: Exception, context: str = "") -> HTTPException:
    """Map an unexpected exception to a safe HTTPException — raw exception text and
    stack traces never reach the client. Use for the `except Exception` fallbacks;
    keep raising `ValidationError` as a 422 with its own (safe, user-facing) message.

    One condition is surfaced honestly rather than as a generic 500: an Anthropic
    credit-balance 400 is a known, non-secret billing state (not a bug), so it
    becomes a clear 503 — like the missing-key 503 — telling the operator to top
    up, and is logged as a concise warning instead of a full-traceback error.

    A reader who has used their AI allowance (spend_cap) gets a 429 saying so."""
    if isinstance(exc, spend_cap.SpendCapReached):
        return HTTPException(status_code=429, detail=str(exc),
                             headers={"Retry-After": str(exc.retry_after)})
    if _rl is not None and _rl.is_out_of_credits(exc):
        log.warning("Anthropic credit balance exhausted%s",
                    f" in {context}" if context else "")
        return HTTPException(
            status_code=503,
            detail="The prediction service is temporarily out of Anthropic API "
                   "credits. Top up in the Anthropic Console (Plans & Billing), "
                   "then try again.")
    log.exception("Unhandled error%s", f" in {context}" if context else "")
    return HTTPException(status_code=500, detail="Internal server error.")


# ── Rate limiting ────────────────────────────────────────────────────────────
# A minimal in-memory sliding-window limiter (no new dependency; matches the
# stdlib-only ethos of signup.py). It protects the money/abuse-sensitive routes:
# unauthenticated sign-up (invite-code brute force) and the LLM-backed endpoints
# (each grounded call spends Anthropic credits). State is per-process, so it fits
# the single-worker Railway deploy and resets on restart — good enough as an abuse
# brake, not a distributed quota.
#
# KEYING (the load-bearing security detail):
#   * LLM routes are auth-gated, so every caller is a known tenant — we key by the
#     verified user_id (token `sub`). A per-tenant budget cannot be evaded by
#     rotating source IPs and isolates one heavy user from everyone else.
#   * Sign-up is pre-auth (no user_id yet) — we key by the real client IP.
#   * The real client IP behind Railway's Envoy edge is X-Envoy-External-Address (a
#     single value the edge controls), NOT the left-most X-Forwarded-For hop: the
#     edge APPENDS the true IP to the RIGHT of any client-supplied XFF, so the
#     left-most hop is attacker-controlled. Keying on it would let a spoofed,
#     rotating XFF bypass the limit entirely (see _client_ip).
_RATE_LIMIT_ENABLED = os.environ.get("RATE_LIMIT_ENABLED", "1").strip() != "0"
_rl_lock = threading.Lock()
_rl_hits: dict = defaultdict(deque)
_rl_calls = 0  # opportunistic-GC tick counter (see _rate_limit)


def _client_ip(request: Request) -> str:
    """Best-effort real client IP behind Railway's Envoy edge proxy.

    Trust order: X-Envoy-External-Address (edge-set, single trusted value) →
    the RIGHT-most X-Forwarded-For hop (the one the edge appended; left-most hops
    are client-supplied and spoofable) → the socket peer (local dev, no proxy)."""
    envoy = request.headers.get("x-envoy-external-address", "").strip()
    if envoy:
        return envoy
    xff = request.headers.get("x-forwarded-for", "")
    if xff:
        return xff.split(",")[-1].strip()
    return request.client.host if request.client else "?"


def _rate_limit(request: Optional[Request], bucket: str, max_calls: int, window_s: float,
                user_id: Optional[str] = None, raise_on_limit: bool = True) -> bool:
    """Allow at most `max_calls` in the last `window_s` seconds per (bucket,
    principal); raise 429 with Retry-After otherwise. No-op when
    RATE_LIMIT_ENABLED=0. The principal is the verified `user_id` when supplied
    (auth-gated routes) else the real client IP (pre-auth routes like sign-up).

    Returns True when the call is within budget (and records it), False when it is
    over budget. `raise_on_limit` (the default) turns an over-budget call into an
    HTTP 429 — so every existing caller, which ignores the return value, is
    unchanged. Pass raise_on_limit=False to gate a request GRACEFULLY (e.g. the
    public demo falling back to a cached-only response instead of erroring)."""
    if not _RATE_LIMIT_ENABLED:
        return True
    # `request` is only needed for the IP fallback, so a caller with no Request (an
    # internal paid call being metered — see _build_author_prior) must supply a
    # user_id. Fail CLOSED rather than crash if neither is available.
    if user_id:
        principal = f"user:{user_id}"
    elif request is not None:
        principal = f"ip:{_client_ip(request)}"
    else:
        # No principal at all: deny rather than silently allow. Unreachable today
        # (every endpoint has a Request, every internal caller passes a user_id),
        # but the failure it would otherwise hide is an unmetered paid call.
        if raise_on_limit:
            raise HTTPException(status_code=429, detail="Rate limit principal unavailable.")
        return False

    # SHARED buckets go to the database so the budget is the deployment's, not each
    # worker's. Only the money gates qualify (see _SHARED_BUCKETS): they are
    # low-volume and each guards a multi-second paid API call, so a round trip is
    # free next to what it protects. Everything else stays in memory below with its
    # budget divided by the worker count.
    if bucket in _SHARED_BUCKETS and _shared_state():
        try:
            if db_write.rate_limit_try(bucket, principal, max_calls, window_s):
                return True
        except Exception:
            # The limiter must never take the endpoint down with it. Fall through to
            # the in-process bucket, which still caps this worker.
            logging.getLogger(__name__).warning(
                "shared rate-limit check failed for %s; using the local bucket",
                bucket, exc_info=True)
        else:
            if not raise_on_limit:
                return False
            try:
                retry = db_write.rate_limit_retry_after(bucket, principal, window_s)
            except Exception:
                retry = int(window_s) + 1
            raise HTTPException(
                status_code=429,
                detail="Too many requests — please slow down and try again shortly.",
                headers={"Retry-After": str(retry)},
            )

    key = f"{bucket}:{principal}"
    now = time.monotonic()
    max_calls = _local_budget(bucket, max_calls)
    with _rl_lock:
        dq = _rl_hits[key]
        cutoff = now - window_s
        while dq and dq[0] <= cutoff:
            dq.popleft()
        if len(dq) >= max_calls:
            if not raise_on_limit:
                return False
            retry = int(window_s - (now - dq[0])) + 1
            raise HTTPException(
                status_code=429,
                detail="Too many requests — please slow down and try again shortly.",
                headers={"Retry-After": str(retry)},
            )
        dq.append(now)
        # Opportunistic GC so keys for IPs/tenants that never return don't
        # accumulate forever. Every _RL_GC_EVERY calls, drop entries older than
        # the LARGEST window (safe for every bucket) and delete now-empty keys.
        global _rl_calls
        _rl_calls += 1
        if _rl_calls % _RL_GC_EVERY == 0:
            dead = now - _RL_MAX_WINDOW
            for k in list(_rl_hits.keys()):
                d = _rl_hits[k]
                while d and d[0] <= dead:
                    d.popleft()
                if not d:
                    del _rl_hits[k]
    return True


# Buckets whose budget is enforced in the DATABASE rather than per worker process.
# The rule is "does exceeding it cost money": each of these gates a paid Anthropic
# call, so N workers each honouring the full budget would mean up to N times the
# spend. They are also the cheapest to share — the demo's daily cap is a few dozen
# rows a day, and every one of them sits in front of a multi-second API call, so the
# round trip is not measurable. `signup` and `account_delete` join them for the same
# reason in kind: each is a security gate (on account creation, and on guessing a
# password), a handful of calls ever, and an N-times looser one is not something to
# accept for free. Read-path buckets are deliberately
# NOT here: a DB write on every list request would spend exactly the latency this
# release recovers.
_SHARED_BUCKETS = frozenset({"llm", "demo_live", "demo_live_global", "signup", "guest_global",
                             "account_delete"})


def _shared_state():
    """True when this deployment actually has shared storage to coordinate through.

    Gates every write to the `app_state` / `rate_limit_hits` tables. It is not just
    an optimisation: on local dev the database IS the tracked `books.db`, so a
    rate-limit row per LLM call would churn the file that the autopublish watcher
    commits and the static snapshot is built from. Local dev is one process and has
    nothing to share, so it takes the in-memory path exactly as it always did."""
    return cache_sync.enabled()


def _local_budget(bucket, max_calls):
    """Divide an in-process budget by the worker count so the AGGREGATE cap across
    workers stays what it says on the tin.

    The trade is visible and worth naming: a client that happens to keep landing on
    the same worker gets throttled at its share rather than the whole budget. That
    is the right way round for these buckets (they guard cheap reads, and the
    budgets are generous), but it is an approximation, not an exact cap — which is
    precisely why the money buckets went to the database instead. Never divides
    below 1."""
    if WORKERS <= 1 or bucket in _SHARED_BUCKETS:
        return max_calls
    return max(1, int(max_calls) // WORKERS)


# Per-route budgets. LLM routes are generous enough for a real session (predicting
# a series fans out client-side into several calls) but cap runaway/abusive loops.
_RL_LLM = dict(max_calls=40, window_s=60.0)
_RL_SIGNUP = dict(max_calls=5, window_s=300.0)
# Delete my account asks for the password, so this is also a password-guessing gate.
_RL_ACCOUNT_DELETE = dict(max_calls=5, window_s=300.0)
# Public-profile / cross-user browse (a NEW outside-facing read surface, so it
# gets its own bucket even though the other data GETs are unthrottled). Keyed on
# the VIEWER's user_id — a profile page load fans out into several endpoint calls,
# so the budget is generous but caps a scraper enumerating other tenants.
_RL_PROFILE = dict(max_calls=90, window_s=60.0)
# Goodreads import (onboarding). An upload parses a whole file; review edits are
# light. Auth-gated + keyed on the caller's user_id; generous but caps a runaway
# client or an abusive upload loop.
_RL_IMPORT = dict(max_calls=60, window_s=60.0)
# Public "Try it" demo (UNAUTHENTICATED → keyed by client IP). A CACHED prediction
# is engine-only (effectively free), so the overall per-IP bucket is generous; a
# LIVE (cache-miss) prediction spends one Anthropic call, so it is gated TWICE — a
# tight per-IP hourly bucket AND a single GLOBAL daily cap (one shared principal)
# that bounds total spend no matter how many IPs appear. All three are env-tunable
# without a code change; DEMO_LIVE_DAILY_CAP=0 disables the live path entirely.
_RL_DEMO = dict(max_calls=int(os.environ.get("DEMO_RL_MAX", "30")), window_s=60.0)
_RL_DEMO_LIVE = dict(
    max_calls=int(os.environ.get("DEMO_LIVE_IP_PER_HOUR", "5")), window_s=3600.0)
_DEMO_LIVE_DAILY_CAP = int(os.environ.get("DEMO_LIVE_DAILY_CAP", "50"))
_DEMO_LIVE_WINDOW_S = 86400.0
_DEMO_GLOBAL_PRINCIPAL = "demo:global"   # one shared bucket → a true global cap
# GC tuning: sweep every N limiter calls; never prune an entry younger than the
# largest window (else a sweep triggered by a short-window bucket would wrongly
# expire a long-window bucket's entries).
_RL_GC_EVERY = 500
_RL_MAX_WINDOW = max(_RL_LLM["window_s"], _RL_SIGNUP["window_s"],
                     _RL_PROFILE["window_s"], _RL_IMPORT["window_s"],
                     _RL_DEMO["window_s"],
                     _RL_DEMO_LIVE["window_s"], _DEMO_LIVE_WINDOW_S)


def _clean(val):
    """Convert NaN/inf to None so JSON serialization doesn't fail."""
    if val is None:
        return None
    try:
        if math.isnan(val) or math.isinf(val):
            return None
    except TypeError:
        pass
    return val


def _read_month_map(user_id, table):
    """{normalized-title: read_month(1-12)} for one tenant + table, for the
    by-month Timeline. Reads directly (a read, not a write); titles with a NULL
    read_month are omitted. `table` is a trusted internal literal
    ('books' | 'nonfiction_books'), never user input."""
    con = db_backend.connect(db_write.DB, readonly=True)
    rows = con.execute(
        f"SELECT title, read_month FROM {table} WHERE user_id=?", (user_id,)
    ).fetchall()
    con.close()
    return {
        (t or "").strip().lower(): int(m)
        for (t, m) in rows if m is not None
    }


def _norm_snum(num):
    """Normalize a stored series_number: None stays None, whole values become
    int (so JSON shows 6 not 6.0), fractional values (0.5, 3.5) stay float."""
    if num is None:
        return None
    return int(num) if float(num) == int(num) else float(num)


def _series_number_map(table: str, user_id: str) -> dict:
    """Return {lowercased-title: series_number} for a table. Used to attach
    ordinals to engine-backed responses (db_loader is read-only and doesn't
    carry series_number). series_number may be int or float (0.5 prequels).
    Tenant-scoped: only the caller's own rows contribute ordinals."""
    con = db_backend.connect(db_write.DB, readonly=True)
    try:
        rows = con.execute(
            f"SELECT title, series_number FROM {table} "
            f"WHERE series_number IS NOT NULL AND user_id=?",
            (user_id,)
        ).fetchall()
    finally:
        con.close()
    out = {}
    for title, num in rows:
        if title is None or num is None:
            continue
        out[title.strip().lower()] = _norm_snum(num)
    return out


@timing.timed
def _lookup_series_meta(client, title: str, author_hint: str = "unknown") -> dict:
    """Ask the LLM for a book's author, series name, and ordinal — the single
    meta-prompt path shared by /api/lookup and /api/predict/research. Returns
    {"author": str, "series": str, "series_number": int|None}. series_number is
    None when standalone/unknown. Never raises — on failure returns blanks."""
    meta_prompt = (
        f'Return ONLY a JSON object with these keys:\n'
        f'  "author": the correct full author name for "{title}"\n'
        f'  "series": the series name if the book belongs to one (empty string if standalone)\n'
        f'  "series_number": the number within the series as an integer (0 if standalone or unknown)\n'
        f'Respond with raw JSON only, no markdown.'
    )
    try:
        meta_msg = client.messages.create(
            model=_rp.rm.MODEL, max_tokens=200,
            messages=[{"role": "user", "content": meta_prompt}],
        )
        meta = _rl._extract_json(meta_msg.content[0].text.strip())
    except Exception:
        return {"author": author_hint, "series": "", "series_number": None}
    author = (meta.get("author") or author_hint).strip() or author_hint
    s_name = (meta.get("series") or "").strip()
    s_num = int(meta.get("series_number", 0) or 0)
    return {
        "author": author,
        "series": s_name,
        "series_number": s_num if (s_name and s_num > 0) else None,
    }


# ─────────────────────────────────────────────────────────────────────────────
# GENRE / COMPONENT WEIGHTS  (per-tenant tailoring)
# ─────────────────────────────────────────────────────────────────────────────
# The weights that turn component scores into WA. Global tables are the shared
# default; each tenant may override them (stored sparsely by db_write, overlaid
# in db_loader). Every write normalizes to sum 1.0 and rebuilds the caller's
# engine, so their rankings/predictions re-order immediately. Auth-scoped.
class GenreWeightsRequest(BaseModel):
    weights: dict[str, float]          # the 5 categories -> weight


class ComponentWeightsRequest(BaseModel):
    weights: dict[str, float]          # one (genre, category)'s components -> weight


class ResetWeightsRequest(BaseModel):
    genre: Optional[str] = None        # None -> reset everything for the user
    category: Optional[str] = None     # with genre -> reset just that component split


class AddGenreRequest(BaseModel):
    name: str                          # the new private genre's name
    weights: dict[str, float]          # its category weights (normalized server-side)
    components: Optional[dict[str, dict[str, float]]] = None  # {category: {component: weight}},
                                       # e.g. copied from the genre it starts like; None -> equal


class RenameGenreRequest(BaseModel):
    name: str                          # the private genre's new name


# ---------------------------------------------------------------------------
# A book's standing (WA + rank) — for the "added" notice and the live preview.
# Read-only: WA comes from the engine (the rebuilt books frame after a save, or
# the reference roll-ups research_predict._wa_from_components /
# nonfiction_engine.wa_from_components for a preview); nothing is re-derived here.
# Rank = 1 + books with a strictly higher WA, the same WA ordering Rankings uses
# for both tracks.
# ---------------------------------------------------------------------------
def _rank_against(wa: float, books, exclude_title: Optional[str] = None) -> dict:
    pool = books
    if exclude_title and len(pool):
        pool = pool[pool["Book"].str.strip().str.lower() != exclude_title.strip().lower()]
    was = pool["WA"].dropna() if len(pool) else []
    higher = int((was > wa).sum()) if len(pool) else 0
    rank = higher + 1
    out = {"wa": round(float(wa), 4), "rank": rank, "of": int(len(was)) + 1}
    out.update(_neighbours(pool, wa, rank))
    return out


def _neighbours(pool, wa: float, rank: int) -> dict:
    """The books directly above and below a WA in the library's WA order — "where
    it landed". Presentation only: their WAs are copied off the engine frame, and
    the ordering is the same strict-higher rule `rank` uses (a tie sits below)."""
    if not len(pool):
        return {"above": None, "below": None}
    df = pool[pool["WA"].notna()]

    def pick(row, r):
        return {"title": str(row["Book"]), "author": str(row.get("Author") or ""),
                "wa": round(float(row["WA"]), 4), "rank": r}

    higher = df[df["WA"] > wa]
    rest = df[df["WA"] <= wa]
    above = pick(higher.loc[higher["WA"].idxmin()], rank - 1) if len(higher) else None
    below = pick(rest.loc[rest["WA"].idxmax()], rank + 1) if len(rest) else None
    return {"above": above, "below": below}


def _saved_standing(kind: str, title: str, user_id: str) -> Optional[dict]:
    """WA + rank of a just-saved book, read off the freshly rebuilt engine. Best
    effort: None if the book can't be found (the save itself already succeeded)."""
    try:
        books = (_get_nf_engine(user_id) if kind == "nonfiction" else _get_engine(user_id))[0]
        match = books[books["Book"].str.strip().str.lower() == title.strip().lower()]
        if match.empty or match.iloc[0]["WA"] != match.iloc[0]["WA"]:
            return None
        wa = float(match.iloc[0]["WA"])
        out = _rank_against(wa, books, exclude_title=title)
        out["of"] = int(books["WA"].notna().sum())
        try:
            out.update(_library_tier(kind, books, title))
        except Exception:
            log.exception("tier not computed for %r (the add itself succeeded)", title)
        return out
    except Exception:
        log.exception("standing not computed for %r (the add itself succeeded)", title)
        return None


_PREVIEW_ROW = "\x00__preview__"


def _preview_tier(books, score_col: str, score: float, band, exclude_title: Optional[str]) -> dict:
    """The tier an in-progress book would land in today, and its position inside
    that tier — the same banding and in-tier order the Tier List shows (all-years
    cohort). `band` is the engine's own tier function (views.tier_bands for
    fiction on WA, nonfiction_engine.tier_bands on Total Average); this only
    appends the preview row and reads its label back."""
    pool = books
    if exclude_title and len(pool):
        pool = pool[pool["Book"].str.strip().str.lower() != exclude_title.strip().lower()]
    df = pool[["Book", score_col]].dropna(subset=[score_col]) if len(pool) else pd.DataFrame(columns=["Book", score_col])
    df = pd.concat([df, pd.DataFrame([{"Book": _PREVIEW_ROW, score_col: float(score)}])], ignore_index=True)
    tiered = band(df, score_col, 9.5)
    tier = tiered.loc[tiered["Book"] == _PREVIEW_ROW, "Tier"].iloc[0]
    same = tiered[tiered["Tier"] == tier].reset_index(drop=True)
    index = int(same.index[same["Book"] == _PREVIEW_ROW][0])
    return {"tier": tier, "tier_index": index, "tier_count": int(len(same))}


def _library_tier(kind: str, books, title: str) -> dict:
    """A saved book's tier (all-years cohort) and its slot inside that tier, via
    the engine's own banding — exactly what the Tier List shows for it."""
    if kind == "nonfiction":
        df, col, band = nfe.add_total_average(books), "Total Average", nfe.tier_bands
    else:
        df, col, band = books, "WA", views_mod.tier_bands
    tiered = band(df[["Book", col]].dropna(subset=[col]), col, 9.5)
    key = tiered["Book"].str.strip().str.lower()
    tier = tiered.loc[key == title.strip().lower(), "Tier"].iloc[0]
    same = tiered[tiered["Tier"] == tier].reset_index(drop=True)
    index = int(same.index[same["Book"].str.strip().str.lower() == title.strip().lower()][0])
    return {"tier": tier, "tier_index": index, "tier_count": int(len(same))}


def _tier_lookup(books, score_col: str, band):
    """score -> the tier (+ slot) an unread book with that score would take in the
    library today, for scoring many books against one library (the read queue).

    Tiers are fixed score ranges (views.TIER_CUTOFFS), so the tier comes from the
    score alone: `band` labels the library once, and the slot is how many library
    books in that tier score strictly above it. Same answer as _preview_tier per
    book, without ~N banding calls."""
    lib = (books[["Book", score_col]].dropna(subset=[score_col])
           if len(books) else pd.DataFrame(columns=["Book", score_col]))
    if len(lib) == 0:
        return lambda score: None
    tiered = band(lib, score_col, 9.5)
    by_tier = {t: g[score_col].to_numpy(dtype=float) for t, g in tiered.groupby("Tier")}

    def tier_of(score: float) -> Optional[dict]:
        tier = views_mod.tier_for(score, 9.5)
        if tier is None:
            return None
        peers = by_tier.get(tier, np.array([]))
        return {"tier": tier, "tier_index": int((peers > score).sum()),
                "tier_count": int(len(peers)) + 1}

    return tier_of


class PreviewWARequest(BaseModel):
    genre: Optional[str] = None
    # Partial scores while the reader types: unscored components are simply absent
    # (or null) and the engine's roll-up skips them, exactly as it does for a save.
    scores: dict[str, Optional[float]]
    title: Optional[str] = None  # excluded from the rank pool (re-rating an existing title)


def _preview_scores(scores: dict, allowed: list) -> dict:
    clean = {}
    for c, v in scores.items():
        if c not in allowed or v is None:
            continue
        if not (0 <= float(v) <= 10):
            raise HTTPException(status_code=422, detail=f"{c} must be between 0 and 10.")
        clean[c] = float(v)
    return clean


def _repredict_report_key(token: str, user_id: str) -> str:
    return f"repredict:{user_id}:{token}"


class BookMetadataRequest(BaseModel):
    # Every field optional: this is a PARTIAL update. A field left None is
    # omitted from the write (blank = leave-as-is), matching the edit surface's
    # omit-unchanged policy. `title` carries a rename (cascaded in db_write).
    title: Optional[str] = None
    author: Optional[str] = None
    genre: Optional[str] = None
    series: Optional[str] = None
    series_number: Optional[float] = None
    words: Optional[int] = None
    year_read: Optional[int] = None


def _update_metadata(current_title: str, table: str,
                     req: "BookMetadataRequest", user_id: str) -> dict:
    """Shared handler for the fiction + nonfiction metadata endpoints. Only the
    fields the client actually sent (non-None) are passed through, so an omitted
    field is left unchanged. Returns the db_write report dict. Tenant-scoped."""
    fields = req.model_dump(exclude_none=True)
    if not fields:
        raise HTTPException(status_code=422,
                            detail="No metadata fields provided to update.")
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            report = db_write.update_book_metadata(current_title, table, fields,
                                                   user_id=user_id)
    except db_write.ValidationError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        raise _server_error(e)
    if not report.get("ok"):
        raise HTTPException(status_code=422,
                            detail=report.get("error") or "Could not update metadata.")
    return report


# ── Input hygiene for user-typed text bound for LLM prompts / cache keys (S3) ──
# Strip control characters and cap length before a title/author/free-text query
# reaches an LLM prompt or a cache key: this bounds the prompt-injection and
# token-waste surface. NOT a complete injection defense on its own — the engine
# also clamps its numeric outputs to [0,10] — but it removes the structural-break
# vectors (newlines/control chars) and unbounded payloads. Idempotent: a normal
# title, an accented or non-Latin title, and an author name are returned
# unchanged; None is preserved for Optional fields. Applied at the Pydantic layer
# (below) so every LLM-facing request is sanitized at parse time — no call site
# can forget it. This normalizes inputs only; it never changes prediction math.
def _sanitize_user_text(s, max_len=200):
    if s is None:
        return s
    s = "".join(c if c.isprintable() else " " for c in str(s))
    return " ".join(s.split())[:max_len]


_CleanText = Annotated[str, AfterValidator(lambda v: _sanitize_user_text(v, 200))]
_CleanQuery = Annotated[str, AfterValidator(lambda v: _sanitize_user_text(v, 500))]


class UpdateQueueRequest(BaseModel):
    titles: list[str]


# Discover's LLM calls had NO time bound: the SDK default is 10 min per call and
# research_predict's client retries 4x, so one slow Goodreads web_search could hold
# a request open for many minutes until the connection was cut — the reader saw
# only "Couldn't reach the server" (2026-11-28, "Legend of the Galactic Heroes";
# the same call was measured running 10+ min). Bound it here, at the call site, so
# research_predict.py (a backtest-hash input) is untouched: each call gets a
# timeout and one retry, and the whole request a deadline after which the reader
# gets a readable 504. A call still in flight at the deadline finishes in the
# background, but no longer than its own per-call timeout allows.
_DISCOVER_CALL_TIMEOUT_S = float(os.environ.get("DISCOVER_CALL_TIMEOUT_S", "90"))
_DISCOVER_DEADLINE_S = float(os.environ.get("DISCOVER_DEADLINE_S", "170"))
_discover_executor = _ThreadPoolExecutor(max_workers=4, thread_name_prefix="discover")
_DISCOVER_SLOW_MSG = (
    "Finding those books took too long (the Goodreads lookup was slow). "
    "Try again — or name a specific volume or the author.")


def _discover_client(client):
    """The shared client, bounded for an interactive request."""
    return client.with_options(timeout=_DISCOVER_CALL_TIMEOUT_S, max_retries=1)


def _with_discover_deadline(fn, *args, deadline_s: Optional[float] = None, **kwargs):
    """Run a candidate generator under the request deadline (or `deadline_s`). A
    timeout — the deadline or one call's own — becomes a readable 504."""
    import anthropic as _anthropic
    from concurrent.futures import TimeoutError as _FutTimeout

    def _call():
        try:
            return fn(*args, **kwargs)
        except _anthropic.APITimeoutError:
            raise HTTPException(status_code=504, detail=_DISCOVER_SLOW_MSG)

    from contextvars import copy_context
    fut = _discover_executor.submit(copy_context().run, _call)
    try:
        return fut.result(timeout=deadline_s if deadline_s is not None else _DISCOVER_DEADLINE_S)
    except _FutTimeout:
        raise HTTPException(status_code=504, detail=_DISCOVER_SLOW_MSG)


class SetYearRequest(BaseModel):
    title: str
    year: int


# ─────────────────────────────────────────────────────────────────────────────
# TIMELINE
# ─────────────────────────────────────────────────────────────────────────────

# ── Rereads on the year views ─────────────────────────────────────────────────
# A reread book counts in the year of every read (owner, 2026-12-14). The book's
# own row is its latest read; each earlier read is shown as a copy of that row
# placed in the earlier read's year and month, carrying the book's CURRENT scores
# (the latest read's scores are the book's everywhere). The engine never sees
# these copies: they exist only inside the timeline rollups below.
_READ_MARK = "\u2063"   # INVISIBLE SEPARATOR — a key suffix no real title has


def _with_earlier_reads(books, month_map: dict, kind: str, user_id: str):
    """(frame, month_map) with one row per earlier read added, for the timeline."""
    earlier = db_write.earlier_reads_by_title(kind, user_id=user_id)
    if not earlier or not len(books):
        return books, month_map
    extra, mm = [], dict(month_map)
    for _, row in books.iterrows():
        for i, r in enumerate(earlier.get(row["Book"], [])):
            if r.get("year_read") is None:
                continue
            copy = row.copy()
            key = f'{row["Book"]}{_READ_MARK}{i}'
            copy["Book"] = key
            copy["Year"] = r["year_read"]
            extra.append(copy)
            if r.get("read_month"):
                mm[key.strip().lower()] = int(r["read_month"])
    if not extra:
        return books, month_map
    aug = pd.concat([books, pd.DataFrame(extra)], ignore_index=True)
    aug.attrs = dict(books.attrs)
    return aug, mm


def _reread_titles(kind: str, user_id: str) -> set:
    return set(db_write.earlier_reads_by_title(kind, user_id=user_id))


def _unmark_reads(months: list, rereads: set, dates: dict = None) -> list:
    """Strip the copy keys back to the title, and flag the LATEST read of a
    reread book (`reread: true`) in the month lists. With `dates` (from
    db_write.reading_dates_by_title), the latest read also carries its
    `reading_days` when both days are known."""
    for m in months:
        if m.get("top_book"):
            m["top_book"] = str(m["top_book"]).split(_READ_MARK)[0]
        for b in m.get("book_list", []):
            t = str(b.get("title", ""))
            if _READ_MARK in t:
                b["title"] = t.split(_READ_MARK)[0]
            else:
                if t in rereads:
                    b["reread"] = True
                days = _dates_fields(dates or {}, t)["reading_days"]
                if days is not None:
                    b["reading_days"] = days
    return months


def _split_month_books(months: list) -> dict:
    """Move each month row's `book_list` into {"<year>-<month>": [...]}, so the
    month rows keep their flat stat-only shape (the frontend types them with a
    catch-all index) and the Timeline's expandable rows look books up by key."""
    out = {}
    for m in months:
        out[f'{m["year"]}-{m["month"]}'] = m.pop("book_list", [])
    return out


def _dates_fields(dates_map: dict, title: str) -> dict:
    """A book's exact reading days for /api/books (display only; see db_write's
    reading_dates block). All None when the days are unknown."""
    d = dates_map.get(title) or {}
    s, f = d.get("started_on"), d.get("finished_on")
    return {"started_on": s, "finished_on": f, "reading_days": db_write.reading_days(s, f)}


def _reading_now_fields(started_on) -> dict:
    """A Reading-now slot's start day and days so far (counting today)."""
    import datetime as _dt
    try:
        days = (_dt.date.today() - _dt.date.fromisoformat(started_on)).days + 1
    except (TypeError, ValueError):
        days = None
    return {"started_on": started_on, "days_reading": days}


def _with_month_pages(month_books: dict, kind: str, user_id: str) -> dict:
    """Give every Timeline month-shelf book its page count (display only)."""
    pages = db_write.pages_by_title(kind, user_id=user_id)
    for lst in month_books.values():
        for b in lst:
            b["pages"] = pages.get(b.get("title"))
    return month_books
