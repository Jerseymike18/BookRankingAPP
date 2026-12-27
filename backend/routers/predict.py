"""
backend/routers/predict.py — Prediction: lookup, instant + grounded research, the public /try demo, Discover and Genre Prediction.

Split out of backend/main.py. Shared state and helpers are read as
`core.<name>` so a rebinding in backend.core is seen here.
"""

from backend import core  # first: runs the shared setup (sys.path, os.chdir)
import spend_cap
import os
import logging
import db_backend
from fastapi import APIRouter, HTTPException, Depends, Request
from pydantic import BaseModel
from typing import Optional
import db_write
import score_anchors as sa
import predict_engine as pe
import auth
import genre_affinity as gaff
import intervals as _intervals

router = APIRouter()


class LookupRequest(BaseModel):
    title: core._CleanText
    author_hint: Optional[core._CleanText] = None


def _lookup_from_prediction(title: str, user_id: str) -> Optional[dict]:
    """If this title has already been predicted (it exists in the caller's
    recommendations), return its stored metadata in the /api/lookup shape so the
    lookup can skip the LLM entirely — no API key, no spend. Every field the
    lookup surfaces (author/genre/words/series/series_number/blurb) is persisted
    on the recommendation at save time, so nothing is re-derived. Tenant-scoped,
    with the same case-insensitive/trimmed title match _maybe_log_delta uses, so
    the canonical stored title flows back and the eventual add re-finds the
    prediction. Returns None when no prediction is on record."""
    con = db_backend.connect(db_write.DB, readonly=True)
    try:
        row = con.execute(
            "SELECT title, author, genre, words, series, series_number, blurb "
            "FROM recommendations "
            "WHERE LOWER(TRIM(title))=LOWER(TRIM(?)) AND user_id=? "
            "ORDER BY id DESC LIMIT 1",
            (title, user_id),
        ).fetchone()
    finally:
        con.close()
    if row is None:
        return None
    stored_title, author, genre, words, series, series_number, blurb = row
    return {
        "title": stored_title or title,
        "author": author or "",
        "genre": genre,
        "words": words,
        "series": series or "",
        "series_number": series_number,
        "blurb": blurb or "",
        "source": "prediction",
    }


@router.post("/api/lookup")
def lookup_book(req: LookupRequest, request: Request,
                user_id: str = Depends(auth.get_current_user_id)):
    """
    Title-only metadata lookup. If the title has already been predicted (it is in
    the caller's recommendations), the stored prediction metadata is returned
    directly — no LLM call and no API key needed. Otherwise the LLM finds author,
    genre, estimated word count, series, and a blurb, with genre constrained to
    the genre_weights list (global table). Returns the raw lookup result (tagged
    with its `source`) for the user to confirm before filling. Auth-gated.
    """
    title = req.title.strip()

    # Already-predicted books: serve the stored metadata, skip the LLM entirely.
    from_pred = _lookup_from_prediction(title, user_id)
    if from_pred is not None:
        return from_pred

    # Only the LLM path is metered — cached lookups above are free.
    core._rate_limit(request, "llm", **core._RL_LLM, user_id=user_id)

    spend_cap.require(user_id)
    if core._rp is None:
        raise HTTPException(status_code=500, detail="research_predict not available")

    try:
        client = core._rp.get_client()
    except FileNotFoundError:
        raise HTTPException(status_code=503, detail="apikey.txt not found — add your Anthropic API key.")
    except Exception as e:
        raise core._server_error(e, "lookup: LLM client init")

    con = db_backend.connect(db_write.DB, readonly=True)
    allowed_genres = sorted(r[0] for r in con.execute("SELECT genre FROM genre_weights"))
    con.close()

    hint_author = req.author_hint.strip() if req.author_hint else "unknown"

    try:
        _scores_raw, _conf, blurb, _keywords, det_genre, words_raw = \
            core._rp.research_rich_plus(
                client, title, hint_author, None,
                allowed_genres=allowed_genres,
            )

        meta = core._lookup_series_meta(client, title, hint_author)

        return {
            "title": title,
            "author": meta["author"],
            "genre": det_genre,
            "words": words_raw,
            "series": meta["series"],
            "series_number": meta["series_number"],
            "blurb": blurb or "",
            "source": "llm",
        }
    except Exception as e:
        raise core._server_error(e, "lookup")


# ─────────────────────────────────────────────────────────────────────────────
# PREDICT — instant analog estimate (free) and grounded research (LLM)
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/api/predict/instant")
def predict_instant(title: str, author: str, genre: str,
                    user_id: str = Depends(auth.get_current_user_id)):
    """Free instant analog prediction — no API call, uses rated-book analogs."""
    try:
        data = core._get_engine(user_id)
    except Exception as e:
        raise core._server_error(e, "Engine build failed")
    books_e, gw_e, gcw_e, coeffs, r2, resid_sd, ginfo, upstream = data
    g_info = ginfo.get(genre, {})
    if genre not in {row for row in books_e["Genre"].unique()}:
        raise HTTPException(status_code=422, detail=f"Genre '{genre}' not recognised.")
    try:
        p = pe.predict(title, author, genre, data)
    except Exception as e:
        raise core._server_error(e, "Prediction failed")
    resp = {
        "title": title, "author": author, "genre": genre,
        "wa_final": round(p["wa_final"], 4),
        "rank": p["rank"], "rank_range": list(p["rank_range"]),
        "total": p["total"],
        "src": p["src"], "n_src": p["n_src"],
        "n_genre": g_info.get("n", 0),
        "wcats": {k: round(float(v), 4) for k, v in p["wcats"].items()},
        "wa_model": round(p["wa_model"], 4),
        "bias": round(p["bias"], 4),
        "trust": round(p["trust"], 4),
        "analog_mean": round(p["analog_mean"], 4),
        "r2": round(p["r2"], 4),
        "resid_sd": round(p["resid_sd"], 4),
        "est": {k: round(float(v), 4) for k, v in p["est"].items()},
    }
    # Additive 80% conformal interval. Bucket the NEW prediction by how many
    # same-author analogs the library holds — the SAME density definition the
    # LOO residual table uses (intervals.density_bucket), so no miscoverage from
    # drift. Omit the fields entirely when no table is loaded / no width exists.
    if core._RESIDUALS is not None:
        n_author = int((books_e["Author"] == author).sum())
        iv = _intervals.interval_for(core._RESIDUALS, n_author, core._ENGINE_HASH)
        if iv is not None:
            hw = iv["half_width"]
            resp.update({
                "wa_low": round(p["wa_final"] - hw, 4),
                "wa_high": round(p["wa_final"] + hw, 4),
                "bucket": iv["bucket"],
                "bucket_label": iv["bucket_label"],
                "pooled": iv["pooled"],
                "calibrated_at": iv["calibrated_at"],
                "stale": iv["stale"],
            })
    return resp


class ResearchRequest(BaseModel):
    title: core._CleanText
    author: core._CleanText
    genre: Optional[str] = None   # None → auto-detect from the LLM
    grounded: bool = False        # False → fast memory scores; True → hybrid
                                  # (web-grounded) upgrade. Default is fast so the
                                  # candidate list scores instantly; the client
                                  # re-requests grounded=True to refine per book.
    force: bool = False           # True → skip every research-cache layer and
                                  # re-research this one book, overwriting its
                                  # cached entry (explicit refresh, never a purge).


def _genre_has_weights(genre, allowed_genres) -> bool:
    """Is this genre one the WA roll-up actually has weights for?

    Load-bearing because of how the roll-up degrades. Every WA computation reads
    `gw.get(genre, {}).get(cat, 0) or 0`, so a genre with no `genre_weights` row
    does not raise — it contributes ZERO from every category and the book comes
    back with a confident-looking full component breakdown and a WA of 0.00. That
    is the worst kind of wrong: it looks like an answer.

    Every other way a genre enters the engine is already guarded — the LLM
    detection path checks it (research_predict), candidate generation constrains
    each candidate to the list, the single-book injection drops an off-list genre,
    and db_write.add_book refuses one outright. A genre supplied directly by the
    CALLER was the one unchecked door.
    """
    return genre in set(allowed_genres)


def _build_research_response(user_id, title, author, eff_genre, genre_auto_detected,
                             scores, conf, blurb, keywords, words, from_cache,
                             sourcing, hybrid_available, engine_data, cache, user_md):
    """Shared assembly for a grounded-research prediction: correction → WA roll-up →
    display components → conformal 80% interval. Called by BOTH the authenticated
    /api/predict/research endpoint and the public /api/demo/predict endpoint, so the
    two can never drift. Pure computation over the read-only engine — no LLM call, no
    writes; the caller has already obtained `scores` (from the cache or a live
    research call) and resolved `eff_genre`. `user_md` may be {} (the demo has no
    per-user preferences), which just leaves the cold-start term off."""
    books_e, gw_e, gcw_e, coeffs, r2, resid_sd, ginfo, upstream = engine_data
    # The reader's own prose→number scale, applied to the RAW research vector
    # before anything else (score_anchors). The research prompt and its cache stay
    # canonical for everyone; this re-prices what the reviews said onto this
    # reader's anchors, and is the exact identity map for anyone on the defaults.
    # The correction ladder below still trains on canonical raw scores — see the
    # module docstring for why both sides must not be remapped.
    scores = sa.remap_for_user(scores, user_id)
    try:
        cold_term = core._get_cold_term(user_id, user_md.get("word_count_pref"),
                                        user_md.get("fav_authors"),
                                        user_md.get("fav_genres"),
                                        user_md.get(core.STAR_GENRE_OFFSETS_KEY))
        corr_pool = core._correction_pool(user_id, books_e)   # borrow the seed's calibration if new
        pairs, corr_models = core._corr_statics(user_id, corr_pool)   # per-run statics, cached
        res = core._rp.correct_and_predict(
            title, author, eff_genre, scores, conf, resid_sd,
            corr_pool, gw_e, gcw_e, cache, blurb=blurb, keywords=keywords,
            corr_models=corr_models, words=words, pairs=pairs,
            cold_term=cold_term,
            # Rank / total / grounding counts scope to the tenant's OWN library
            # (books_e), never the seed-borrowed correction pool (corr_pool). The
            # correction VALUE still borrows the seed; only the display denominator
            # changes — so a cold-start reader no longer sees "rank #2 of <seed>".
            rank_pool=books_e,
        )
    except Exception as e:
        raise core._server_error(e, "Correction failed")

    # Category averages from corrected components (for display)
    level = (cold_term or {}).get("own_level")
    cat_comps = books_e.attrs["category_components"]
    components_by_cat: dict = {}
    for cat, comps in cat_comps.items():
        components_by_cat[cat] = {c: core._clean(round(res["scores"].get(c, 0), 2)) for c in comps}

    resp = {
        "title": res["title"], "author": res["author"], "genre": res["genre"],
        "wa": round(res["wa"], 4),
        "tier": core.views_mod.tier_for(res["wa"]),
        "rank": res["rank"], "total": res["total"],
        "n_genre": res["n_genre"], "n_author": res["n_author"],
        "conf": res["conf"],
        "from_cache": from_cache,
        "words": words,
        "series": "",
        "series_number": None,
        "blurb": res.get("blurb", ""),
        "keywords": res.get("keywords", ""),
        "components": components_by_cat,
        "category_order": list(cat_comps.keys()),
        "genre_auto_detected": genre_auto_detected,
        "sourcing": sourcing,
        "hybrid_available": hybrid_available,
    }
    # A small library only: how far the reader's own first ratings moved this WA.
    if level:
        resp["own_level"] = {"offset": round(level["offset"], 2), "n_books": level["n"]}
    # Additive 80% conformal interval — the SAME density-bucketed table served by
    # /api/predict/instant. n_author is recomputed from the library exactly as the
    # instant path does, so bucketing can't drift from the LOO definition. The band
    # is calibrated on the analog engine's LOO residuals and centred here on the
    # research WA as an empirical error band at this data density (mildly
    # conservative for the usually-tighter research prediction). Omitted entirely
    # when no residual table is loaded — a width is never invented.
    if core._RESIDUALS is not None:
        n_author = int((books_e["Author"] == res["author"]).sum())
        iv = _intervals.interval_for(core._RESIDUALS, n_author, core._ENGINE_HASH)
        if iv is not None:
            hw = iv["half_width"]
            resp.update({
                "wa_low": round(res["wa"] - hw, 4),
                "wa_high": round(res["wa"] + hw, 4),
                "bucket": iv["bucket"],
                "bucket_label": iv["bucket_label"],
                "pooled": iv["pooled"],
                "calibrated_at": iv["calibrated_at"],
                "stale": iv["stale"],
            })
    return resp


@router.post("/api/predict/research")
def predict_research(req: ResearchRequest, request: Request,
                     user_id: str = Depends(auth.get_current_user_id),
                     user_md: dict = Depends(auth.get_current_user_metadata)):
    """
    Grounded research prediction: research_rich_plus → correlation-smooth →
    author+genre correct → WA roll-up. One LLM API call (or cache hit).
    Returns corrected components, WA, CI, rank, grounding signals.
    """
    core._rate_limit(request, "llm", **core._RL_LLM, user_id=user_id)
    if core._rp is None:
        raise HTTPException(status_code=500, detail="research_predict not available")

    try:
        data = core._get_engine(user_id)   # unpacked inside _build_research_response
    except Exception as e:
        raise core._server_error(e, "Engine build failed")

    con = db_backend.connect(db_write.DB, readonly=True)
    allowed_genres = sorted(r[0] for r in con.execute("SELECT genre FROM genre_weights"))
    con.close()
    # The reader's own private genres are scoreable too (their weights are in the
    # engine), but only when they name one: auto-detection stays on the built-in
    # list, because its answer is cached for every reader.
    own_genres = (allowed_genres if req.genre is None or req.genre in allowed_genres
                  else db_write.list_valid_genres(user_id))
    # What the shared cache may be told: never a private genre's name.
    shared_genre = req.genre if req.genre in allowed_genres else None

    # BEFORE the research call, not after: an unscoreable genre is knowable from
    # the request alone, and rejecting it afterwards would still have spent the
    # Anthropic call to produce a result that could only ever roll up to 0.00.
    if req.genre is not None and not _genre_has_weights(req.genre, own_genres):
        raise HTTPException(
            status_code=422,
            detail=f"'{req.genre}' isn't one of your genres, so it has no weights "
                   f"to score against. Pick one of: {', '.join(own_genres)}.")

    cache = core._rp.load_cache()
    try:
        scores, conf, blurb, keywords, det_genre, words, from_cache = core._rp.research_book(
            req.title, req.author, shared_genre, None, cache,
            allowed_genres=allowed_genres, force=req.force, client_factory=core._rp.get_client,
        )
        core._rp.save_cache(cache)
    except core._rp.AuthorConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    except FileNotFoundError:
        raise HTTPException(status_code=503, detail="Research requires an Anthropic API key.")
    except Exception as e:
        raise core._server_error(e, "Research failed")

    eff_genre = req.genre or det_genre
    if eff_genre is None:
        raise HTTPException(status_code=422,
                            detail="Could not auto-detect a genre — pick one manually.")
    # Belt-and-braces on the DETECTED genre. research_predict already constrains
    # detection to this list, so this should be unreachable — but the roll-up
    # fails silently rather than loudly, and that is exactly the class of bug
    # worth paying one set lookup to make impossible.
    if not _genre_has_weights(eff_genre, own_genres):
        raise HTTPException(
            status_code=422,
            detail=f"'{eff_genre}' isn't one of your genres, so it has no weights "
                   f"to score against. Pick one of: {', '.join(own_genres)}.")

    # HYBRID SOURCING (progressive): only when the caller asks for the grounded
    # upgrade (req.grounded). The default fast path returns memory scores so the
    # candidate list scores instantly; the client then re-requests grounded=True
    # per book to refine it in the background (~110s web call, cached). Sourcing
    # only — the same `scores` dict flows through correct_and_predict unchanged;
    # falls back to memory on any web failure.
    grounding_on = core._hybrid is not None and core._hybrid.HYBRID_SOURCING_DEFAULT
    applied_grounded = False
    if grounding_on and req.grounded:
        try:
            scores = core._hybrid.apply_grounded_overrides(
                req.title, req.author, eff_genre, scores)
            applied_grounded = True
        except spend_cap.SpendCapReached:
            raise    # say so; the client keeps the quick estimate it already has
        except Exception:
            applied_grounded = False  # keep pure-memory scores if web fails

    # NOTE: the rich house-style blurb and the series/ordinal lookup are NOT done
    # here — they each cost an extra LLM call, and scoring many discover candidates
    # would multiply that. Both are deferred to /api/recommendations (save time),
    # so they're only paid for books the reader actually keeps. The plain research
    # blurb carried through below is what's shown while browsing; save upgrades it.
    return _build_research_response(
        user_id, req.title, req.author, eff_genre, req.genre is None,
        scores, conf, blurb, keywords, words, from_cache,
        sourcing="hybrid" if applied_grounded else "memory",
        hybrid_available=bool(grounding_on and not applied_grounded),
        engine_data=data, cache=cache, user_md=user_md)


# ─────────────────────────────────────────────────────────────────────────────
# PUBLIC "TRY IT" DEMO — the flagship prediction, demoable WITHOUT an account.
# ─────────────────────────────────────────────────────────────────────────────
# This is the ONE unauthenticated write-nothing prediction surface (see the /try
# page). It is deliberately narrow and safe:
#   * Tenant-FIXED to SEED_USER_ID (the public showcase library, Michael) — it can
#     never read a private tenant, and takes no user_id from the caller.
#   * Read-only — it predicts; it never writes any tenant table. (A live cache-miss
#     persists the researched entry to the GLOBAL research_cache so the next visitor
#     is free, exactly as the authed path does — that is the only side effect.)
#   * Cost-bounded — a CACHED book is engine-only (free); a live cache-miss spends
#     one Anthropic call and is gated by a tight per-IP hourly bucket AND a single
#     global daily cap. When the live budget is spent it returns available=False and
#     the client falls back to the always-free cached examples — it never errors out
#     or silently burns credits.
# It reuses _build_research_response, so its numbers are identical to the real app.

class DemoPredictRequest(BaseModel):
    title: core._CleanText
    author: core._CleanText = ""       # optional — improves the author-analog signal
    genre: Optional[str] = None   # None → auto-detect (cached genre or live)


def _demo_unavailable(message: str, req: "DemoPredictRequest") -> dict:
    """Graceful 200 the client renders as 'not in the demo set' (with example
    chips) — used for an uncached book once the live budget is spent, or when a
    genre can't be resolved. Never spends an Anthropic call."""
    return {"available": False, "message": message,
            "title": req.title, "author": req.author, "genre": req.genre}


def _seed_library_genre(title: str) -> Optional[str]:
    """Genre fallback for an OLDER cached entry that predates the stored `genre`
    field (~128 of the 620 seed entries are score-only). Look the title up in the
    SEED library — rated books, then TBR — so the demo auto-resolves a genre for a
    famous title instead of asking a visitor to pick one. Read-only, tenant-fixed
    to SEED_USER_ID, case-insensitive; None if not found. `tbl` is a fixed literal,
    never user input (same pattern as _book_count)."""
    con = db_backend.connect(db_write.DB, readonly=True)
    try:
        for tbl in ("books", "recommendations"):
            r = con.execute(
                f"SELECT genre FROM {tbl} WHERE lower(title)=lower(?) AND user_id=? "
                f"AND genre IS NOT NULL LIMIT 1", (title, core.SEED_USER_ID)).fetchone()
            if r and r[0]:
                return r[0]
    finally:
        con.close()
    return None


@router.post("/api/demo/predict")
def demo_predict(req: DemoPredictRequest, request: Request):
    """PUBLIC, UNAUTHENTICATED flagship-prediction demo. See the section header
    above for the safety envelope (tenant-fixed to the showcase library, read-only,
    cost-capped)."""
    core._rate_limit(request, "demo", **core._RL_DEMO, user_id=None)   # overall per-IP throttle
    if core._rp is None:
        raise HTTPException(status_code=503, detail="Prediction service unavailable.")

    uid = core.SEED_USER_ID

    # A caller-supplied genre is the one input here that nothing downstream
    # checks (see _genre_has_weights). Validated ONLY when one is actually sent:
    # with req.genre None the genre comes from the research cache, the seed
    # library, or LLM detection — all already constrained — and this path stays
    # free of the extra round trip, which matters because a cache hit is the
    # demo's fast path.
    if req.genre is not None:
        con = db_backend.connect(db_write.DB, readonly=True)
        _allowed = sorted(r[0] for r in con.execute("SELECT genre FROM genre_weights"))
        con.close()
        if not _genre_has_weights(req.genre, _allowed):
            return _demo_unavailable(
                f"'{req.genre}' isn't a genre this library scores against — "
                f"leave the genre blank and it will be detected automatically.", req)

    try:
        engine_data = core._get_engine(uid)
    except Exception as e:
        raise core._server_error(e, "Engine build failed")

    cache = core._rp.load_cache()
    # Already analyzed? file cache → durable store. A hit is engine-only (free).
    entry = core._rp.rl.cache_lookup(cache, req.title)
    if entry is None:
        entry = core._rp.db_cache_get(core._rp.CACHE, req.title)
    try:
        entry = core._rp.work_entry(core._rp.CACHE, req.title, req.author, entry)
    except core._rp.AuthorConflict as exc:
        return _demo_unavailable(str(exc), req)

    if entry is not None:
        # Older score-only entries carry no genre; recover it from the seed library
        # so a famous title still resolves without a manual pick.
        eff_genre = req.genre or entry.get("genre") or _seed_library_genre(req.title)
        if eff_genre is None:
            return _demo_unavailable(
                "Couldn't determine a genre for that title — try one of the examples.", req)
        resp = _build_research_response(
            uid, req.title, req.author, eff_genre, req.genre is None,
            entry["scores"], entry.get("conf", "?"),
            entry.get("blurb", ""), entry.get("keywords", ""),
            entry.get("words"), True,   # words as-stored; never estimate (no LLM)
            sourcing="memory", hybrid_available=False,
            engine_data=engine_data, cache=cache, user_md={})
        resp["available"] = True
        return resp

    # Cache MISS → a live Anthropic call. Gate on the per-IP hourly bucket AND the
    # single global daily cap; if either is spent, fall back gracefully (no call).
    if not core._rate_limit(request, "demo_live", **core._RL_DEMO_LIVE, user_id=None,
                       raise_on_limit=False):
        return _demo_unavailable(
            "You've reached the live-prediction limit for now — the example books "
            "are instant, or try again a little later.", req)
    if not core._rate_limit(request, "demo_live_global", max_calls=core._DEMO_LIVE_DAILY_CAP,
                       window_s=core._DEMO_LIVE_WINDOW_S, user_id=core._DEMO_GLOBAL_PRINCIPAL,
                       raise_on_limit=False):
        return _demo_unavailable(
            "The live demo has hit today's cap for brand-new titles. The example "
            "books are instant — or check back tomorrow.", req)

    try:
        client = core._rp.get_client()
    except Exception:
        return _demo_unavailable(
            "Live prediction is temporarily unavailable — try an example book.", req)

    con = db_backend.connect(db_write.DB, readonly=True)
    allowed_genres = sorted(r[0] for r in con.execute("SELECT genre FROM genre_weights"))
    con.close()
    try:
        # Nobody is signed in, so the demo's own daily call cap (above) bounds this.
        with spend_cap.paid_by(spend_cap.DEMO):
            scores, conf, blurb, keywords, det_genre, words, from_cache = core._rp.research_book(
                req.title, req.author, req.genre, client, cache,
                allowed_genres=allowed_genres, force=False,
            )
        core._rp.save_cache(cache)   # persist for the next visitor (global cache; read-only re: tenants)
    except Exception as e:
        raise core._server_error(e, "Research failed")

    eff_genre = req.genre or det_genre
    if eff_genre is None:
        return _demo_unavailable(
            "Couldn't determine a genre for that title — try one of the examples.", req)
    resp = _build_research_response(
        uid, req.title, req.author, eff_genre, req.genre is None,
        scores, conf, blurb, keywords, words, from_cache,
        sourcing="memory", hybrid_available=False,
        engine_data=engine_data, cache=cache, user_md={})
    resp["available"] = True
    return resp


# ─────────────────────────────────────────────────────────────────────────────
# DISCOVER — generate candidates then score them individually
# ─────────────────────────────────────────────────────────────────────────────

class DiscoverRequest(BaseModel):
    request: core._CleanQuery
    # Optional upper bound. When omitted, the LLM infers the count from the
    # request wording (e.g. "the 5 main books of X" → 5).
    max_candidates: Optional[int] = None
    # The reader chose "A series" on Predict, so a name that is also a book's title
    # ("Red Rising") means the series.
    series: bool = False


# Of that deadline, the last stretch is kept for the memory-only fallback
# (discover_fallback.py): when the Goodreads-grounded search is too slow, fiction
# Discover asks the model once, with no tools, so the reader still gets a list.
_DISCOVER_FALLBACK_S = float(os.environ.get("DISCOVER_FALLBACK_S", "50"))


@router.post("/api/discover/candidates")
def discover_candidates(req: DiscoverRequest, request: Request,
                        user_id: str = Depends(auth.get_current_user_id)):
    """Generate candidate book titles for a free-text request (1 API call)."""
    core._rate_limit(request, "llm", **core._RL_LLM, user_id=user_id)
    if core._rp is None:
        raise HTTPException(status_code=500, detail="research_predict not available")
    books = core._get_engine(user_id)[0]
    cache = core._rp.load_cache()

    con = db_backend.connect(db_write.DB, readonly=True)
    allowed_genres = sorted(r[0] for r in con.execute("SELECT genre FROM genre_weights"))
    tbr_books = [(t or "", a or "") for t, a in con.execute(
        "SELECT title, author FROM recommendations WHERE user_id=?", (user_id,))]
    con.close()

    read_books = list(zip(books["Book"].tolist(), books["Author"].tolist()))
    # Rated library WITH genre — lets a named single book be fuzzy-resolved to its
    # canonical title/author/genre (spelling-variance fallback + metadata).
    library = list(zip(books["Book"].tolist(), books["Author"].tolist(),
                       books["Genre"].tolist()))

    if req.max_candidates in (None, 1) and not req.series:
        rows = library + [(t, a, None) for t, a in tbr_books]
        rows.extend((t, entry["author"], entry.get("genre")) for t, entry in cache.items()
                    if entry.get("author"))
        try:
            work = core._rp.local_work(req.request, rows, cache)
        except core._rp.AuthorConflict as exc:
            raise HTTPException(status_code=409, detail=str(exc))
        if work:
            return {"candidates": [work], "request": req.request.strip(),
                    "note": "", "sources": []}

    spend_cap.require(user_id)
    try:
        client = core._rp.get_client()
    except FileNotFoundError:
        raise HTTPException(status_code=503,
                            detail="apikey.txt not found — add your Anthropic API key.")

    import series_lookup
    is_series = False
    have = [t for t, _ in read_books] + [t for t, _ in tbr_books]
    try:
        result, is_series = series_lookup.discover(
            core, client, req.request.strip(), allowed_genres, have,
            lambda llm: core._rp.generate_candidates(
                req.request.strip(), allowed_genres, read_books, tbr_books=tbr_books,
                n=req.max_candidates, client=llm, library=library),
            as_series=req.series, memory_s=_DISCOVER_FALLBACK_S)
    except HTTPException as e:
        if e.status_code != 504:
            raise
        # Too slow (almost always the Goodreads search for a named series): fall
        # back to the model's own list, labelled as such. If that is slow too,
        # the reader gets the same readable 504.
        import discover_fallback
        result = core._with_discover_deadline(
            discover_fallback.generate_from_memory,
            req.request.strip(), allowed_genres,
            [t for t, _ in read_books] + [t for t, _ in tbr_books],
            client=client.with_options(timeout=max(5.0, _DISCOVER_FALLBACK_S - 5), max_retries=0),
            model=core._rp.DISCOVER_MODEL,
            deadline_s=_DISCOVER_FALLBACK_S,
        )
    except Exception as e:
        raise core._server_error(e, "Candidate generation failed")

    candidates = result["candidates"]

    # A mood/theme request whose picks were ALL already read or saved comes back
    # short or empty — the generator filters them and, with an inferred count,
    # never asks again (2026-11-29: "3 soft scifi books" -> nothing). Ask once
    # more for less obvious picks. Not for series lists (they carry sources) or a
    # named single book, and never past the request's own count.
    import discover_fallback
    want = req.max_candidates or discover_fallback.requested_count(req.request)
    is_list = not is_series and not result.get("sources") and not any(c.get("requested") for c in candidates)
    short = (len(candidates) < want) if want else not candidates
    if is_list and short:
        avoid = ([t for t, _ in read_books] + [t for t, _ in tbr_books]
                 + [c.get("title", "") for c in candidates])
        try:
            more = core._with_discover_deadline(
                discover_fallback.top_up,
                req.request.strip(), allowed_genres, avoid,
                (want or discover_fallback.TOPUP_DEFAULT) - len(candidates),
                client=core._discover_client(client), model=core._rp.DISCOVER_MODEL,
                deadline_s=_DISCOVER_FALLBACK_S,
            )
        except HTTPException:
            more = []          # too slow: keep what we have (the note below explains)
        except Exception as e:
            logging.getLogger(__name__).warning("discover top-up failed: %s", e)
            more = []
        if more:
            candidates = candidates + more
            result["note"] = discover_fallback.TOPUP_NOTE

    # Flag which are already in cache (free to score)
    for c in candidates:
        c["cached"] = c.get("title", "") in cache

    return {"candidates": candidates, "request": req.request.strip(),
            "note": result.get("note", ""), "sources": result.get("sources", [])}


# ─────────────────────────────────────────────────────────────────────────────
# GENRE RECOMMENDATION — "what should I read MORE of", from their own ratings
# ─────────────────────────────────────────────────────────────────────────────

class GenreRecommendRequest(BaseModel):
    # Optional free-text steer ("I want to branch out", "something shorter").
    # Sanitized like every other string that reaches a prompt (S3 hygiene).
    focus: Optional[core._CleanQuery] = None


@router.post("/api/discover/genres")
def discover_genres(req: GenreRecommendRequest, request: Request,
                    user_id: str = Depends(auth.get_current_user_id)):
    """Recommend GENRES (and finer 'types') from the caller's own rating history.

    The companion to `/api/discover/candidates`, which answers "find me books
    matching this request". This answers the question that came before it: what
    should the request BE. Discover's generator never saw a single number about
    how the reader actually rates genres — genre choice was whatever they typed.

    Tenant-scoped and read-only: it writes nothing, predicts nothing, and calls
    the read-only engine only to read the caller's rated library. Exactly ONE
    LLM call, on the cheap model, and it is pure narration — every number in the
    response comes from `genre_affinity.genre_evidence`, never from the model's
    prose (see that module's docstring for why that separation is load-bearing).

    The response carries the full evidence table alongside the recommendations,
    so the UI can show the reader what the argument was made FROM. Each pick
    carries a `discover_request` string that feeds straight into the existing
    candidate generator — the hand-off from "read more Gothic" to actual scored
    books runs entirely through the pipeline that already exists.
    """
    core._rate_limit(request, "llm", **core._RL_LLM, user_id=user_id)
    if core._rp is None:
        raise HTTPException(status_code=500, detail="research_predict not available")
    spend_cap.require(user_id)
    try:
        client = core._rp.get_client()
    except FileNotFoundError:
        raise HTTPException(status_code=503,
                            detail="apikey.txt not found — add your Anthropic API key.")

    books, gw = core._get_engine(user_id)[:2]
    if books is None or len(books) < gaff.MIN_LIBRARY_BOOKS:
        raise HTTPException(
            status_code=404,
            detail=(f"Genre recommendations need at least "
                    f"{gaff.MIN_LIBRARY_BOOKS} rated books — rate a few more "
                    "and the evidence becomes meaningful."))

    con = db_backend.connect(db_write.DB, readonly=True)
    try:
        cols = ["id", "title", "pred_wa", "act_wa", "pred_genre", "tag",
                "logged_at", "user_id"]
        entries = [dict(zip(cols, r)) for r in con.execute(
            "SELECT id, title, pred_wa, act_wa, pred_genre, tag, logged_at, "
            "user_id FROM delta_log WHERE user_id=? ORDER BY id DESC",
            (user_id,)).fetchall()]
        finished, book_meta = set(), {}
        for title, genre in con.execute(
                "SELECT title, genre FROM books WHERE user_id=? AND status=?",
                (user_id, "finished")).fetchall():
            key = (title or "").strip().lower()
            finished.add(key)
            book_meta[key] = {"genre": genre}
        tbr_counts = {g: n for g, n in con.execute(
            "SELECT genre, COUNT(*) FROM recommendations "
            "WHERE user_id=? AND done=0 GROUP BY genre", (user_id,)).fetchall()
            if g}
        allowed_genres = sorted(r[0] for r in
                                con.execute("SELECT genre FROM genre_weights"))
    finally:
        con.close()

    delta_rows = gaff.engine_forecast_rows(entries, finished,
                                           db_write.DELTA_BACKFILL_MARKER)
    evidence = gaff.genre_evidence(
        books, delta_rows=delta_rows, book_meta=book_meta, genre_weights=gw,
        tbr_counts=tbr_counts, allowed_genres=allowed_genres)

    try:
        result = gaff.recommend_genres(evidence, client, focus=req.focus)
    except Exception as e:
        raise core._server_error(e, "Genre recommendation failed")

    return {
        "genres": result["genres"],
        "types": result["types"],
        "caution": result["caution"],
        # The evidence the argument was made from — the UI renders this as the
        # table under the picks, so the reader checks the reasoning rather than
        # taking the model's word for it.
        "evidence": evidence["genres"],
        "library": evidence["library"],
        "provenance": evidence["provenance"],
    }
