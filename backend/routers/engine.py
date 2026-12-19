"""
backend/routers/engine.py — Calibration, walk-forward validation, track record, engine parameters, influence split and delta log.

Split out of backend/main.py. Shared state and helpers are read as
`core.<name>` so a rebinding in backend.core is seen here.
"""

from backend import core  # first: runs the shared setup (sys.path, os.chdir)
import os
import json
import logging
import db_backend
import threading
from fastapi import APIRouter, HTTPException, Depends
import db_write
import score_anchors as sa
import validate_engine as ve
import auth
import track_record as tr
import engine_validation as ev
import engine_parameters as ep
import delta_log_view
import intervals as _intervals
from concurrent.futures import ThreadPoolExecutor as _ThreadPoolExecutor

router = APIRouter()


# ─────────────────────────────────────────────────────────────────────────────
# DELTA LOG
# ─────────────────────────────────────────────────────────────────────────────

# ─────────────────────────────────────────────────────────────────────────────
# CALIBRATION — model-health (free) and LOO accuracy (slow, on-demand)
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/api/calibration/health")
def get_calibration_health(user_id: str = Depends(auth.get_current_user_id)):
    """
    Free model-health metrics from the cached engine build:
    R², residual SD, regression coefficients, and per-genre bias/trust.
    """
    books, gw, gcw, coeffs, r2, resid_sd, ginfo, upstream = core._get_engine(user_id)
    return {
        "n_books": len(books),
        "r2": round(float(r2), 4),
        "resid_sd": round(float(resid_sd), 4),
        "coeffs": {
            "intercept": round(float(coeffs[0]), 4),
            "story":     round(float(coeffs[1]), 4),
            "character": round(float(coeffs[2]), 4),
            "aesthetics":round(float(coeffs[3]), 4),
            "theme":     round(float(coeffs[4]), 4),
        },
        "genre_info": {
            g: {
                "bias":  round(float(v["bias"]), 4),
                "n":     int(v["n"]),
                "trust": round(float(v["trust"]), 4),
            }
            for g, v in sorted(ginfo.items())
        },
    }


def _read_order_keys(user_id):
    """Chronological sort key per rated book title, for walk-forward validation.
    Prefers the explicit read_seq rank (the delta-log reading-order convention);
    falls back to (year_read, read_month, insertion id) with NULL year/month
    sorted after known values in their group. The engine frame's schema is fixed
    (no read_seq/read_month columns), so these are fetched here read-only and
    passed alongside it. Uniform 4-tuples so keys always compare cleanly."""
    con = db_backend.connect(db_write.DB, readonly=True)
    rows = con.execute(
        'SELECT title, year_read, read_month, read_seq, id FROM books '
        'WHERE user_id=?', (user_id,)).fetchall()
    con.close()
    keys = {}
    for title, year, month, seq, rid in rows:
        if seq is not None:
            keys[(title or "").strip()] = (0, int(seq), 0, 0)
        else:
            keys[(title or "").strip()] = (
                1,
                int(year) if year is not None else 9999,
                int(month) if month is not None else 13,
                int(rid),
            )
    return keys


@router.post("/api/calibration/walkforward")
def run_walkforward_validation(user_id: str = Depends(auth.get_current_user_id)):
    """
    Honest walk-forward validation: the caller's books are replayed in read
    order (read_seq when present, else year_read + read_month + insertion
    order) and each one is predicted by an engine fit ONLY on the books read
    before it — no future leakage, unlike leave-one-out. Refits the engine ~n
    times — SLOW (seconds). Triggered explicitly by the user on the Calibration
    page, not on every load. 422 when the library is under the burn-in size.
    """
    books, gw, gcw = core._get_engine(user_id)[:3]
    try:
        result = ve.run_walkforward(books=books, gw=gw, gcw=gcw,
                                    order=_read_order_keys(user_id))
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        raise core._server_error(e, "walk-forward validation")
    return result


@router.get("/api/calibration/researcher-comparison")
def get_researcher_comparison(user_id: str = Depends(auth.get_current_user_id)):
    """Serve the last memory-vs-web-grounded per-component MAE comparison, if one
    has been run. This reads the static output of compare_researchers.py — a
    measurement artifact, NOT a live metric — so it never triggers LLM spend or
    touches the engine. Returns 404 when the comparison hasn't been run yet.
    Auth-gated (diagnostic) though the artifact it serves is not per-tenant."""
    path = os.path.join(core.PROJECT_ROOT, "compare_researchers_result.json")
    if not os.path.exists(path):
        raise HTTPException(status_code=404, detail="No researcher comparison run yet.")
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, json.JSONDecodeError) as e:
        raise core._server_error(e, "Could not read comparison")


@router.get("/api/track-record")
def get_track_record(user_id: str = Depends(auth.get_current_user_id)):
    """Per-user Track Record: predicted-vs-actual for the books THIS reader has
    finished, in reading order, plus the rolling-MAE curve, MAE by genre, and
    served-band coverage — all computed from their own delta_log.

    TENANT-SCOPED, READ-ONLY, zero-API. Fetches this user's delta_log rows,
    reduces them to one authoritative row per genuinely-finished book via
    delta_log_view.visible_rows (same helper /api/delta-log uses), enriches
    each row's missing mechanism-metadata from any other row for the same
    title (so the served-coverage/raw-baseline stats work on pre-metadata
    live rows), and hands the deduped rows to track_record.build_track_record.
    Returns 404 when the reader has fewer than track_record.MIN_TRACK_RECORD
    finished predictions — the frontend renders a "not enough yet" state.

    The engine-wide validation numbers (reference-library walk-forward MAE,
    served-band coverage on the harness) moved to /api/engine-validation and
    feed the Methodology page; the two payloads are decoupled by design so a
    change to one can't silently redefine the other."""
    con = db_backend.connect(db_write.DB, readonly=True)
    try:
        # Match /api/delta-log's read shape, plus the mechanism columns the
        # per-user builder consumes (pred_genre/pred_author/corr_wa/n_author).
        rows = con.execute(
            "SELECT id, title, pred_wa, act_wa, pred_genre, pred_author, "
            "corr_wa, n_author, n_genre, pred_words, tag, logged_at, user_id "
            "FROM delta_log WHERE user_id=? ORDER BY id DESC",
            (user_id,),
        ).fetchall()
        cols = ["id", "title", "pred_wa", "act_wa", "pred_genre", "pred_author",
                "corr_wa", "n_author", "n_genre", "pred_words", "tag",
                "logged_at", "user_id"]
        entries = [dict(zip(cols, r)) for r in rows]

        # Finished-books set + reading order (same encoding /api/delta-log uses
        # at the query below), plus the genre/author/series/year fallback the
        # builder uses when a delta_log row lacks pred_genre / pred_author.
        finished, read_order, book_meta = set(), {}, {}
        for (t, g, a, s, sn, yr, mo, seq) in con.execute(
            "SELECT title, genre, author, series, series_number, year_read, "
            "read_month, read_seq FROM books WHERE user_id=? AND status=?",
            (user_id, "finished"),
        ).fetchall():
            key = (t or "").strip().lower()
            finished.add(key)
            book_meta[key] = {
                "genre": g, "author": a, "series": s, "series_number": sn,
                "year_read": yr,
            }
            if yr is not None:
                read_order[key] = (int(yr) * 100 + (int(mo) if mo else 0)) * 1_000_000 \
                    + (int(seq) if seq else 0)
    finally:
        con.close()

    visible = delta_log_view.visible_rows(
        entries, finished, db_write.DELTA_BACKFILL_MARKER, read_order=read_order)
    visible = tr.enrich_missing_meta(visible, entries)

    # Attach each finished book's CURRENT WA to the meta the builder consumes.
    # The engine's books DataFrame is recomputed live from the reader's current
    # component ratings + weights, so this is what THEIR score is right now —
    # not the delta_log's frozen act_wa (which drifts when they edit ratings
    # after finishing the book). The builder prefers current_wa as "actual"
    # and only falls back to act_wa when current_wa is missing.
    try:
        eng_books, _gw, _gcw, _c, _r2, _rsd, _gi, _up = core._get_engine(user_id)
        for _, row in eng_books.iterrows():
            k = str(row.get("Book") or "").strip().lower()
            if not k:
                continue
            try:
                wa = float(row["WA"])
            except (TypeError, ValueError, KeyError):
                continue
            book_meta.setdefault(k, {})["current_wa"] = wa
    except Exception:
        # Never let an engine-build failure hide the Track Record; the builder
        # transparently falls back to delta_log's frozen act_wa if current_wa
        # is absent, so the page still renders (with slight staleness on
        # books whose ratings were edited after finishing).
        pass

    payload = tr.build_track_record(
        visible, read_order, residuals=core._RESIDUALS, book_meta=book_meta,
    )
    if payload is None:
        raise HTTPException(
            status_code=404,
            detail=(f"Track Record needs at least {tr.MIN_TRACK_RECORD} "
                    "finished predictions to show meaningful accuracy."),
        )
    return payload


@router.get("/api/engine-validation")
def get_engine_validation():
    """Engine-wide walk-forward validation (reference library). Global, not
    tenant-scoped — this is the ENGINE's honest chronological accuracy,
    consumed by the Methodology page. Reads the committed validation/
    artifacts through engine_validation.build_engine_validation and computes
    served-band coverage via the canonical intervals module. Returns 404 when
    the artifacts haven't been generated yet (allow_404 in the export)."""
    payload = ev.build_engine_validation()
    if payload is None:
        raise HTTPException(
            status_code=404,
            detail="Walk-forward artifacts not available (run walkforward.py).",
        )
    return payload


@router.get("/api/engine-parameters")
def get_engine_parameters(user_id: str = Depends(auth.get_current_user_id),
                          user_md: dict = Depends(auth.get_current_user_metadata)):
    """Live engine parameters for the "How the Engine Works" page: the
    14-component schema + per-genre weights, the served empirical-Bayes shrinkage
    constants, the conformal-interval config + per-bucket half-widths, the
    research/discover model ids, and the WA-from-categories regression diagnostic.

    TENANT-SCOPED: the schema/weights/library size come from the CALLER'S warm
    engine (their effective weights, overrides included), and the cold-start
    block reflects THEIR term — fitted on their own library once they cross the
    fit threshold, else their onboarding word-count preference. A below-threshold
    tenant is flagged as running on the borrowed seed calibration. Every
    drift-prone constant is read straight off the modules that implement it
    (reresearch_and_measure / research_predict / intervals) — nothing is
    hardcoded here, so the page can never silently disagree with the engine. No
    prediction is run, nothing is written, no tokens are spent. Deterministic for
    the default user (no timestamps/HEAD), so it snapshots byte-identically.
    Validation baselines (walk-forward MAE, measured coverage) live on
    /api/track-record — this page reuses that so the two can't drift apart."""
    try:
        books, gw, gcw, _coeffs, r2, resid_sd, _ginfo, _upstream = core._get_engine(user_id)
    except Exception as e:
        raise core._server_error(e, "Engine build failed")
    # Calibration provenance is a CONTINUUM now (smooth cold-start shrinkage), so
    # the flag reports three states and carries the actual own-fit weight: the seed
    # (and any tenant whose ramp has effectively converged) is "own", a tenant below
    # OWN_FIT_FLOOR rides the prior whole ("borrowed_seed"), everyone between is
    # "blended". blend_weight is the fraction of their OWN fit.
    if core._uid(user_id) == core.SEED_USER_ID:
        blend_weight = 1.0
    else:
        blend_weight = core._own_fit_weight(len(books))
    model_source = ("own" if blend_weight >= 0.995
                    else "borrowed_seed" if blend_weight <= 0.0
                    else "blended")
    return ep.build_engine_parameters(
        books, gw, gcw, r2, resid_sd, residuals=core._RESIDUALS,
        cold_term=core._get_cold_term(user_id, user_md.get("word_count_pref"),
                                 user_md.get("fav_authors"),
                                 user_md.get("fav_genres"),
                                 user_md.get(core.STAR_GENRE_OFFSETS_KEY)),
        model_source=model_source,
        min_own_fit=core.MIN_OWN_FIT,
        blend_weight=round(float(blend_weight), 4),
        anchors=sa.load_anchors(user_id),
    )


# ─────────────────────────────────────────────────────────────────────────────
# INFLUENCE SPLIT — how much of a prediction is the reviews vs the reader's taste
# ─────────────────────────────────────────────────────────────────────────────
# influence_split re-runs the served predict path layer by layer over a sample of
# the reader's unread predictions (~7s of CPU for 150 books). Too slow for a
# request, so it is cached per tenant, stale-while-revalidate, and computed on its
# own single worker so it never queues behind (or delays) a cold-start refit. The
# key tracks every input: the tenant's and the seed's engine epochs (library and
# weights), the research-cache mtime, the unread-prediction set, and the anchors.
_influence_cache = core._LRUCache(core._TENANT_CACHE_MAX)        # uid -> (key, payload|None)
_influence_running: set = set()
_influence_mu = threading.Lock()
_influence_executor = _ThreadPoolExecutor(max_workers=1, thread_name_prefix="influence")


def _influence_targets(uid):
    con = db_backend.connect(db_write.DB, readonly=True)
    try:
        return [tuple(r) for r in con.execute(
            "SELECT title, author, genre, words FROM recommendations "
            "WHERE done=0 AND user_id=? ORDER BY id", (uid,)).fetchall()]
    finally:
        con.close()


def _influence_key(uid, targets, anchors):
    return (core._engine_epoch.get(uid, 0), core._engine_epoch.get(core.SEED_USER_ID, 0),
            core._research_cache_mtime(), hash(tuple(targets)),
            json.dumps(anchors, sort_keys=True, default=str))


def _with_durable(file_cache, cache_name, titles):
    """The file cache plus durable-store entries for titles it lacks (one query)."""
    import research_layer as _rl
    missing = [t for t in titles if _rl.cache_lookup(file_cache, t) is None]
    if not missing:
        return file_cache
    found = db_write.get_research_cache_many(
        cache_name, [_rl.normalize_title(t) for t in missing])
    if not found:
        return file_cache
    merged = dict(file_cache)
    for t in missing:
        e = found.get(_rl.normalize_title(t))
        if e is not None:
            merged[t] = e
    return merged


def _compute_influence(uid, key, targets, cold_term, anchors):
    try:
        import influence_split as isp
        books_e, gw, gcw = core._get_engine(uid)[:3]
        corr_pool = core._correction_pool(uid, books_e)
        pairs, corr_models = core._corr_statics(uid, corr_pool)
        if pairs is None:
            raise RuntimeError("correction statics unavailable")
        titles = [t[0] for t in targets]
        mem = _with_durable(core._rp.load_cache(), core._rp.CACHE, titles)
        web_name = "web_grounded_cache.json"
        web = _with_durable(core._rp.load_cache(web_name), web_name, titles)
        grounded = (core._hybrid.grounded_components()
                    if core._hybrid is not None and core._hybrid.HYBRID_SOURCING_DEFAULT else set())
        payload = isp.build_influence_split(
            targets, corr_pool, books_e, gw, gcw, mem, web, corr_models, pairs,
            cold_term, grounded, remap=lambda s: sa.remap_scores(s, anchors))
        _influence_cache[uid] = (key, payload)
    except Exception:
        logging.getLogger(__name__).warning(
            "influence split failed for a tenant", exc_info=True)
    finally:
        with _influence_mu:
            _influence_running.discard(uid)


@router.get("/api/influence-split")
def get_influence_split(user_id: str = Depends(auth.get_current_user_id),
                        user_md: dict = Depends(auth.get_current_user_metadata)):
    """How much of the reader's predictions comes from what reviews say vs their own
    taste (influence_split.py). Tenant-scoped, read-only, zero-API (cache-only).

    Returns {"status": "ready", "split": payload|null} — null when too few cached
    predictions to measure — or {"status": "computing"} while the first measurement
    for this reader runs in the background (the page polls). A stale value is served
    while a fresh one is computed. The static export computes synchronously."""
    if core._rp is None:
        raise HTTPException(status_code=503, detail="Research engine unavailable.")
    uid = core._uid(user_id)
    try:
        targets = _influence_targets(uid)
        anchors = sa.load_anchors(uid)
    except Exception as e:
        raise core._server_error(e, "Could not read predictions")
    key = _influence_key(uid, targets, anchors)
    hit = _influence_cache.get(uid)
    if hit is not None and hit[0] == key:
        return {"status": "ready", "split": hit[1]}
    cold_term = core._get_cold_term(uid, user_md.get("word_count_pref"),
                               user_md.get("fav_authors"), user_md.get("fav_genres"),
                               user_md.get(core.STAR_GENRE_OFFSETS_KEY))
    if os.environ.get("LEDGER_STATIC_EXPORT") == "1":
        _compute_influence(uid, key, targets, cold_term, anchors)
        hit = _influence_cache.get(uid)
        return {"status": "ready", "split": hit[1] if hit else None}
    with _influence_mu:
        start = uid not in _influence_running
        if start:
            _influence_running.add(uid)
    if start:
        try:
            _influence_executor.submit(_compute_influence, uid, key, targets,
                                       cold_term, anchors)
        except Exception:
            with _influence_mu:
                _influence_running.discard(uid)
    if hit is not None:
        return {"status": "ready", "split": hit[1]}
    return {"status": "computing"}


@router.get("/api/delta-log")
def get_delta_log(user_id: str = Depends(auth.get_current_user_id)):
    """Prediction-vs-actual deltas for genuinely-read books, in reading order
    (most-recently-read first → least-recently-read last, by read_seq).

    Shows one row per book the tenant has actually FINISHED
    (`books.status='finished'`), excluding `repredict_on_add` audit rows (whose
    "actual" is a re-prediction, not a rating) and collapsing duplicate history
    rows to the most authoritative one. See delta_log_view.visible_rows. The
    displayed `pred_*` is the frozen value stored at log time — never recomputed
    here, so it does not move when the engine is retrained or reweighted."""
    COMPS = db_write.FICTION_COMPONENTS

    def _col(c: str) -> str:
        return c.replace(" ", "_").replace("-", "_")

    pred_cols = [f'"pred_{_col(c)}" as "pred_{_col(c)}"' for c in COMPS]
    act_cols  = [f'"act_{_col(c)}"  as "act_{_col(c)}"'  for c in COMPS]
    d_cols    = [f'"d_{_col(c)}"    as "d_{_col(c)}"'    for c in COMPS]
    # `n_author` (the same-author analog count frozen at forecast time) keys the
    # served conformal band below; it is stripped before the response. The stored
    # ci_low/ci_high are the retired ±1.645·resid_sd fit band — never served.
    base_cols = ["id", "title", "logged_at", "pred_wa", "act_wa", "d_wa", "pred_author", "n_author"]
    # `tag` is fetched only to classify rows (genuine vs re-prediction audit, and
    # backfill vs retro_sweep for dedup); it is stripped before the response.
    sel = ", ".join(base_cols + pred_cols + act_cols + d_cols + ["tag"])
    con = db_backend.connect(db_write.DB, readonly=True)
    rows = con.execute(
        f"SELECT {sel} FROM delta_log WHERE user_id=? ORDER BY id DESC",
        (user_id,)
    ).fetchall()
    # Authoritative "genuinely finished and rated" set for this tenant, plus each
    # book's read_seq (reading-order rank; higher = more recent) so the page can
    # order most-recently-read → least, and its (year_read, read_month) for the
    # "read Mon Year" label. The Delta Log is a historical accuracy record, so
    # eligibility keys off the explicit read state — not merely "an act_* value
    # exists" (repredict/backfill rows carry those too).
    finished = set()
    read_order: dict = {}     # key -> encoded reading rank (sorts the page)
    read_when: dict = {}      # key -> (year_read, read_month) (labels the card)
    for (t, yr, mo, seq) in con.execute(
        "SELECT title, year_read, read_month, read_seq FROM books "
        "WHERE user_id=? AND status=?",
        (user_id, "finished")
    ).fetchall():
        key = (t or "").strip().lower()
        finished.add(key)
        read_when[key] = (yr, mo)
        # Rank = (YYYYMM) · 1e6 + read_seq, encoded into one descending-sortable
        # int: order by (year, month) first — so a back-dated add lands in ITS
        # month, not just at the top — then read_seq breaks same-month ties (and
        # is the add order). Books with a read_seq but no month still sort by year.
        if yr is not None:
            read_order[key] = (int(yr) * 100 + (int(mo) if mo else 0)) * 1_000_000 \
                + (int(seq) if seq else 0)
    con.close()

    col_names = (
        base_cols
        + [f"pred_{_col(c)}" for c in COMPS]
        + [f"act_{_col(c)}"  for c in COMPS]
        + [f"d_{_col(c)}"    for c in COMPS]
        + ["tag"]
    )

    entries = [dict(zip(col_names, r)) for r in rows]
    # Requirement 1 (only genuinely-read books, never a re-prediction audit row)
    # + dedup to one authoritative row per book, ordered oldest-read → newest via
    # read_order. Pure, unit-tested: delta_log_view.
    entries = delta_log_view.visible_rows(
        entries, finished, db_write.DELTA_BACKFILL_MARKER, read_order=read_order)
    for e in entries:
        e["forecast_source"] = delta_log_view.forecast_source(e, db_write.DELTA_BACKFILL_MARKER)
        e.pop("tag", None)   # internal classifier; not part of the response
        # Read date labels the card ("read Mon Year"); logged_at is the forecast
        # capture time, which for backfilled rows is a bulk marker, not the read day.
        yr, mo = read_when.get((e.get("title") or "").strip().lower(), (None, None))
        e["read_year"] = yr
        e["read_month"] = mo
        # The served interval: the conformal 80% band, through the same
        # intervals.interval_for lookup Predict and the Track Record use. Omitted
        # (never invented) when no residual table loads or the row has no n_author.
        n_author = e.pop("n_author", None)
        iv = (_intervals.interval_for(core._RESIDUALS, n_author)
              if n_author is not None and e.get("pred_wa") is not None else None)
        if iv is not None:
            e["wa_low"] = round(float(e["pred_wa"]) - iv["half_width"], 4)
            e["wa_high"] = round(float(e["pred_wa"]) + iv["half_width"], 4)

    # Per-component mean delta across the shown (genuine, deduped) entries
    drift: dict = {}
    for c in COMPS:
        vals = [e[f"d_{_col(c)}"] for e in entries if e.get(f"d_{_col(c)}") is not None]
        drift[c] = round(sum(vals) / len(vals), 4) if vals else None

    return {
        "entries": entries,
        "components": COMPS,
        "drift": drift,
    }
