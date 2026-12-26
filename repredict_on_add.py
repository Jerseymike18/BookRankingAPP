"""
repredict_on_add.py
===================
Automatic, scoped re-prediction of unread books when a just-finished book
establishes or shifts the baseline their prediction leans on.

MOTIVATING CASE
  You read *A Game of Thrones* and add it. GRRM now has his first real data
  point, so the author-correction layer for his other four ASOIAF books (still
  in Recommendations) moves from n=0 to n=1. This module re-predicts exactly
  those affected books — in place — using the SAME engine path as a fresh
  prediction, and logs the old→new move to delta_log.

WHAT THIS IS (and is NOT)
  - It is an auto-triggered, SCOPED version of retro_repredict_recs.py. Same
    prediction path (research_book -> hybrid grounded overrides -> the validated
    author_genre correction), same in-place write (db_write.update_recommendation
    _scores), same clamp. No engine math is reimplemented here.
  - It is NOT a new source of truth and adds NO schema. The affected set is
    derived entirely from columns already on every recommendation row (author,
    genre) — this engine has no curated per-book analog list; "analogs" ARE the
    same-author and same-genre statistical pools (reresearch_and_measure.correct
    _book), so author ∪ gated-genre fully covers the brief's affected set.

AFFECTED SET (priority order)
  1. Same AUTHOR as the finished book — always.
  2. Same GENRE — only if the genre-tier baseline moved by more than a noise
     floor (GENRE_REPREDICT_GATE_CAP). With the researched path's K_GENRE=6 one
     new point among dozens barely moves the genre layer, so this gate normally
     suppresses genre-peers and only fires for thin genres.

THE CACHE DEPENDENCY (important)
  The researched author-correction only sees a book if it is in the research
  cache: reresearch_and_measure.build_pairs SKIPS any rated book with no cached
  LLM vector. So for the finished book to actually move its author's cohort, it
  must have a cached LLM vector. If it was read without ever being predicted,
  this module (when research_trigger=True) runs one grounded research call to
  put its vector in the cache BEFORE re-predicting the cohort — otherwise the
  author layer would still see n=0 and the cohort would not move.

ORDERING (must hold)
  The caller fires this AFTER the finished book is committed to the DB and the
  engine is invalidated, so build_pairs / the library already reflect n=1.

SAFETY
  - Reads recommendations by direct SELECT (reads are unrestricted); every WRITE
    goes through db_write (update_recommendation_scores + log_delta) — no direct
    write SQL, no new write functions.
  - dry_run=True computes and reports without writing or logging (used to preview
    the gate + movers before churning anything).
  - Fully injectable (get_engine / cache / web) so it is testable with no network
    and against a throwaway DB copy.

RUN (manual dry-run preview)
  python3 repredict_on_add.py "A Game of Thrones" --dry-run
"""

import argparse
import os
import sqlite3
import db_backend
import threading
from collections import OrderedDict

import numpy as np
import pandas as pd

import db_write
import research_predict as rp
import reresearch_and_measure as rm
import hybrid_researcher as hybrid
import score_anchors as sa
import spend_cap

LIVE = rp.LIVE  # canonical 14 components, reference order

# ---------------------------------------------------------------------------
# Genre gate. Re-predict same-genre peers only when the genre-tier baseline
# actually moved. The threshold is min(cap, ½ · median conformal half-width):
# the cap is the operative floor (the conformal half-widths are ~1–2 WA points,
# so ½ of them is ~0.5–1.0, far above the cap — the cap wins in practice, which
# is the intended behaviour: a sub-0.05-WA genre nudge is noise, not a reason to
# churn dozens of rows). Named constant so the dial is one line.
# ---------------------------------------------------------------------------
GENRE_REPREDICT_GATE_CAP = 0.05
RESIDUALS_PATH = os.path.join("calibration", "residuals.json")

# Safety cap on how many SAME-GENRE peers one add may re-predict. Author-peers are
# never capped (they are the primary signal). When the gate fires on a thin genre
# the peer set can be large; we re-predict the ones a genre-baseline shift moves
# MOST (peers whose own author has the least rated support, so their author layer
# is weak and the genre layer dominates) and report the overflow as
# `capped_genre_peers` — bounded churn, never a silent truncation.
MAX_GENRE_PEERS_PER_ADD = 25

# A reader whose library is still too small to calibrate predictions is predicted from
# a borrowed one plus their own level (research_predict.own_level). Each book they add
# moves that level, and with it EVERY saved prediction, not just the book's peers. One
# add looks at this many of the others, taking turns, and rewrites those that moved.
LEVEL_PEERS_PER_ADD = 80
LEVEL_MIN_MOVE = 0.05

# A changed rating (on_book_added with prior_scores) moves the same cohort by much less
# than a new book, and readers re-rate often. A saved prediction that lands within half a
# hundredth of where it was shows the same score, so it is left alone: no write and no
# audit row.
RATING_MIN_MOVE = 0.005


# ---------------------------------------------------------------------------
# Recent-report store. on-add re-prediction runs in the background (the add-book
# request returns immediately), so the finished report is stashed here under a
# token the caller polls for. Thread-safe; bounded ring buffer.
# ---------------------------------------------------------------------------
_REPORTS = OrderedDict()
_REPORTS_LOCK = threading.Lock()
_REPORTS_MAX = 64


def record_report(token, report):
    """Stash a finished report under `token` for later retrieval (evicting the
    oldest beyond _REPORTS_MAX)."""
    with _REPORTS_LOCK:
        _REPORTS[token] = report
        while len(_REPORTS) > _REPORTS_MAX:
            _REPORTS.popitem(last=False)


def get_report(token):
    """Return the stashed report for `token`, or None if not ready yet."""
    with _REPORTS_LOCK:
        return _REPORTS.get(token)


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------
def _clamp(v):
    """Clamp a corrected score to the defined 0–10 range (the author_genre
    correction can extrapolate a hair past 10 for a near-max book; the validated
    writer rejects out-of-range, so clamp preserves the score). Mirrors
    retro_repredict_recs."""
    return min(10.0, max(0.0, float(v)))


def _fully_cached(cache, title):
    """True iff `title` has a complete cached LLM vector (all 14 components) —
    the exact condition build_pairs requires to admit a book to the correction
    pool."""
    e = cache.get(title) if isinstance(cache, dict) else None
    return (isinstance(e, dict) and isinstance(e.get("scores"), dict)
            and all(c in e["scores"] for c in LIVE))


def _author_pool_n(books, cache, author, exclude_title=None):
    """Count the author's books that are actually IN the correction pool
    (build_pairs — i.e. rated AND cached). This is the n the author-correction
    layer sees, not merely the DB row count."""
    try:
        b = books if exclude_title is None else books[books["Book"] != exclude_title]
        df = rm.build_pairs(b, cache)
        if df.empty:
            return 0
        return int((df["Author"] == author).sum())
    except Exception:
        return 0


def _genre_gate_threshold(resid_sd):
    """min(cap, ½ · median conformal half-width). Falls back to the engine's own
    global half-width (1.645·resid_sd) if the residual table is absent, and to
    the bare cap if neither is available. In practice this resolves to the cap."""
    hw = None
    try:
        import intervals
        tbl = intervals.load_residuals(RESIDUALS_PATH)
        if tbl:
            widths = [b.get("half_width") for b in (tbl.get("buckets") or {}).values()
                      if isinstance(b, dict) and b.get("half_width") is not None]
            if widths:
                hw = float(np.median([float(w) for w in widths]))
    except Exception:
        hw = None
    if hw is None:
        try:
            hw = 1.645 * float(resid_sd)
        except (TypeError, ValueError):
            hw = None
    return min(GENRE_REPREDICT_GATE_CAP, 0.5 * hw) if hw is not None else GENRE_REPREDICT_GATE_CAP


def _genre_baseline_wa(df, probe_llm, genre, gw, gcw):
    """Corrected WA of a fixed probe vector through the PURE genre layer
    (reresearch_and_measure.correct_book method 'genre_reg') on a given training
    pool `df`. Uses the real engine function — no math is reimplemented."""
    row = {"Book": "__genre_probe__", "Genre": genre, "Author": "__no_author__"}
    for c in LIVE:
        row["llm_" + c] = float(probe_llm[c])
    df2 = pd.concat([df, pd.DataFrame([row])], ignore_index=True)
    corrected = rm.correct_book(df2, len(df2) - 1, "genre_reg")
    return rp._wa_from_components(corrected, genre, gw, gcw)


def _with_scores(books, title, scores):
    """A copy of the library with one book's component scores put back to `scores`."""
    out = books.copy()
    for c, v in scores.items():
        if v is not None and c in out.columns:
            out[c] = out[c].astype(float).mask(out["Book"] == title, float(v))
    return out


def _genre_baseline_shift(books, cache, gw, gcw, genre, trigger_title, pairs=None,
                          prior_scores=None):
    """How much the genre-tier baseline moved when the trigger entered the pool, or, with
    `prior_scores`, when its rating changed from those scores to today's.

    Measured faithfully: the genre-layer corrected WA of a FIXED probe vector
    (the genre pool's mean LLM vector, global-mean fallback), computed with the
    library WITHOUT vs WITH the trigger. Holding the probe fixed isolates the
    baseline shift from probe drift. Returns (|Δ|, wa_pre, wa_post); (0, None,
    None) if it cannot be computed (→ conservatively don't fire the gate).
    `pairs` (latency only): a precomputed rm.build_pairs(books, cache) frame for
    the same inputs — the WITH-trigger side; the WITHOUT side is still built here."""
    try:
        df_post = pairs if pairs is not None else rm.build_pairs(books, cache)
        if df_post.empty:
            return 0.0, None, None
        gp = df_post[df_post["Genre"] == genre]
        src = gp if len(gp) else df_post
        probe_llm = {c: float(src["llm_" + c].mean()) for c in LIVE}
        if any(np.isnan(v) for v in probe_llm.values()):
            return 0.0, None, None
        wa_post = _genre_baseline_wa(df_post, probe_llm, genre, gw, gcw)
        before = (books[books["Book"] != trigger_title] if prior_scores is None
                  else _with_scores(books, trigger_title, prior_scores))
        df_pre = rm.build_pairs(before, cache)
        wa_pre = _genre_baseline_wa(df_pre, probe_llm, genre, gw, gcw)
        return abs(wa_post - wa_pre), wa_pre, wa_post
    except Exception:
        return 0.0, None, None


def _recs_by(con, column, value, exclude_title, user_id):
    """Active (done=0) recommendations matching author/genre, excluding the
    trigger title itself (it may still have a done=0 rec row after being read).
    Tenant-scoped: only the caller's own recommendations are ever re-predicted."""
    cols = ", ".join(f'"{c}"' for c in db_write.FICTION_COMPONENTS)
    rows = con.execute(
        f"SELECT id, title, author, genre, words, {cols} FROM recommendations "
        f"WHERE COALESCE(done,0)=0 AND {column}=? "
        f"AND LOWER(title)<>LOWER(?) AND user_id=? ORDER BY id",
        (value, exclude_title, user_id),
    ).fetchall()
    return [dict(r) for r in rows]


def _recs_all(con, exclude_title, user_id):
    """EVERY active (done=0) recommendation for the tenant (the --full sweep),
    excluding the trigger title. Same shape and tenant scoping as _recs_by."""
    cols = ", ".join(f'"{c}"' for c in db_write.FICTION_COMPONENTS)
    rows = con.execute(
        f"SELECT id, title, author, genre, words, {cols} FROM recommendations "
        f"WHERE COALESCE(done,0)=0 AND LOWER(title)<>LOWER(?) AND user_id=? "
        f"ORDER BY id",
        (exclude_title, user_id),
    ).fetchall()
    return [dict(r) for r in rows]


def _raw_scores_for(title, author, genre, cache, web, web_cache_only, allow_research):
    """Reconstruct a book's raw (pre-correction) component vector exactly as the
    live predict path would: cached LLM scores (or one research call if allowed),
    then policy grounded-overrides when the web layer is available. Returns
    (scores, conf, source) or (None, None, reason) when it must be skipped.

    web_cache_only bounds latency on the on-add path: a grounded override is only
    applied when the book is ALREADY web-cached, so no fresh web call is made
    inside the request. allow_research is False for cohort peers (they should be
    cached; an uncached peer is skipped, not researched synchronously)."""
    if _fully_cached(cache, title):
        e = cache[title]
        try:
            e = rp.work_entry(rp.CACHE, title, author, e)
        except rp.AuthorConflict:
            return None, None, "author-conflict"
        mem = {c: float(e["scores"][c]) for c in LIVE}
        conf = e.get("conf", "cache")
    elif allow_research:
        try:
            client = rp.get_client()
            # shared_genre: the cache is every reader's, so a private genre name
            # never goes into it.
            sc, conf, *_ = rp.research_book(title, author, db_write.shared_genre(genre), client, cache)
            mem = {c: float(sc[c]) for c in LIVE if c in sc}
            if len(mem) != len(LIVE):
                return None, None, "research-incomplete"
        except spend_cap.SpendCapReached:
            raise
        except Exception as exc:
            return None, None, f"research-failed: {exc}"
    else:
        return None, None, "uncached"

    if web is not None:
        web_ok = True
        if web_cache_only:
            we = getattr(web, "cache", {}).get(title)
            web_ok = (isinstance(we, dict)
                      and all(c in (we.get("scores") or {}) for c in LIVE))
        if web_ok:
            try:
                return hybrid.apply_grounded_overrides(title, author, genre, mem, web=web), conf, "hybrid"
            except spend_cap.SpendCapReached:
                raise    # never settle for (and store) memory scores over reviewed ones
            except Exception:
                pass
    return dict(mem), conf, "memory"


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------
def on_book_added(trigger_title, trigger_author, trigger_genre, trigger_scores=None,
                  *, get_engine, cache=None, web="auto", corr_models="auto",
                  research_trigger=True, web_cache_only=True, dry_run=False,
                  verbose=True, user_id=None, full=False, cold_term=None,
                  small_library=None, prior_scores=None):
    """Re-predict the unread cohort whose baseline the finished book just moved.

    Call AFTER the finished book is committed and the engine invalidated, so the
    library and correction pool already reflect n=1.

    get_engine  : callable -> the predict_engine 8-tuple (backend passes
                  _get_engine; tests pass a temp-DB engine).
    cache       : research cache dict (default rp.load_cache()).
    web         : grounded researcher, None to skip overrides, or "auto".
    research_trigger : if the finished book is uncached, research it first so the
                  author correction actually incorporates the new data point.
    web_cache_only   : never make a fresh web call inside this pass (see helper).
    dry_run     : compute + report only; write nothing, log nothing.
    user_id     : tenant whose recommendations are re-predicted + written
                  (None -> DEFAULT_USER_ID, so the CLI/single-user path is
                  unchanged). The engine passed via get_engine must be built for
                  this same tenant.
    full        : re-predict EVERY active recommendation for the tenant instead
                  of the scoped author ∪ gated-genre cohort (the old whole-table
                  sweep, e.g. retro_repredict_recs). No gate suppression, no
                  genre-peer cap; the gate is still computed for the report.
                  Same per-book prediction path either way.
    cold_term   : the reader's cold-start term. Passed into correct_and_predict so
                  the rewritten components carry it (folded in — the stored WA is
                  their roll-up); None leaves it off, as before.
    small_library : callable -> (correction pool, cold term), for a reader predicted from
                  a borrowed library. Called after the finished book is researched, so
                  both include it. Ranks and counts stay on get_engine()'s own books.
    prior_scores : the scores a book already in the library had before its rating was
                  changed. Same cohort, but the genre gate measures old rating against
                  new, and a prediction that moves less than RATING_MIN_MOVE is left as
                  it is. None = the book was just added.

    Returns a JSON-serializable report dict (or None if the feature is inert).
    Never raises — callers keep add-book non-fatal.
    """
    user_id = user_id or db_backend.DEFAULT_USER_ID
    try:
        engine = get_engine()
        books, gw, gcw, coeffs, r2, resid_sd, ginfo, upstream = engine
        own = books          # ranks and "books by this author" are the reader's own;
                             # `books` below is what the correction trains on
        anchors = sa.load_anchors(user_id)   # this tenant's rating scale (see step 4)
        if cache is None:
            cache = rp.load_cache()
        if web == "auto":
            try:
                web = hybrid._shared_web()
            except Exception:
                web = None

        # --- 1) Ensure the finished book is in the correction pool ------------
        n_after_incl = _author_pool_n(own, cache, trigger_author)
        trigger_cached = _fully_cached(cache, trigger_title)
        researched_now = False
        if not trigger_cached and research_trigger and not dry_run:
            try:
                client = rp.get_client()
                rp.research_book(trigger_title, trigger_author,
                                 db_write.shared_genre(trigger_genre), client, cache)
                rp.save_cache(cache)
                trigger_cached = _fully_cached(cache, trigger_title)
                researched_now = trigger_cached
                n_after_incl = _author_pool_n(own, cache, trigger_author)
            except Exception:
                pass
        # The author n the cohort's correction now sees, and what it saw before
        # this book entered (the only pool change is the trigger itself).
        n_author_after = n_after_incl
        n_author_before = n_after_incl - (1 if trigger_cached and prior_scores is None else 0)
        author_is_new = trigger_cached and n_author_before == 0 and n_author_after >= 1

        if small_library is not None:
            books, cold_term = small_library()

        # Per-pass statics (latency only): the correction-training pairs table is
        # identical for every book in this pass, so build it ONCE — after the
        # trigger research above, so it already holds the trigger's vector.
        # Falls back to None → each consumer rebuilds per call, as before.
        try:
            pairs = rm.build_pairs(books, cache)
        except Exception:
            pairs = None

        # corr_models reflect the (possibly newly-cached) trigger, as a fresh
        # prediction today would build them.
        if corr_models == "auto":
            try:
                corr_models = rp.build_corr_models(books, cache, pairs=pairs)
            except Exception:
                corr_models = None

        # --- 2) Genre gate ---------------------------------------------------
        gate = _genre_gate_threshold(resid_sd)
        shift, wa_pre, wa_post = _genre_baseline_shift(
            books, cache, gw, gcw, trigger_genre, trigger_title, pairs=pairs,
            prior_scores=prior_scores)
        gate_fires = shift > gate

        # --- 3) Affected set (author ∪ gated genre; --full = every rec) ------
        con = db_backend.connect(db_write.DB)
        con.row_factory = sqlite3.Row
        try:
            if full:
                all_recs = _recs_all(con, trigger_title, user_id)
            author_peers = _recs_by(con, "author", trigger_author, trigger_title, user_id)
            genre_peers = _recs_by(con, "genre", trigger_genre, trigger_title, user_id)
        finally:
            con.close()
        author_titles = {r["title"] for r in author_peers}
        for r in author_peers:
            r["_reason"] = "author"
        genre_only = [r for r in genre_peers if r["title"] not in author_titles]
        affected = list(author_peers)
        suppressed_genre_peers = []
        capped_genre_peers = []
        if full:
            genre_titles = {r["title"] for r in genre_peers}
            for r in all_recs:
                if r["title"] in author_titles:
                    r["_reason"] = "author"
                elif r["title"] in genre_titles:
                    r["_reason"] = "genre"
                else:
                    r["_reason"] = "full"
            affected = all_recs
        elif gate_fires:
            # Re-predict the genre-peers a genre shift moves most first (weakest
            # own-author support), cap the rest to bound on-add churn.
            def _author_support(a):
                try:
                    return int((own["Author"] == a).sum())
                except Exception:
                    return 0
            genre_only.sort(key=lambda r: _author_support(r["author"]))
            keep, overflow = genre_only[:MAX_GENRE_PEERS_PER_ADD], genre_only[MAX_GENRE_PEERS_PER_ADD:]
            for r in keep:
                r["_reason"] = "genre"
            affected += keep
            capped_genre_peers = [r["title"] for r in overflow]
        else:
            suppressed_genre_peers = [r["title"] for r in genre_only]

        # --- 4) Re-predict, log delta (old→new), overwrite in place ----------
        skipped = []

        def refresh(r, min_move=0.0):
            """Re-predict one saved row; its report entry, or None when it was skipped
            or moved less than `min_move`."""
            title = r["title"]
            old = {c: r[c] for c in db_write.FICTION_COMPONENTS}
            old_complete = all(v is not None for v in old.values())
            try:
                old_wa = rp._wa_from_components(old, r["genre"], gw, gcw) if old_complete else None
            except Exception:
                old_wa = None

            raw, conf, src = _raw_scores_for(
                title, r["author"], r["genre"], cache, web,
                web_cache_only=web_cache_only, allow_research=False)
            if raw is None:
                skipped.append({"title": title, "reason": src})
                return None
            # This tenant's prose→number scale, applied to the raw research
            # vector before the correction — the same step the served predict
            # path takes, so an auto re-prediction lands where a manual one would.
            raw = sa.remap_scores(raw, anchors)

            res = rp.correct_and_predict(
                title, r["author"], r["genre"], raw, conf, resid_sd,
                books, gw, gcw, cache, corr_models=corr_models, pairs=pairs,
                words=r.get("words"), series_number=r.get("series_number"),
                cold_term=cold_term, rank_pool=own if cold_term is not None else None)
            new = {c: _clamp(v) for c, v in res["scores"].items()}
            new_wa = rp._wa_from_components(new, r["genre"], gw, gcw)
            if old_wa is not None and abs(new_wa - old_wa) < min_move:
                return None

            old_rank = int((own["WA"] > old_wa).sum() + 1) if old_wa is not None else None
            new_rank = int((own["WA"] > new_wa).sum() + 1)
            drivers = sorted(
                ((c, (new.get(c) or 0) - (old.get(c) or 0)) for c in db_write.FICTION_COMPONENTS),
                key=lambda x: abs(x[1]), reverse=True)[:3]

            if not dry_run:
                # Log the revision BEFORE overwriting the visible row. Tagged so
                # these old→new revision rows are never confused with genuine
                # predicted-vs-actual deltas (precedent: retro_sweep_v1_shrunk).
                # act_* here means "new prediction", so d_wa = new − old = mover.
                if old_wa is not None:
                    meta = {
                        "tag": f"baseline_repredict:{trigger_title}",
                        "pred_genre": r["genre"], "pred_author": r["author"],
                        "n_author": res.get("n_author"), "n_genre": res.get("n_genre"),
                        "analog_src": ("author" if (res.get("n_author") or 0) > 0
                                       else "genre" if (res.get("n_genre") or 0) > 0 else "global"),
                        "corr_method": ("corr_smooth+author_genre" if corr_models else "author_genre"),
                    }
                    db_write.log_delta(title, old, old_wa, new, new_wa,
                                       pred_model=db_write.RESEARCH_MODEL, meta=meta,
                                       user_id=user_id)
                db_write.update_recommendation_scores(title, new, user_id=user_id)

            return {
                "title": title, "reason": r["_reason"], "source": src,
                "old_wa": round(old_wa, 4) if old_wa is not None else None,
                "new_wa": round(new_wa, 4),
                "d_wa": round(new_wa - old_wa, 4) if old_wa is not None else None,
                "old_rank": old_rank, "new_rank": new_rank,
                "d_rank": (new_rank - old_rank) if old_rank is not None else None,
                "drivers": [{"component": c, "delta": round(d, 2)} for c, d in drivers],
            }

        min_move = 0.0 if prior_scores is None else RATING_MIN_MOVE
        rows = [x for x in (refresh(r, min_move) for r in affected) if x]

        # --- 5) A small library's own level moved: refresh the other predictions -----
        level = None
        if small_library is not None and not full:
            done = {r["title"] for r in affected}
            con = db_backend.connect(db_write.DB)
            con.row_factory = sqlite3.Row
            try:
                others = [r for r in _recs_all(con, trigger_title, user_id) if r["title"] not in done]
            finally:
                con.close()
            start = (max(0, len(own) - 1) * LEVEL_PEERS_PER_ADD) % max(1, len(others))
            turn = (others[start:] + others[:start])[:LEVEL_PEERS_PER_ADD]
            for r in turn:
                r["_reason"] = "level"
            moved = [x for x in (refresh(r, LEVEL_MIN_MOVE) for r in turn) if x]
            moves = [x["d_wa"] for x in moved if x["d_wa"] is not None]
            level = {"checked": len(turn), "updated": len(moved),
                     "deferred": len(others) - len(turn),
                     "mean_d_wa": round(float(np.mean(moves)), 4) if moves else None}

        deltas = [r["d_wa"] for r in rows if r["d_wa"] is not None]
        report = {
            "trigger": {
                "title": trigger_title, "author": trigger_author, "genre": trigger_genre,
                "author_is_new": author_is_new,
                "n_author_before": n_author_before, "n_author_after": n_author_after,
                "trigger_cached": trigger_cached, "researched_now": researched_now,
                "event": "added" if prior_scores is None else "rerated",
            },
            "genre_gate": {
                "shift": round(shift, 4), "gate": round(gate, 4), "fired": gate_fires,
                "wa_pre": round(wa_pre, 4) if wa_pre is not None else None,
                "wa_post": round(wa_post, 4) if wa_post is not None else None,
            },
            "affected": rows,
            "suppressed_genre_peers": suppressed_genre_peers,
            "capped_genre_peers": capped_genre_peers,
            "cohort_mean_d_wa": round(float(np.mean(deltas)), 4) if deltas else None,
            "level": level,
            "written": 0 if dry_run else len(rows) + (level or {}).get("updated", 0),
            "skipped": skipped,
            "dry_run": dry_run,
            "full": full,
        }
        if verbose:
            _print_report(report)
        return report
    except Exception as exc:
        if verbose:
            print(f"  (repredict-on-add skipped: {exc})")
        return None


# ---------------------------------------------------------------------------
# SINGLE-BOOK CORE — the one place a saved recommendation is re-predicted.
# ---------------------------------------------------------------------------
# Both single-book paths below (after-save background grounding, and the
# on-demand `repredict_one`) run EXACTLY this, so they can never drift into
# predicting the same book two different ways. It computes; it never writes.
def _active_rec_row(title, user_id):
    """The tenant's most recent ACTIVE (done=0) recommendation row for `title`,
    as a plain dict, or None. Read-only, tenant-scoped, case-insensitive — a
    finished/deleted rec (or another tenant's identically-titled one) is never
    returned."""
    con = db_backend.connect(db_write.DB)
    con.row_factory = sqlite3.Row
    try:
        cols = ", ".join(f'"{c}"' for c in db_write.FICTION_COMPONENTS)
        row = con.execute(
            f"SELECT title, genre, author, words, series_number, {cols} "
            f"FROM recommendations "
            f"WHERE LOWER(title)=LOWER(?) AND COALESCE(done,0)=0 AND user_id=? "
            f"ORDER BY id DESC LIMIT 1",
            (title, user_id)).fetchone()
    finally:
        con.close()
    return dict(row) if row is not None else None


def _predict_rec(row, *, books, gw, gcw, resid_sd, cache, web, corr_models, pairs,
                 anchors, rank_pool=None, cold_term=None, allow_research=True,
                 web_cache_only=False):
    """Re-run the live single-book predict path for one recommendation `row` and
    return the old→new comparison. PURE — computes and returns; writes nothing.

    Same path a fresh prediction takes: cached-or-researched memory vector →
    policy grounded overrides → this tenant's prose→number anchors → correlation
    smoothing + the validated author+genre correction. No engine math here.

    `rank_pool` is the reader's OWN rated library, distinct from `books` (the
    possibly seed-borrowed correction pool) — a cold-start reader must never be
    ranked against the seed corpus.

    `cold_term` is the reader's cold-start term. It goes INTO correct_and_predict,
    which folds it into the new components (fold_into_components), so the row this
    rewrites carries it and both WAs below are plain roll-ups of stored components.
    Its gate uses `rank_pool` — the reader's OWN library — when given.

    Returns {"skipped": reason} when the book has no usable research vector."""
    title, author, genre = row["title"], row["author"], row["genre"]
    old = {c: row[c] for c in db_write.FICTION_COMPONENTS}
    old_complete = all(v is not None for v in old.values())

    n_cached = len(cache) if isinstance(cache, dict) else 0
    raw, conf, src = _raw_scores_for(title, author, genre, cache, web,
                                     web_cache_only=web_cache_only,
                                     allow_research=allow_research)
    if raw is None:
        return {"skipped": src}
    raw = sa.remap_scores(raw, anchors)
    # Persist ONLY a newly-researched memory vector. Rewriting an unchanged cache
    # would bump its mtime for nothing, and the backend keys its per-tenant
    # correction statics on that mtime — so a no-op save silently invalidates
    # every tenant's cached pairs/models and forces a rebuild.
    if isinstance(cache, dict) and len(cache) > n_cached:
        try:
            rp.save_cache(cache)
        except Exception:
            # Every new entry here was paid for with a live Anthropic call, so a
            # silent failure throws that money away and the next pass re-buys it.
            # Still non-fatal — the prediction itself is written either way.
            print(f"  (warning: research cache not saved — "
                  f"{len(cache) - n_cached} fresh entries will be re-fetched)")

    res = rp.correct_and_predict(
        title, author, genre, raw, conf, resid_sd, books, gw, gcw, cache,
        corr_models=corr_models, rank_pool=rank_pool, pairs=pairs,
        words=row.get("words"), series_number=row.get("series_number"),
        cold_term=cold_term)
    new = {c: _clamp(v) for c, v in res["scores"].items()}

    # Both WAs are roll-ups of components: the new ones carry the cold-start term
    # (folded in above), and the stored old ones already do.
    rank_frame = rank_pool if rank_pool is not None else books
    new_wa = rp._wa_from_components(new, genre, gw, gcw)
    old_wa = old_rank = None
    if old_complete:
        try:
            old_wa = rp._wa_from_components(old, genre, gw, gcw)
            old_rank = int((rank_frame["WA"] > old_wa).sum() + 1)
        except Exception:
            old_wa = old_rank = None

    changed = not (old_complete and all(
        abs(float(old[c]) - new[c]) < 1e-6 for c in db_write.FICTION_COMPONENTS))
    # Rank on the SAME frame as old_rank.
    try:
        new_rank = int((rank_frame["WA"] > new_wa).sum() + 1)
    except Exception:
        new_rank = res["rank"]
    return {
        "title": title, "author": author, "genre": genre,
        "old": old, "new": new, "changed": changed, "source": src,
        "old_wa": old_wa, "new_wa": new_wa,
        "old_rank": old_rank, "new_rank": new_rank, "total": res["total"],
        "n_author": res.get("n_author"), "n_genre": res.get("n_genre"),
    }


def _drivers(old, new, k=3, components=None):
    """The k components that moved most, largest |Δ| first (report only).
    `components` selects the schema — the 14 fiction components by default, or
    db_write.NONFICTION_COMPONENTS for the nonfiction track."""
    comps = components if components is not None else db_write.FICTION_COMPONENTS
    return [{"component": c, "delta": round(d, 2)} for c, d in sorted(
        ((c, (new.get(c) or 0) - (old.get(c) or 0)) for c in comps),
        key=lambda x: abs(x[1]), reverse=True)[:k]]


# ---------------------------------------------------------------------------
# GRANULAR RE-PREDICTION — one book, on demand, one at a time.
# ---------------------------------------------------------------------------
# `on_book_added` above is automatic and COHORT-scoped: finishing a book sweeps
# every unread peer whose baseline moved. This is its deliberate opposite — the
# reader points at ONE saved recommendation and asks "re-predict just this,
# against the library as it stands now." Nothing else in the TBR is touched.
#
# Why it moves a number even when nothing about the book changed: the prediction
# is the book's raw research vector run through a correction trained on the
# reader's rated library. That library grows and its weights/anchors change, so
# the same raw vector corrects to a different answer over time. A book saved
# fifty reads ago is still carrying the baseline of fifty reads ago until
# something re-predicts it.
#
# It runs the full live path (fresh web grounding for a book not yet grounded,
# cached where the caches are warm), so it also serves as the manual repair for a
# rec that was saved memory-only and never got its background grounding upgrade.
#
# Same discipline as everything else here: read-only engine, every write through
# db_write, tenant-scoped, dry-run supported, never raises.
def repredict_one(title, *, get_engine, cache=None, web="auto", corr_models="auto",
                  pairs=None, rank_pool=None, anchors=None, cold_term=None,
                  user_id=None, dry_run=False, verbose=False, write_lock=None):
    """Re-predict ONE saved recommendation in place and report the old→new move.

    Call with the rec already committed. `get_engine` yields the predict_engine
    8-tuple whose books frame is the CORRECTION pool for `user_id` (the backend
    passes its cached per-tenant engine + `_correction_pool`); `rank_pool` is the
    reader's own rated library for the reported rank. `pairs`/`corr_models` are
    the per-run statics; "auto" builds them here. `cold_term` is the reader's
    cold-start term — pass it so the reported WA matches what the read-queue and
    Predict page show for the same book (see `_predict_rec`); omitting it reports
    the raw correction output instead.

    `write_lock`, if given, is held ONLY around the db_write calls — never around
    the slow web_search — so a manual re-predict never blocks the background
    grounding executor for the duration of a web call.

    Writes through `db_write.update_recommendation_scores`, and logs the move to
    `delta_log` under a `baseline_repredict:manual:<title>` tag. That prefix is
    load-bearing: `delta_log_view` filters `baseline_repredict:*` out of the
    Delta Log, so these audit rows can never be mistaken for a genuine
    predicted-vs-actual delta once the reader finishes the book. The real delta
    is still captured at read time, and will read THIS prediction as the frozen
    forecast.

    Returns a JSON-serializable report dict, or None when it could not run (rec
    gone, engine failure). Never raises — a failed re-predict leaves the stored
    prediction exactly as it was.
    """
    user_id = user_id or db_backend.DEFAULT_USER_ID
    try:
        books, gw, gcw, coeffs, r2, resid_sd, ginfo, upstream = get_engine()
        row = _active_rec_row(title, user_id)
        if row is None:
            return None                    # not on this reader's TBR (any more)
        if cache is None:
            cache = rp.load_cache()
        if anchors is None:
            anchors = sa.load_anchors(user_id)
        if web == "auto":
            try:
                web = hybrid._shared_web()
            except Exception:
                web = None
        if corr_models == "auto":
            try:
                corr_models = rp.build_corr_models(books, cache, pairs=pairs)
            except Exception:
                corr_models = None

        # Full live path: research an uncached book, and make the deferred web
        # call rather than requiring the book to be web-cached already. This is
        # the one place that is deliberately allowed to be slow — the reader
        # asked for this single book by name and is waiting on it.
        out = _predict_rec(row, books=books, gw=gw, gcw=gcw, resid_sd=resid_sd,
                           cache=cache, web=web, corr_models=corr_models,
                           pairs=pairs, anchors=anchors, rank_pool=rank_pool,
                           cold_term=cold_term,
                           allow_research=True, web_cache_only=False)
        if "skipped" in out:
            report = {"title": row["title"], "author": row["author"],
                      "genre": row["genre"], "changed": False, "written": False,
                      "skipped": out["skipped"], "dry_run": dry_run}
            if verbose:
                print(f"  repredict '{title}': skipped ({out['skipped']})")
            return report

        old, new = out["old"], out["new"]
        old_wa, new_wa = out["old_wa"], out["new_wa"]

        # A re-prediction that lands on the identical vector is a real, useful
        # answer ("still the best estimate") — report it, but don't churn the row
        # or its delta history with a no-op revision.
        written = False
        if out["changed"] and not dry_run:
            import contextlib as _contextlib
            with (write_lock if write_lock is not None else _contextlib.nullcontext()):
                if old_wa is not None:
                    db_write.log_delta(
                        row["title"], old, old_wa, new, new_wa,
                        pred_model=db_write.RESEARCH_MODEL,
                        meta={"tag": f"baseline_repredict:manual:{row['title']}",
                              "pred_genre": row["genre"], "pred_author": row["author"],
                              "n_author": out.get("n_author"), "n_genre": out.get("n_genre"),
                              "analog_src": ("author" if (out.get("n_author") or 0) > 0
                                             else "genre" if (out.get("n_genre") or 0) > 0
                                             else "global"),
                              "corr_method": ("corr_smooth+author_genre" if corr_models
                                              else "author_genre")},
                        user_id=user_id)
                written = bool(db_write.update_recommendation_scores(
                    row["title"], new, user_id=user_id))

        report = {
            "title": row["title"], "author": row["author"], "genre": row["genre"],
            "changed": out["changed"], "written": written, "source": out["source"],
            "old_wa": round(old_wa, 4) if old_wa is not None else None,
            "new_wa": round(new_wa, 4),
            "d_wa": round(new_wa - old_wa, 4) if old_wa is not None else None,
            "old_rank": out["old_rank"], "new_rank": out["new_rank"],
            "d_rank": ((out["new_rank"] - out["old_rank"])
                       if out["old_rank"] is not None else None),
            "total": out["total"],
            "n_author": out.get("n_author"), "n_genre": out.get("n_genre"),
            "drivers": _drivers(old, new),
            "dry_run": dry_run,
        }
        if verbose:
            d = f"{report['d_wa']:+.3f}" if report["d_wa"] is not None else "n/a"
            # The suffix reports whether the PREDICTION moved; whether it was
            # written is a separate axis (a dry run moves without writing).
            note = ("" if report["changed"] else "  (unchanged)") \
                + ("  [dry run — not written]" if dry_run else "")
            print(f"  repredict '{report['title']}' [{report['source']}]: "
                  f"WA {report['old_wa']}→{report['new_wa']} ({d}) "
                  f"rank {report['old_rank']}→{report['new_rank']}{note}")
        return report
    except spend_cap.SpendCapReached:
        raise            # the reader is waiting on this one: the route tells them
    except Exception as exc:
        if verbose:
            print(f"  (repredict-one skipped for '{title}': {exc})")
        return None


# ---------------------------------------------------------------------------
# GRANULAR RE-PREDICTION — NONFICTION.
# ---------------------------------------------------------------------------
# The nonfiction counterpart of repredict_one, and it is deliberately NOT a
# transliteration of it, because the two tracks predict differently:
#
#   fiction     research vector → correlation smoothing → author+genre CORRECTION
#               trained on the rated library → WA
#   nonfiction  research vector → the reader's anchors → weighted roll-up. THAT IS
#               ALL. There is no correction layer, no correction pool, no analogs.
#
# The consequence drives this whole function: a nonfiction book's stored scores do
# not depend on the reader's library at all, so re-running the cached path would
# return a byte-identical vector every time. There is no baseline to move. The only
# way to genuinely re-predict a nonfiction book is to ask the model again — so this
# forces a fresh research call (force=True, skipping both cache layers), and it
# costs one Opus call per invocation with no cheap path. Owner decision, 2026-08-14.
#
# Two more places it must not pretend to be its fiction sibling:
#   * NO delta_log row. `delta_log` is fiction-shaped (its pred_/act_/d_ columns are
#     the 14 FICTION_COMPONENTS); there is no nonfiction delta log to write to, and
#     inventing one is a schema change. The move is reported, not recorded.
#   * NO interval. Nonfiction has no residual table, and the regression guard
#     forbids a variance-derived substitute.
#   * The rank is recomputed HERE, by WA. `research_and_predict` returns a rank of
#     its own, but that one is by TOTAL AVERAGE, while the nonfiction read-queue
#     (and nfe.rank_table) rank by WA — so reusing it would report an old→new rank
#     move measured on two different scales. Same reason the reported WA is derived
#     from the CLAMPED vector actually written, not from the pre-clamp roll-up: the
#     report must describe the row the reader will see.
def repredict_nonfiction_one(title, *, get_data, cache=None, anchors=None,
                             user_id=None, dry_run=False, verbose=False,
                             write_lock=None, force=True):
    """Re-predict ONE saved nonfiction recommendation in place and report the move.

    `get_data` yields nonfiction_engine.load_nonfiction_from_db()'s (books, gw, gcw)
    for `user_id` (the backend passes its cached per-tenant `_get_nf_engine`).
    `cache` is the nonfiction research cache dict (rp.load_cache(nr.NF_CACHE)).
    `write_lock`, if given, is held ONLY around the db_write call, never around the
    research call.

    `force=True` (the default, and the point of this function) re-researches rather
    than serving the cached vector — see the section note above. force=False makes
    it a free no-op-unless-your-anchors-changed refresh, kept for tests and the CLI.

    Returns a JSON-serializable report dict, or None when it could not run (rec
    gone, research failure). Never raises.
    """
    user_id = user_id or db_backend.DEFAULT_USER_ID
    try:
        import nonfiction_research as nr
        import nonfiction_engine as nfe
        import research_predict as _rp_mod

        data = get_data()
        books, gw, gcw = data

        con = db_backend.connect(db_write.DB)
        con.row_factory = sqlite3.Row
        try:
            cols = ", ".join(f'"{c}"' for c in db_write.NONFICTION_COMPONENTS)
            row = con.execute(
                f"SELECT title, genre, author, {cols} FROM nonfiction_recommendations "
                f"WHERE LOWER(title)=LOWER(?) AND COALESCE(done,0)=0 AND user_id=? "
                f"ORDER BY id DESC LIMIT 1",
                (title, user_id)).fetchone()
        finally:
            con.close()
        if row is None:
            return None                     # not on this reader's nonfiction TBR
        row = dict(row)
        genre = row["genre"] or "Nonfiction"
        author = row["author"] or ""

        if cache is None:
            cache = _rp_mod.load_cache(nr.NF_CACHE)
        if anchors is None:
            anchors = sa.load_anchors(user_id)

        old = {c: row[c] for c in db_write.NONFICTION_COMPONENTS}
        old_complete = all(v is not None for v in old.values())
        old_wa = old_rank = None
        if old_complete:
            try:
                old_wa, _ = nfe.wa_from_components(old, genre, gw, gcw)
                old_rank = int((books["WA"] > old_wa).sum() + 1)
            except Exception:
                old_wa = old_rank = None

        # The fresh prediction. research_and_predict applies the reader's anchors to
        # the raw vector before the roll-up, exactly as the served nonfiction predict
        # endpoint does — so a re-prediction lands where a manual one would.
        res = nr.research_and_predict(row["title"], author, genre, data=data,
                                      cache=cache, force=force, anchors=anchors)
        try:
            _rp_mod.save_cache(cache, nr.NF_CACHE)   # persist the refreshed entry
        except Exception:
            # This path FORCES a fresh research call every time (nonfiction has no
            # baseline to move), so the entry it failed to persist is one Opus call
            # already spent. Non-fatal, but never silent.
            print("  (warning: nonfiction research cache not saved — "
                  "this book's fresh vector will be re-fetched)")

        # Clamp before the validated write: the writer rejects out-of-range, and a
        # remapped anchor scale can push a top score a hair past 10 (same reasoning
        # as the fiction clamp).
        new = {c: _clamp(v) for c, v in res["scores"].items()
               if c in db_write.NONFICTION_COMPONENTS}
        if len(new) != len(db_write.NONFICTION_COMPONENTS):
            return {"title": row["title"], "author": author, "genre": genre,
                    "changed": False, "written": False,
                    "skipped": "research-incomplete", "dry_run": dry_run}
        # Measured off the clamped vector, by WA, on the same frame old_wa/old_rank
        # used — so ΔWA and Δrank are like-for-like and agree with the read-queue.
        new_wa, _ = nfe.wa_from_components(new, genre, gw, gcw)
        new_wa = float(new_wa)
        new_rank = int((books["WA"] > new_wa).sum() + 1)

        changed = not (old_complete and all(
            abs(float(old[c]) - new[c]) < 1e-6
            for c in db_write.NONFICTION_COMPONENTS))

        written = False
        if changed and not dry_run:
            import contextlib as _contextlib
            with (write_lock if write_lock is not None else _contextlib.nullcontext()):
                written = bool(db_write.update_nonfiction_recommendation_scores(
                    row["title"], new, user_id=user_id))

        report = {
            "title": row["title"], "author": author, "genre": genre,
            "changed": changed, "written": written,
            "source": "cache" if res.get("from_cache") else "research",
            "old_wa": round(old_wa, 4) if old_wa is not None else None,
            "new_wa": round(new_wa, 4),
            "d_wa": round(new_wa - old_wa, 4) if old_wa is not None else None,
            "old_rank": old_rank, "new_rank": new_rank,
            "d_rank": (new_rank - old_rank) if old_rank is not None else None,
            "total": int(res.get("n") or len(books)),
            "n_author": res.get("n_author"), "n_genre": res.get("n_genre"),
            "drivers": _drivers(old, new, components=db_write.NONFICTION_COMPONENTS),
            "dry_run": dry_run,
        }
        if verbose:
            d = f"{report['d_wa']:+.3f}" if report["d_wa"] is not None else "n/a"
            note = ("" if changed else "  (unchanged)") \
                + ("  [dry run — not written]" if dry_run else "")
            print(f"  repredict-nf '{report['title']}' [{report['source']}]: "
                  f"WA {report['old_wa']}→{report['new_wa']} ({d}) "
                  f"rank {report['old_rank']}→{report['new_rank']}{note}")
        return report
    except spend_cap.SpendCapReached:
        raise
    except Exception as exc:
        if verbose:
            print(f"  (repredict-nf skipped for '{title}': {exc})")
        return None


# ---------------------------------------------------------------------------
# After-save background grounding: upgrade ONE saved recommendation's stored
# scores from memory to the calibrated grounded prediction.
# ---------------------------------------------------------------------------
# The Discover→save flow scores candidates with fast memory scores and grounds
# them CLIENT-side (progressively, top-K eager). Books past the eager set, or
# added via manual/series paths, are saved memory-only — and client grounding
# stops if the tab closes. This runs the deferred web_search SERVER-side after a
# save, so a memory-scored rec is upgraded to the grounded prediction without the
# user waiting and without depending on the browser. It reuses the exact predict
# path (fresh grounding → the validated author+genre correction) and writes
# through db_write.update_recommendation_scores — no engine math reimplemented,
# no schema, tenant-scoped. Idempotent: an already-grounded book re-grounds from
# cache (no API call) and the no-change guard below skips the write. It logs NO
# delta_log row — the rec is unread, so the genuine predicted-vs-actual row is
# still captured later by _maybe_log_delta at read time, and it will then read
# THIS upgraded (grounded) prediction as the frozen forecast.
def ground_saved_rec(title, author, genre, *, get_engine, cache=None, web="auto",
                     corr_models="auto", pairs=None, user_id=None, dry_run=False,
                     verbose=False, write_lock=None, cold_term=None, rank_pool=None, saved_row=None):
    """Ground one saved recommendation and overwrite its stored scores with the
    grounded prediction (memory → hybrid). Best-effort, tenant-scoped; never
    raises. Returns a small report dict, or None when it could not run (rec gone,
    uncached-and-unresearchable, engine failure).

    Call AFTER the rec row is committed. `get_engine` yields the predict_engine
    8-tuple for `user_id` (the backend passes its cached per-tenant engine);
    `pairs`/`corr_models` are the per-run statics (the backend passes its cached
    ones). `web` is the grounded researcher ("auto" builds the shared one).
    `write_lock`, if given, is held ONLY around the db_write call — never around
    the slow web_search — so concurrent background groundings still run in
    parallel while their quick writes serialize (the backend passes _repred_lock
    so grounding writes don't contend with repredict writes on SQLite)."""
    user_id = user_id or db_backend.DEFAULT_USER_ID
    try:
        books, gw, gcw, coeffs, r2, resid_sd, ginfo, upstream = get_engine()
        if cache is None:
            cache = rp.load_cache()
        if web == "auto":
            try:
                web = hybrid._shared_web()
            except Exception:
                web = None
        if web is None:
            return None                    # no grounding available → nothing to do
        if corr_models == "auto":
            try:
                corr_models = rp.build_corr_models(books, cache, pairs=pairs)
            except Exception:
                corr_models = None

        # Current stored scores (tenant-scoped, active rec only).
        row = _active_rec_row(title, user_id)
        if row is None:
            return None                    # rec deleted/finished before this ran
        # Fall back to the caller's metadata only where the row's own is null.
        row["genre"] = row["genre"] or genre
        row["author"] = row["author"] or author

        # Fresh grounding: memory scores (cached or researched) with the policy's
        # grounded components overridden from a live web_search. web_cache_only is
        # False here (this IS the deferred web call) and research is allowed. The
        # tenant's prose→number anchors are applied inside _predict_rec, on the raw
        # vector before correction, exactly as the served predict path does.
        out = _predict_rec(row, books=books, gw=gw, gcw=gcw, resid_sd=resid_sd,
                           cache=cache, web=web, corr_models=corr_models,
                           pairs=pairs, anchors=sa.load_anchors(user_id),
                           rank_pool=rank_pool, cold_term=cold_term,
                           allow_research=True, web_cache_only=False)
        if "skipped" in out:
            return {"changed": False, "skipped": out["skipped"]}
        src, old_wa, new_wa = out["source"], out["old_wa"], out["new_wa"]

        if saved_row is not None and src == "memory":
            # A failed review must leave the saved quick estimate intact.
            return {"changed": False, "source": src, "skipped": "reviews unavailable"}

        # No-op guard: an already-grounded rec re-grounds to (near-)identical
        # scores → skip the write rather than churn the row and its delta history.
        if not out["changed"]:
            if verbose:
                print(f"  ground '{title}': already grounded (no change)")
            return {"changed": False, "source": src,
                    "old_wa": round(old_wa, 4) if old_wa is not None else None,
                    "new_wa": round(new_wa, 4)}

        if not dry_run:
            import contextlib as _contextlib
            with (write_lock if write_lock is not None else _contextlib.nullcontext()):
                if saved_row is None:
                    written = db_write.update_recommendation_scores(
                        row["title"], out["new"], user_id=user_id)
                else:
                    db_write._validate_scores(out["new"], require_all=True)
                    written = saved_row.apply({c: out["new"][c] for c in db_write.FICTION_COMPONENTS})
                if not written:
                    return {"changed": False, "skipped": "recommendation changed"}
        if verbose:
            print(f"  ground '{title}' [{src}]: WA "
                  f"{round(old_wa, 3) if old_wa is not None else '—'}→{round(new_wa, 3)}")
        return {"changed": True, "source": src,
                "old_wa": round(old_wa, 4) if old_wa is not None else None,
                "new_wa": round(new_wa, 4)}
    except Exception as exc:
        if verbose:
            print(f"  (background-ground skipped for '{title}': {exc})")
        return None


def _print_report(rep):
    t = rep["trigger"]
    g = rep["genre_gate"]
    tag = "DRY RUN — " if rep["dry_run"] else ""
    print(f"  {tag}baseline re-predict for '{t['title']}' "
          f"({t['author']} · {t['genre']})")
    if t["author_is_new"]:
        print(f"    author baseline: NEW — n {t['n_author_before']}→{t['n_author_after']}"
              + ("  (auto-researched trigger)" if t["researched_now"] else ""))
    else:
        print(f"    author baseline: n {t['n_author_before']}→{t['n_author_after']}")
    print(f"    genre gate: shift {g['shift']:.3f} vs gate {g['gate']:.3f} → "
          f"{'FIRED' if g['fired'] else 'suppressed'}")
    for r in rep["affected"]:
        dwa = f"{r['d_wa']:+.3f}" if r["d_wa"] is not None else "  n/a"
        drv = ", ".join(f"{d['component']} {d['delta']:+.1f}" for d in r["drivers"])
        print(f"    [{r['reason'][:6]:<6}] {r['title'][:34]:<34} "
              f"WA {r['old_wa']}→{r['new_wa']} ({dwa})  {drv}")
    if rep["suppressed_genre_peers"]:
        print(f"    genre-peers NOT churned (gate): {len(rep['suppressed_genre_peers'])} "
              f"({', '.join(rep['suppressed_genre_peers'][:5])}"
              f"{' …' if len(rep['suppressed_genre_peers']) > 5 else ''})")
    if rep.get("capped_genre_peers"):
        print(f"    genre-peers OVER cap (MAX={MAX_GENRE_PEERS_PER_ADD}, deferred): "
              f"{len(rep['capped_genre_peers'])}")
    if rep["skipped"]:
        print(f"    skipped: {', '.join(s['title'] for s in rep['skipped'])}")
    if rep["cohort_mean_d_wa"] is not None:
        print(f"    cohort mean ΔWA = {rep['cohort_mean_d_wa']:+.3f} "
              f"across {len(rep['affected'])} book(s)")


def _main():
    import predict_engine as pe
    ap = argparse.ArgumentParser(description="Dry-run the on-add re-prediction for a finished book.")
    ap.add_argument("title", help="title of a book (used to look up its author+genre in `books`)")
    ap.add_argument("--dry-run", action="store_true", help="compute + report, write nothing (default here)")
    ap.add_argument("--write", action="store_true", help="actually overwrite rows + log deltas")
    ap.add_argument("--no-research", action="store_true", help="do not auto-research an uncached trigger")
    ap.add_argument("--full", action="store_true",
                    help="re-predict EVERY active recommendation, not just the scoped cohort")
    ap.add_argument("--one", action="store_true",
                    help="GRANULAR mode: treat `title` as one UNREAD recommendation and "
                         "re-predict just that book (no cohort, no trigger lookup)")
    args = ap.parse_args()

    # Granular mode: one saved recommendation, by title. No trigger book is
    # involved, so it skips the `books` lookup the cohort path needs.
    if args.one:
        rep = repredict_one(args.title, get_engine=lambda: pe.build(source="db"),
                            dry_run=not args.write, verbose=True)
        if rep is None:
            raise SystemExit(f"No active recommendation titled {args.title!r}.")
        return 0

    con = db_backend.connect(db_write.DB)
    # Tenant-scoped like every other read here: the CLI acts as the default
    # (local single-user) tenant, never another tenant's identically-titled book.
    row = con.execute(
        "SELECT author, genre FROM books WHERE LOWER(title)=LOWER(?) AND user_id=?",
        (args.title, db_backend.DEFAULT_USER_ID)).fetchone()
    con.close()
    if not row:
        raise SystemExit(f"No rated book titled {args.title!r} in `books`.")
    author, genre = row
    on_book_added(args.title, author, genre, get_engine=lambda: pe.build(source="db"),
                  research_trigger=not args.no_research, dry_run=not args.write,
                  full=args.full)
    return 0


if __name__ == "__main__":
    raise SystemExit(_main())
