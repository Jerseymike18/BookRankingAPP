"""
backend/routers/books.py — Read fiction books: list, genres, add / preview / edit / delete, metadata and tiers.

Split out of backend/main.py. Shared state and helpers are read as
`core.<name>` so a rebinding in backend.core is seen here.
"""

from backend import core  # first: runs the shared setup (sys.path, os.chdir)
import spend_cap
import io
import contextlib
import json
import datetime
import logging
import db_backend
import uuid
from fastapi import APIRouter, HTTPException, BackgroundTasks, Depends
from pydantic import BaseModel
from typing import Optional
import db_loader
import db_write
import views as views_mod
import auth

router = APIRouter()


@router.get("/api/books")
def get_books(user_id: str = Depends(auth.get_current_user_id)):
    """Return all rated books with their WA, metadata, and component scores."""
    books, gw, gcw = core._get_engine(user_id)[:3]
    category_components = books.attrs["category_components"]
    snum_map = core._series_number_map("books", user_id)
    # Month read (1-12, or absent): display only — the Stats breakdowns' "rank when
    # you read it" cuts the library at the month each book was finished.
    month_map = core._read_month_map(user_id, "books")
    # Earlier reads (rereads): their years, so year views count both (display only).
    earlier = db_write.earlier_reads_by_title("fiction", user_id=user_id)
    dates = db_write.reading_dates_by_title("fiction", user_id=user_id)

    # Convert to a list of dicts that JSON can handle cleanly
    result = []
    for _, row in books.iterrows():
        book = {
            "title": row["Book"],
            "author": row["Author"],
            "genre": row["Genre"],
            "series": row.get("Series") or "",
            "series_number": snum_map.get((row["Book"] or "").strip().lower()),
            "words": core._clean(row.get("Words")),
            "year": core._clean(row.get("Year")),
            "year_read": core._clean(row.get("Year")),
            "read_month": month_map.get((row["Book"] or "").strip().lower()),
            "earlier_reads": earlier.get(row["Book"], []),
            **core._dates_fields(dates, row["Book"]),
            "wa": round(float(row["WA"]), 4),
            "components": {},
            "category_avgs": {
                cat: round(float(row.get("W" + cat, 0) or 0), 4)
                for cat in db_loader.CATEGORY_OF_INTEREST
            },
        }
        for cat, comps in category_components.items():
            book["components"][cat] = {}
            for comp in comps:
                v = row.get(comp)
                book["components"][cat][comp] = core._clean(
                    round(float(v), 2) if v is not None else None
                )
        result.append(book)

    # Sort by WA descending — client can re-sort, but default is the ranking
    result.sort(key=lambda b: b["wa"], reverse=True)
    pages = db_write.pages_by_title("fiction", user_id=user_id)
    for i, b in enumerate(result):
        b["rank"] = i + 1
        b["pages"] = pages.get(b["title"])

    return {
        "books": result,
        "genres": sorted(set(b["genre"] for b in result)),
        "category_order": list(category_components.keys()),
    }


@router.get("/api/genres")
def get_genres(user_id: str = Depends(auth.get_current_user_id)):
    """Distinct genres in the CALLER's rated library. Auth-gated + tenant-scoped
    (S2): it was unauthenticated and served the seed library's genres to anyone."""
    books = core._get_engine(user_id)[0]
    return sorted(books["Genre"].dropna().unique().tolist())


@router.get("/api/valid-genres")
def get_valid_genres(user_id: str = Depends(auth.get_current_user_id)):
    """Genres valid for adding a book: the global genre_weights set PLUS the
    caller's own private genres."""
    con = db_backend.connect(db_write.DB, readonly=True)
    genres = {r[0] for r in con.execute("SELECT genre FROM genre_weights")}
    genres |= {r[0] for r in con.execute(
        "SELECT DISTINCT genre FROM genre_weight_overrides WHERE user_id=?", (user_id,))}
    con.close()
    return sorted(genres)


@router.get("/api/worldbuilding-genres")
def get_worldbuilding_genres(user_id: str = Depends(auth.get_current_user_id)):
    """The fiction genres that HAVE worldbuilding for this reader: a non-zero
    Worldbuilding category weight in their EFFECTIVE weights (overrides overlaid).
    The same rule research_predict.mask_worldbuilding applies, so the UI hides the
    three worldbuilding components — from detail cards and from rating forms —
    exactly where the predictor masks them. A genre not listed (including an
    unknown one) has none: fail-closed, like the mask."""
    gw = core._get_engine(user_id)[1]
    applies = (core._rp.worldbuilding_applies if core._rp is not None
               else lambda g, w: float((w.get(g) or {}).get("Worldbuilding") or 0) > 0)
    return {"genres": sorted(g for g in gw if applies(g, gw))}


@router.get("/api/books/{title}/scores")
def get_book_scores(title: str, user_id: str = Depends(auth.get_current_user_id)):
    """Return component scores for a single rated book (for Edit Ratings)."""
    books = core._get_engine(user_id)[0]
    row = books[books["Book"] == title]
    if row.empty:
        raise HTTPException(status_code=404, detail=f"Book '{title}' not found")
    row = row.iloc[0]
    cat_comps = books.attrs["category_components"]
    components: dict = {}
    for cat, comps in cat_comps.items():
        components[cat] = {}
        for comp in comps:
            v = row.get(comp)
            components[cat][comp] = core._clean(round(float(v), 2) if v is not None else None)
    return {
        "title": row["Book"],
        "author": row["Author"],
        "genre": row["Genre"],
        "wa": round(float(row["WA"]), 4),
        "components": components,
    }


class AddBookRequest(BaseModel):
    title: str
    genre: str
    author: str
    scores: dict[str, float]
    series: Optional[str] = None
    series_number: Optional[int] = None
    words: Optional[int] = None
    year_read: Optional[int] = None
    read_month: Optional[int] = None  # 1-12; left out = this month, null = not known


@router.post("/api/books")
def add_book(req: AddBookRequest, background_tasks: BackgroundTasks,
             user_id: str = Depends(auth.get_current_user_id),
             user_md: dict = Depends(auth.get_current_user_metadata)):
    """Add a newly-rated book via db_write.add_book, then dequeue it."""
    # Default the read month to "now" so a freshly-logged book flows straight into
    # the by-month Timeline (the client normally sends it, defaulted to this month,
    # but an API caller may omit it). An explicit null is a reader who doesn't know
    # the month (an imported book dated only by year), so it is stored as unknown.
    # read_seq is auto-assigned in db_write.
    read_month = (req.read_month if "read_month" in req.model_fields_set
                  else datetime.date.today().month)
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            db_write.add_book(
                req.title, req.genre, req.author, req.scores,
                series=req.series or None,
                series_number=req.series_number or None,
                words=req.words or None,
                year_read=req.year_read,
                read_month=read_month,
                user_id=user_id,
            )
    except db_write.ValidationError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        raise core._server_error(e)
    out = buf.getvalue().strip()
    if "✗" in out:
        msg = out.replace("✗", "").strip()
        raise HTTPException(status_code=422, detail=msg or "Could not add book.")
    db_write.finish_reading_dates("fiction", req.title, req.year_read, read_month, user_id=user_id)

    # Remove the finished book from the queue so slots advance automatically.
    try:
        con = db_backend.connect(db_write.DB, readonly=True)
        current_queue = [t for (t,) in con.execute(
            "SELECT title FROM read_queue WHERE user_id=? ORDER BY position",
            (user_id,))]
        con.close()
        title_lower = req.title.strip().lower()
        new_queue = [t for t in current_queue
                     if t.strip().lower() != title_lower]
        if len(new_queue) < len(current_queue):
            db_write.update_queue(new_queue, user_id=user_id)
    except Exception:
        pass  # dequeue failure is non-fatal; book was still added

    # Mark the matching TBR recommendation done. A finished book that stays done=0
    # in recommendations is a data-lint ERROR (see scripts/lint_data.py), which
    # blocks the publish — so a finish must always flip its prediction row. The
    # case-insensitive lookup mirrors _maybe_log_delta so it finds the same row;
    # set_done is then called with that row's exact title. Non-fatal: a failure
    # here never rolls back the successful add.
    try:
        con = db_backend.connect(db_write.DB, readonly=True)
        rec = con.execute(
            "SELECT title FROM recommendations "
            "WHERE LOWER(title)=LOWER(?) AND done=0 AND user_id=? ORDER BY id DESC LIMIT 1",
            (req.title, user_id)).fetchone()
        con.close()
        if rec:
            with contextlib.redirect_stdout(io.StringIO()):
                db_write.set_done(rec[0], True, user_id=user_id)
    except Exception:
        pass  # marking done is best-effort; the book was still added

    core._invalidate_engine(user_id)

    # If this title had a stored prediction, record the delta automatically.
    # Non-fatal: a failure here never rolls back the successful add_book. But it is
    # not cosmetic either — the delta_log row IS the reader's predicted-vs-actual
    # record for this book, so losing one silently drops it from the Delta Log and
    # the Track Record with nothing anywhere saying so. Logged, like the background
    # repredict below.
    try:
        _maybe_log_delta(req.title, req.scores, user_id)
    except Exception:
        core.log.exception("delta_log row not written for %r (the add itself succeeded)",
                      req.title)

    # Auto re-predict the unread books whose baseline this book just moved (same
    # author always; same genre only if the genre-tier baseline shifted past the
    # gate). Runs in the BACKGROUND (after this response is sent) so the add
    # returns instantly even when a thin genre or an uncached trigger makes the
    # pass slow; the client polls GET /api/repredict/recent?token=... for the
    # report. Fires AFTER the commit + _invalidate_engine() above, so the engine
    # and correction pool already reflect n=1.
    repredict = None
    if core._repred is not None and core._rp is not None:
        token = uuid.uuid4().hex
        background_tasks.add_task(
            _run_repredict, token, req.title, req.author, req.genre, req.scores, user_id,
            user_md)
        repredict = {"status": "running", "token": token, "trigger": req.title}

    return {"ok": True, "message": out.replace("✓", "").strip(), "repredict": repredict,
            "standing": core._saved_standing("fiction", req.title, user_id)}


@router.post("/api/books/preview")
def preview_book_wa(req: core.PreviewWARequest, user_id: str = Depends(auth.get_current_user_id)):
    """WA so far for an in-progress fiction rating + where it would rank today.
    Read-only; nothing is saved."""
    if core._rp is None:
        raise HTTPException(status_code=503, detail="Preview unavailable.")
    books, gw, gcw = core._get_engine(user_id)[:3]
    scores = core._preview_scores(req.scores, list(db_write.FICTION_COMPONENTS))
    wa = core._rp._wa_from_components(scores, (req.genre or "").strip(), gw, gcw)
    out = core._rank_against(wa, books, exclude_title=req.title)
    out.update(core._preview_tier(books, "WA", wa, views_mod.tier_bands, req.title))
    return out


def _current_rating(title: str, user_id: str) -> Optional[dict]:
    """{author, genre, scores} of a rated book as stored right now, read before its
    rating changes. None when it can't be read; the write then reports any real problem."""
    try:
        con = db_backend.connect(db_write.DB, readonly=True)
        try:
            row = con.execute(
                "SELECT author, genre, "
                + ", ".join(f'"{c}"' for c in db_write.FICTION_COMPONENTS)
                + " FROM books WHERE user_id=? AND title=?", (user_id, title)).fetchone()
        finally:
            con.close()
    except Exception:
        return None
    if row is None:
        return None
    return {"author": row[0], "genre": row[1],
            "scores": dict(zip(db_write.FICTION_COMPONENTS, row[2:]))}


def _repredict_after_rating(background_tasks: BackgroundTasks, title: str,
                            before: Optional[dict], scores: dict, user_id: str,
                            user_md: Optional[dict]) -> Optional[dict]:
    """A read book's rating changed: re-predict the To-Read books that lean on it, in the
    background, as an add does. Returns the poll handle, or None when nothing changed.
    Call after the write and _invalidate_engine."""
    if before is None or core._repred is None or core._rp is None:
        return None
    if all((v or 0) == (before["scores"].get(c) or 0) for c, v in scores.items()):
        return None
    token = uuid.uuid4().hex
    background_tasks.add_task(_run_repredict, token, title, before["author"], before["genre"],
                              scores, user_id, user_md, before["scores"])
    return {"status": "running", "token": token, "trigger": title}


def _run_repredict(token: str, title: str, author: str, genre: str, scores: dict,
                   user_id: str, user_md: Optional[dict] = None,
                   prior_scores: Optional[dict] = None) -> None:
    """Background worker: run the scoped baseline re-prediction and stash the
    report under `token` for the client to poll. Serialized against other adds so
    the SQLite writer never contends. Always records a terminal report (even on
    failure) so the poller never hangs. Scoped to the adding tenant: the engine is
    built for user_id and only that tenant's recommendations are re-predicted.
    `prior_scores` = the book was already in the library and its rating changed from
    these: the same pass, but it never pays to research the book."""
    report = None
    try:
        with core._repred_lock, spend_cap.paid_by(user_id):
            books_e = core._get_engine(user_id)[0]
            # Up to and INCLUDING the add that makes the library big enough: that is
            # when every saved prediction moves onto the reader's own calibration.
            small = (user_id != core.SEED_USER_ID
                     and len(books_e) - (prior_scores is None) < core.MIN_OWN_FIT)

            # A deploy resets the research files. Put back what this pass reads (no paid
            # call), or books researched since would be skipped or scored without reviews.
            con = db_backend.connect(db_write.DB, readonly=True)
            saved = [tuple(r) for r in con.execute(
                "SELECT title, author FROM recommendations WHERE user_id=? AND COALESCE(done,0)=0",
                (user_id,))]
            con.close()
            core._warm_research(saved + list(zip(books_e["Book"], books_e["Author"])))
            core._warm_reviews(saved)

            def small_library():
                return core._correction_pool(user_id, books_e), core._user_cold_term(user_id, user_md)

            report = core._repred.on_book_added(
                title, author, genre, scores,
                get_engine=lambda: core._get_engine(user_id), user_id=user_id,
                cold_term=None if small else core._user_cold_term(user_id, user_md),
                small_library=small_library if small else None,
                prior_scores=prior_scores, research_trigger=prior_scores is None)
    except Exception as exc:
        report = None
        print(f"  (background repredict failed for '{title}': {exc})")
    if report is None:
        report = {"trigger": {"title": title, "author": author, "genre": genre},
                  "affected": [], "suppressed_genre_peers": [],
                  "capped_genre_peers": [], "cohort_mean_d_wa": None,
                  "note": "no changes"}
    _record_repredict_report(token, user_id, report)


# The add-book panel polls for its background re-prediction report by token. The
# report used to live in a module-level dict in repredict_on_add, which under
# `--workers` is per PROCESS: the POST that started the work and the GET that polls
# for it land on whichever worker the load balancer picks, so the poll would miss
# roughly (N-1)/N of the time and the panel would silently time out.
#
# So the report is written to the shared `app_state` table, keyed by the token AND
# the tenant — the token alone would let anyone who guessed one read another
# reader's report. The in-process store is still written as a fallback, which is
# what serves local dev and any deployment where the shared write fails.
#
# 15 minutes is far longer than the client polls (it gives up in well under a
# minute) and short enough that these rows never accumulate; the sweeper in
# cache_sync clears expired ones.
_REPREDICT_REPORT_TTL_S = 900


def _record_repredict_report(token: str, user_id: str, report: dict) -> None:
    """Stash a finished report where ANY worker can serve it. Best-effort on the
    shared write — the local store always gets it, so a DB hiccup costs the panel
    only when the poll lands on a different worker."""
    core._repred.record_report(token, report)
    if not core._shared_state():
        return                      # one process: the local store IS the store
    try:
        db_write.app_state_put(core._repredict_report_key(token, user_id),
                               json.dumps(report), ttl_s=_REPREDICT_REPORT_TTL_S)
    except Exception:
        logging.getLogger(__name__).warning(
            "could not share a re-prediction report across workers", exc_info=True)


def _maybe_log_delta(title: str, act_scores: dict, user_id: str) -> None:
    """Check recommendations for a stored prediction and log delta if found.
    Tenant-scoped: only the caller's own prediction row is matched and logged."""
    con = db_backend.connect(db_write.DB, readonly=True)
    row = con.execute(
        "SELECT genre, author, words, "
        + ", ".join(f'"{c}"' for c in db_write.FICTION_COMPONENTS)
        + ' FROM recommendations WHERE LOWER(title)=LOWER(?) AND user_id=?'
        + ' ORDER BY id DESC LIMIT 1',
        (title, user_id)
    ).fetchone()
    con.close()
    if row is None:
        return  # no prediction on record

    genre, author, words = row[0], row[1], row[2]
    pred_scores = dict(zip(db_write.FICTION_COMPONENTS, row[3:]))
    if not any(v is not None for v in pred_scores.values()):
        return  # recommendation exists but has no component scores

    # Compute pred_wa by running the same WA formula as db_loader
    engine = core._get_engine(user_id)
    books, gw, gcw, resid_sd = engine[0], engine[1], engine[2], engine[5]
    wcats = {
        cat: db_loader._weighted_cat_avg(pred_scores, genre, cat, gcw)
        for cat in db_loader.CATEGORY_OF_INTEREST
    }
    pred_wa = sum(wcats[cat] * (gw.get(genre, {}).get(cat) or 0)
                  for cat in db_loader.CATEGORY_OF_INTEREST)

    # act_wa: pull the just-inserted book from the freshly-rebuilt engine
    match = books[books["Book"].str.lower() == title.lower()]
    if match.empty:
        return
    act_wa = float(match.iloc[0]["WA"])

    # Reconstruct the prediction-mechanism metadata (genre/author/words, analog
    # counts = blend weights, correction split, CI, confidence) from the SAME
    # persisted inputs and reference functions the prediction used — read-only,
    # no engine math reimplemented. Best-effort: partial or None on any failure,
    # and log_delta writes whatever survives (missing fields stay NULL).
    meta = None
    if core._rp is not None:
        try:
            cache = core._rp.load_cache()
            try:
                corr_models = core._rp.build_corr_models(books, cache)
            except Exception:
                corr_models = None
            meta = core._rp.build_prediction_meta(
                title, author, genre, words, pred_wa, resid_sd,
                books, gw, gcw, cache, corr_models=corr_models)
        except Exception:
            meta = None

    # Tag the delta with the current research model (Opus pipeline) so
    # Opus-era predicted-vs-actual pairs accrue under their own label for a
    # later clean recalibration. Pre-Opus rows stay NULL (not relabeled).
    db_write.log_delta(title, pred_scores, pred_wa, act_scores, act_wa,
                       pred_model=db_write.RESEARCH_MODEL, meta=meta, user_id=user_id)


class EditRatingRequest(BaseModel):
    scores: dict[str, float]


@router.post("/api/books/{title}/scores")
def edit_rating(title: str, req: EditRatingRequest, background_tasks: BackgroundTasks,
                user_id: str = Depends(auth.get_current_user_id),
                user_md: dict = Depends(auth.get_current_user_metadata)):
    """Update component scores for an existing book via db_write.change_rating, then
    re-predict the To-Read books that lean on it (background; poll like an add)."""
    before = _current_rating(title, user_id)
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            db_write.change_rating(title, req.scores, user_id=user_id)
    except db_write.ValidationError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        raise core._server_error(e)
    out = buf.getvalue().strip()
    if "✗" in out:
        msg = out.replace("✗", "").strip()
        raise HTTPException(status_code=422, detail=msg or "Could not update rating.")
    core._invalidate_engine(user_id)
    return {"ok": True, "message": out.replace("✓", "").strip(),
            "repredict": _repredict_after_rating(background_tasks, title, before, req.scores,
                                                 user_id, user_md)}


@router.post("/api/books/{title}/metadata")
def edit_book_metadata(title: str, req: core.BookMetadataRequest,
                       user_id: str = Depends(auth.get_current_user_id)):
    """Edit a fiction book's metadata (author/genre/series/series_number/words/
    year_read/title) via db_write.update_book_metadata. A genre change re-weights
    WA on the next read; a title change cascades the rename across all tables
    that reference the book by title."""
    report = core._update_metadata(title, "books", req, user_id)
    core._invalidate_engine(user_id)
    return {"ok": True, "renamed_to": report["renamed_to"],
            "cascade": report["cascade"],
            "message": f"Updated metadata for “{report['renamed_to'] or title}”."}


@router.get("/api/tiers")
def get_tiers(year: Optional[int] = None, years: Optional[str] = None,
              user_id: str = Depends(auth.get_current_user_id)):
    """Books with tier assignments (S+/S/A/B/C/D/F), optionally filtered by year_read.

    `years=all` additionally returns a `by_year` map holding the same payload for
    every year the reader has. Tier bands are computed within a year's cohort, so
    the Tier List page needs one payload per year — and it could only learn WHICH
    years exist from this response, making the per-year fetches a second, dependent
    round trip to a database ~50ms away. One call now answers both questions.

    Omitted by default, so the static snapshot and every other caller keep the exact
    response they had; the static build has per-year files and reads them off local
    disk, where a second hop costs nothing."""
    books = core._get_engine(user_id)[0]
    category_components = books.attrs["category_components"]
    snum_map = core._series_number_map("books", user_id)

    payload = _tier_payload(books, category_components, snum_map, year)
    if year is None and (years or "").strip().lower() == "all":
        present = sorted({int(y) for y in books["Year"].dropna().unique()}, reverse=True)
        payload["by_year"] = {
            str(y): _tier_payload(books, category_components, snum_map, y)
            for y in present
        }
    return payload


def _tier_payload(books, category_components, snum_map, year=None):
    """One tier-banded cohort. Extracted from the endpoint so `years=all` can build
    several without re-reading the engine or re-deriving the series map."""
    if year is not None:
        books = books[books["Year"] == year]

    # The engine's own banding (views.tier_bands), sorted best-first — this route
    # used to carry its own copy of the band logic.
    books = views_mod.tier_bands(books, "WA", 9.5)
    tiers = list(books["Tier"])
    TIER_ORDER = views_mod.TIER_ORDER

    result = []
    for i, ((_, row), tier) in enumerate(zip(books.iterrows(), tiers)):
        book = {
            "title": row["Book"],
            "author": row["Author"],
            "genre": row["Genre"],
            "series": row.get("Series") or "",
            "series_number": snum_map.get((row["Book"] or "").strip().lower()),
            "words": core._clean(row.get("Words")),
            "year_read": core._clean(row.get("Year")),
            "wa": round(float(row["WA"]), 4),
            "rank": i + 1,
            "tier": tier,
            "components": {},
        }
        for cat, comps in category_components.items():
            book["components"][cat] = {}
            for comp in comps:
                v = row.get(comp)
                book["components"][cat][comp] = core._clean(
                    round(float(v), 2) if v is not None else None
                )
        result.append(book)

    counts = {t: sum(1 for b in result if b["tier"] == t) for t in TIER_ORDER}

    return {
        "books": result,
        "tier_counts": counts,
        "tier_order": TIER_ORDER,
        "category_order": list(category_components.keys()),
    }


_BOOK_META = ("title", "genre", "author", "series", "series_number", "words",
              "year_read", "read_month", "read_seq", "status")


def _book_snapshot(user_id: str, title: str):
    """Everything db_write.delete_book removes (the one `books` row), read before
    deleting, so the client can offer Undo. A read, not a write."""
    cols = list(_BOOK_META) + list(db_write.FICTION_COMPONENTS)
    con = db_backend.connect(db_write.DB, readonly=True)
    try:
        row = con.execute(
            "SELECT " + ", ".join(f'"{c}"' for c in cols)
            + " FROM books WHERE user_id=? AND title=?", (user_id, title),
        ).fetchone()
    finally:
        con.close()
    if not row:
        return None
    vals = dict(zip(cols, row))
    snap = {k: core._clean(vals[k]) for k in _BOOK_META}
    snap["scores"] = {c: core._clean(vals[c]) for c in db_write.FICTION_COMPONENTS}
    return snap


@router.delete("/api/books/{title}")
def delete_book(title: str, user_id: str = Depends(auth.get_current_user_id)):
    """Permanently delete a rated book via db_write.delete_book (backup-protected).
    Returns the deleted row as `restore`, for POST /api/books/restore (Undo)."""
    snapshot = _book_snapshot(user_id, title)
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            db_write.delete_book(title, user_id=user_id)
    except db_write.ValidationError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        raise core._server_error(e)
    out = buf.getvalue().strip()
    if "✗" in out:
        msg = out.replace("✗", "").strip()
        raise HTTPException(status_code=422, detail=msg or "Could not delete book.")
    core._invalidate_engine(user_id)
    return {"ok": True, "message": out.replace("✓", "").strip(), "restore": snapshot}


class RestoreBookRequest(BaseModel):
    title: str
    genre: str
    author: str
    scores: dict[str, Optional[float]]
    series: Optional[str] = None
    series_number: Optional[float] = None
    words: Optional[int] = None
    year_read: Optional[int] = None
    read_month: Optional[int] = None
    read_seq: Optional[int] = None
    status: Optional[str] = None


def _run_write(fn, *args, **kwargs):
    """Call a db_write function, turning its printed ✗ / False into a 422."""
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            ok = fn(*args, **kwargs)
    except db_write.ValidationError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        raise core._server_error(e)
    out = buf.getvalue().strip()
    if ok is False or "✗" in out:
        raise HTTPException(status_code=422, detail=out.replace("✗", "").strip() or "Could not restore the book.")


@router.post("/api/books/restore")
def restore_book(req: RestoreBookRequest, user_id: str = Depends(auth.get_current_user_id)):
    """Undo a delete: put the row DELETE /api/books/{title} returned back exactly
    — scores, metadata, month, reading-order rank and status — through the
    existing validated writers (add_book, then set_read_seq / set_status).
    Unlike POST /api/books it touches nothing else (no dequeue, no rec marked
    done, no re-prediction): the delete changed nothing else either."""
    scores = {c: v for c, v in req.scores.items() if v is not None}
    _run_write(
        db_write.add_book, req.title, req.genre, req.author, scores,
        series=req.series or None,
        series_number=req.series_number,
        words=req.words, year_read=req.year_read, read_month=req.read_month,
        user_id=user_id,
    )
    if req.read_seq is not None:
        _run_write(db_write.set_read_seq, req.title, req.read_seq, user_id=user_id)
    if req.status and req.status != "finished":
        _run_write(db_write.set_status, req.title, req.status, user_id=user_id)
    core._invalidate_engine(user_id)
    return {"ok": True}


# ── Rereads ──────────────────────────────────────────────────────────────────
class RereadRequest(BaseModel):
    scores: dict[str, Optional[float]]
    year_read: int
    read_month: Optional[int] = None


@router.post("/api/books/{title}/reread")
def reread_book(title: str, req: RereadRequest, background_tasks: BackgroundTasks,
                user_id: str = Depends(auth.get_current_user_id),
                user_md: dict = Depends(auth.get_current_user_metadata)):
    """Log a reread: the current scores, year and month become an earlier read
    (book_reads) and the new ones become the book's own (db_write.log_reread). The new
    rating re-predicts To-Read books, like any other change of rating."""
    before = _current_rating(title, user_id)
    _run_write(db_write.log_reread, "fiction", title, req.scores, req.year_read,
               req.read_month, user_id=user_id)
    core._invalidate_engine(user_id)
    # A reread replaces every score; one it leaves out is cleared.
    scores = {c: req.scores.get(c) for c in db_write.FICTION_COMPONENTS}
    return {"ok": True, "repredict": _repredict_after_rating(background_tasks, title, before,
                                                             scores, user_id, user_md)}


@router.get("/api/books/{title}/reads")
def book_reads(title: str, user_id: str = Depends(auth.get_current_user_id)):
    """A book's earlier reads, oldest first, each with its scores and the WA and
    category averages those scores give under TODAY's genre weights (the engine's
    own roll-up, the same call as /api/books/preview). Display only."""
    books, gw, gcw = core._get_engine(user_id)[:3]
    match = books[books["Book"] == title]
    if not len(match):
        raise HTTPException(status_code=404, detail="No such book.")
    genre = str(match.iloc[0]["Genre"])
    cat_comps = books.attrs["category_components"]
    out = []
    for r in db_write.list_book_reads("fiction", title, user_id=user_id):
        sc = {c: float(v) for c, v in r["scores"].items() if v is not None}
        wa = core._rp._wa_from_components(sc, genre, gw, gcw) if core._rp is not None else None
        out.append({
            "id": r["id"],
            "year_read": r["year_read"], "read_month": r["read_month"], "recorded_at": r["recorded_at"],
            "wa": core._clean(round(float(wa), 4)) if wa is not None else None,
            "category_avgs": {
                cat: core._clean(round(float(db_loader._weighted_cat_avg(sc, genre, cat, gcw)), 4))
                for cat in db_loader.CATEGORY_OF_INTEREST
            },
            "components": {cat: {c: core._clean(r["scores"].get(c)) for c in comps}
                           for cat, comps in cat_comps.items()},
        })
    return {"reads": out}


# ── Notes (PRIVATE — see db_write's book_notes block) ───────────────────────
# Tenant-scoped like every route, and deliberately NOT delegated by the public
# profile routes (profiles.py): a reader's notes reach only that reader.
class NoteRequest(BaseModel):
    kind: str
    title: str
    note: str
    read_id: Optional[str] = None


@router.get("/api/notes")
def get_notes(kind: str, title: str, user_id: str = Depends(auth.get_current_user_id)):
    """The reader's notes on one book: {note (current read), reads: {read_id: note}}."""
    if kind not in ("fiction", "nonfiction"):
        raise HTTPException(status_code=422, detail="Unknown kind.")
    return db_write.get_book_notes(kind, title, user_id=user_id)


@router.put("/api/notes")
def put_note(req: NoteRequest, user_id: str = Depends(auth.get_current_user_id)):
    """Save (or, blank, clear) a note on a book's current read or one earlier read."""
    _run_write(db_write.set_book_note, req.kind, req.title, req.note,
               read_id=req.read_id, user_id=user_id)
    return {"ok": True}


# ── Did not finish (see db_write's book_dnf block) ──────────────────────────
# Own tenant only, never delegated by the public profile routes: the list
# carries the reader's PRIVATE reason.
class DnfRequest(BaseModel):
    kind: str
    title: str
    year: int
    month: Optional[int] = None
    progress_pct: Optional[float] = None
    reason: Optional[str] = None


@router.post("/api/dnf")
def mark_dnf(req: DnfRequest, user_id: str = Depends(auth.get_current_user_id)):
    """Mark an unrated to-read book did-not-finish (keeps its prediction)."""
    _run_write(db_write.mark_dnf, req.kind, req.title, req.year, month=req.month,
               progress_pct=req.progress_pct, reason=req.reason, user_id=user_id)
    return {"ok": True}


@router.delete("/api/dnf")
def unmark_dnf(kind: str, title: str, user_id: str = Depends(auth.get_current_user_id)):
    """Move a DNF book back to To-Read."""
    _run_write(db_write.unmark_dnf, kind, title, user_id=user_id)
    return {"ok": True}


@router.get("/api/dnf")
def list_dnf(user_id: str = Depends(auth.get_current_user_id)):
    """The reader's DNF shelf, newest first, each with its kept prediction (the
    engine's roll-up of the stored predicted components, at today's weights —
    the same call as the reads history) and the private reason."""
    rows = db_write.list_dnf(user_id=user_id)
    if not rows:
        return {"books": []}
    reasons = db_write.dnf_reasons(user_id=user_id)
    meta = {}
    con = db_backend.connect(db_write.DB, readonly=True)
    try:
        for kind, table, comps in (("fiction", "recommendations", db_write.FICTION_COMPONENTS),
                                   ("nonfiction", "nonfiction_recommendations",
                                    db_write.NONFICTION_COMPONENTS)):
            cols = ", ".join(f'"{c}"' for c in comps)
            for r in con.execute(f"SELECT title, author, genre, {cols} FROM {table} "
                                 f"WHERE done=0 AND user_id=?", (user_id,)):
                meta[(kind, r[0])] = (r[1], r[2], dict(zip(comps, r[3:])))
    finally:
        con.close()
    engines = {}
    out = []
    for d in rows:
        author, genre, comps = meta.get((d["kind"], d["title"]), ("", "", {}))
        sc = {c: float(v) for c, v in comps.items() if v is not None and float(v) > 0}
        wa = None
        if sc:
            try:
                if d["kind"] == "fiction":
                    gw, gcw = engines.setdefault("f", core._get_engine(user_id)[1:3])
                    if core._rp is not None:
                        wa = core._rp._wa_from_components(sc, (genre or "").strip(), gw, gcw)
                else:
                    gw, gcw = engines.setdefault("n", core._get_nf_engine(user_id)[1:3])
                    wa, _ = core.nfe.wa_from_components(sc, genre or "Nonfiction", gw, gcw)
            except Exception:
                wa = None
        out.append({**d, "author": author or "", "genre": genre or "",
                    "predicted_wa": core._clean(round(float(wa), 2)) if wa is not None else None,
                    "reason": reasons.get((d["kind"], d["title"]))})
    return {"books": out}


# ── Reading dates (manual edit; see db_write's reading_dates block) ─────────
class ReadingDatesRequest(BaseModel):
    kind: str
    title: str
    started_on: Optional[str] = None
    finished_on: Optional[str] = None


@router.put("/api/reading-dates")
def put_reading_dates(req: ReadingDatesRequest, user_id: str = Depends(auth.get_current_user_id)):
    """Set or clear the exact start / finish days of a book's current read."""
    _run_write(db_write.set_reading_dates, req.kind, req.title, req.started_on, req.finished_on,
               user_id=user_id)
    return {"ok": True,
            "reading_days": db_write.reading_days(req.started_on or None, req.finished_on or None)}


# ── Reading now (several books at once; see db_write's READING NOW block) ──
class ReadingNowRequest(BaseModel):
    kind: str
    title: str


@router.post("/api/reading-now")
def start_reading(req: ReadingNowRequest, user_id: str = Depends(auth.get_current_user_id)):
    """Start reading a to-read book today (takes it out of Up Next)."""
    _run_write(db_write.start_reading, req.kind, req.title, user_id=user_id)
    return {"ok": True}


@router.delete("/api/reading-now")
def stop_reading(kind: str, title: str, user_id: str = Depends(auth.get_current_user_id)):
    """Stop reading a book (it stays on To-Read)."""
    _run_write(db_write.stop_reading, kind, title, user_id=user_id)
    return {"ok": True}


@router.get("/api/reading-now")
def list_reading_now(user_id: str = Depends(auth.get_current_user_id)):
    """The caller's books being read, per track: [{title, started_on}]. Own
    account only (not delegated by the public profile routes)."""
    return {k: [{"title": t, "started_on": s} for t, s in db_write.reading_now(k, user_id=user_id)]
            for k in ("fiction", "nonfiction")}


# ── Page counts (Open Library; see db_write's PAGE COUNTS block) ──
class PagesRequest(BaseModel):
    kind: str
    title: str
    pages: Optional[int] = None


@router.put("/api/pages")
def put_pages(req: PagesRequest, user_id: str = Depends(auth.get_current_user_id)):
    """The reader's own page count for a book (blank clears it)."""
    _run_write(db_write.set_book_pages, req.kind, req.title, req.pages, user_id=user_id)
    return {"ok": True}


@router.post("/api/pages/fill")
def fill_pages(user_id: str = Depends(auth.get_current_user_id)):
    """Look up page counts for books that have never been looked up, in the
    background. Cheap when nothing is missing."""
    from backend import pages_fill
    return pages_fill.start_fill(user_id)
