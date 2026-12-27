"""
backend/routers/nonfiction.py — The nonfiction track: library, tiers, series, timeline, stats, research, Discover and TBR.

Split out of backend/main.py. Shared state and helpers are read as
`core.<name>` so a rebinding in backend.core is seen here.
"""

from backend import core  # first: runs the shared setup (sys.path, os.chdir)
import spend_cap
import io
import contextlib
import datetime
import db_backend
from fastapi import APIRouter, HTTPException, Depends, Request
from pydantic import BaseModel, Field
from typing import Optional
import db_write
import user_weights
import score_anchors as sa
import views as views_mod
import nonfiction_engine as nfe
import auth
import timeline_month

router = APIRouter()


# ── Nonfiction weights (same shape, separate track / engine) ──────────────────
@router.get("/api/nonfiction/weights")
def get_nonfiction_weights(user_id: str = Depends(auth.get_current_user_id)):
    """The caller's effective nonfiction genre + component weights (Quality/
    Aesthetics/Theme), for the weights editor. Read-only."""
    return user_weights.effective_weights_nf(user_id)


@router.put("/api/nonfiction/weights/genre/{genre}")
def put_nonfiction_genre_weights(genre: str, req: core.GenreWeightsRequest,
                                 user_id: str = Depends(auth.get_current_user_id)):
    """Override the nonfiction category weights for one genre. Normalized to 1.0."""
    if not db_write.set_nonfiction_genre_weights(genre, req.weights, user_id=user_id):
        raise HTTPException(
            status_code=422,
            detail=f"Could not set nonfiction category weights for '{genre}'. "
                   "Provide Quality/Aesthetics/Theme as non-negative numbers.")
    core._invalidate_nf_engine(user_id)
    return {"ok": True}


@router.put("/api/nonfiction/weights/component/{genre}/{category}")
def put_nonfiction_component_weights(genre: str, category: str,
                                     req: core.ComponentWeightsRequest,
                                     user_id: str = Depends(auth.get_current_user_id)):
    """Override the within-category nonfiction component weights for one
    (genre, category). Must supply exactly that group's components; normalized."""
    if not db_write.set_nonfiction_component_weights(genre, category, req.weights,
                                                     user_id=user_id):
        raise HTTPException(
            status_code=422,
            detail=f"Could not set nonfiction component weights for '{genre}' / {category}. "
                   "Supply exactly that category's components as non-negative numbers.")
    core._invalidate_nf_engine(user_id)
    return {"ok": True}


@router.post("/api/nonfiction/weights/reset")
def post_reset_nonfiction_weights(req: core.ResetWeightsRequest,
                                  user_id: str = Depends(auth.get_current_user_id)):
    """Revert the caller's nonfiction weight overrides to the global defaults."""
    if not db_write.reset_nonfiction_weights(user_id=user_id, genre=req.genre,
                                             category=req.category):
        raise HTTPException(status_code=422, detail="Could not reset nonfiction weights.")
    core._invalidate_nf_engine(user_id)
    return {"ok": True}


@router.post("/api/nonfiction/weights/genre")
def post_add_nonfiction_genre(req: core.AddGenreRequest,
                              user_id: str = Depends(auth.get_current_user_id)):
    """Create a PRIVATE nonfiction genre for the caller."""
    if not db_write.add_nonfiction_genre(req.name, req.weights, user_id=user_id,
                                         component_weights=req.components):
        raise HTTPException(
            status_code=422,
            detail=f"Could not add nonfiction genre “{req.name}”. It may already exist, "
                   "or the category weights are missing/invalid.")
    core._invalidate_nf_engine(user_id)
    return {"ok": True}


@router.patch("/api/nonfiction/weights/genre/{genre}")
def patch_nonfiction_genre_name(genre: str, req: core.RenameGenreRequest,
                                user_id: str = Depends(auth.get_current_user_id)):
    """Rename one of the caller's PRIVATE nonfiction genres (books follow)."""
    if not db_write.rename_nonfiction_user_genre(genre, req.name, user_id=user_id):
        raise HTTPException(
            status_code=422,
            detail=f"Could not rename “{genre}”. It must be one of your own genres, and "
                   "the new name can't already be in use or contain a slash.")
    core._invalidate_nf_engine(user_id)
    return {"ok": True}


@router.delete("/api/nonfiction/weights/genre/{genre}")
def delete_nonfiction_genre(genre: str,
                            user_id: str = Depends(auth.get_current_user_id)):
    """Delete one of the caller's PRIVATE nonfiction genres."""
    if not db_write.delete_nonfiction_user_genre(genre, user_id=user_id):
        raise HTTPException(
            status_code=422,
            detail=f"Could not delete nonfiction genre “{genre}”. It must be one of your "
                   "own genres with no books or predictions assigned to it.")
    core._invalidate_nf_engine(user_id)
    return {"ok": True}


# ═════════════════════════════════════════════════════════════════════════════
# NONFICTION — parallel endpoints over the SEPARATE nonfiction engine/table.
# Same JSON shapes as the fiction endpoints (so the frontend reuses the same
# components by `kind`), with two differences the frontend keys off: nonfiction
# carries `total_average` and is ranked/tiered by it (not WA), and the category
# set is Quality / Aesthetics / Theme. Never touches the fiction engine.
# ═════════════════════════════════════════════════════════════════════════════

NF_CAT_ORDER = nfe.NONFICTION_CATEGORY_ORDER  # ["Quality", "Aesthetics", "Theme"]


def _nf_book_dict(row, cat_components, snum_map, month_map=None, earlier=None, dates=None):
    """Shape one nonfiction row like the fiction book dict, plus total_average."""
    wa = row.get("WA")
    book = {
        "title": row["Book"],
        "author": row["Author"],
        "genre": row["Genre"],
        "series": row.get("Series") or "",
        "series_number": snum_map.get((row["Book"] or "").strip().lower()),
        "words": core._clean(row.get("Words")),
        "year": core._clean(row.get("Year")),
        "year_read": core._clean(row.get("Year")),
        "read_month": (month_map or {}).get((row["Book"] or "").strip().lower()),
        "earlier_reads": (earlier or {}).get(row["Book"], []),
        **core._dates_fields(dates or {}, row["Book"]),
        "wa": core._clean(round(float(wa), 4)) if wa is not None and wa == wa else None,
        "total_average": core._clean(round(float(row["Total Average"]), 4))
        if row["Total Average"] == row["Total Average"] else None,
        "components": {},
        "category_avgs": {
            cat: core._clean(round(float(row.get("W" + cat, 0) or 0), 4))
            for cat in NF_CAT_ORDER
        },
    }
    for cat in NF_CAT_ORDER:
        book["components"][cat] = {}
        for comp in cat_components.get(cat, []):
            v = row.get(comp)
            book["components"][cat][comp] = core._clean(
                round(float(v), 2) if v is not None and v == v else None
            )
    return book


@router.get("/api/nonfiction/books")
def get_nf_books(user_id: str = Depends(auth.get_current_user_id)):
    """All nonfiction books, ranked by Total Average (the workbook's nonfiction
    ranking). Carries both `total_average` and the Quality-lean `wa`."""
    books, gw, gcw = core._get_nf_engine(user_id)
    bt = nfe.add_total_average(books)
    cat_components = books.attrs["category_components"]
    snum_map = core._series_number_map("nonfiction_books", user_id)
    month_map = core._read_month_map(user_id, "nonfiction_books")
    earlier = db_write.earlier_reads_by_title("nonfiction", user_id=user_id)
    dates = db_write.reading_dates_by_title("nonfiction", user_id=user_id)
    result = [_nf_book_dict(row, cat_components, snum_map, month_map, earlier, dates)
              for _, row in bt.iterrows()]
    result.sort(key=lambda b: (b["total_average"] is not None,
                               b["total_average"] or 0.0), reverse=True)
    pages = db_write.pages_by_title("nonfiction", user_id=user_id)
    for i, b in enumerate(result):
        b["rank"] = i + 1
        b["pages"] = pages.get(b["title"])
    return {
        "books": result,
        "genres": sorted({b["genre"] for b in result if b["genre"]}),
        "category_order": list(NF_CAT_ORDER),
    }


@router.get("/api/nonfiction/tiers")
def get_nf_tiers(user_id: str = Depends(auth.get_current_user_id)):
    """Nonfiction tier list, banded by Total Average (reuses the fiction
    thresholds: S+ >= 9.5, then 9/15/25/25/15/10% percentiles)."""
    books, gw, gcw = core._get_nf_engine(user_id)
    bt = nfe.add_total_average(books)
    cat_components = books.attrs["category_components"]
    snum_map = core._series_number_map("nonfiction_books", user_id)
    if bt.empty:
        return {"books": [], "tier_counts": {}, "tier_order": views_mod.TIER_ORDER,
                "category_order": list(NF_CAT_ORDER)}
    tiered = nfe.tier_bands(bt, "Total Average", 9.5)
    result = []
    for i, (_, row) in enumerate(tiered.iterrows()):
        b = _nf_book_dict(row, cat_components, snum_map)
        b["rank"] = i + 1
        b["tier"] = row["Tier"]
        result.append(b)
    counts = {t: sum(1 for b in result if b["tier"] == t) for t in views_mod.TIER_ORDER}
    return {
        "books": result,
        "tier_counts": counts,
        "tier_order": views_mod.TIER_ORDER,
        "category_order": list(NF_CAT_ORDER),
    }


@router.get("/api/nonfiction/series")
def get_nf_series(user_id: str = Depends(auth.get_current_user_id)):
    """Nonfiction series rollup (ranked by Avg Total Average). Normally empty —
    nonfiction has no series yet."""
    books = core._get_nf_engine(user_id)[0]
    sa = nfe.series_aggregate(books)
    if sa.empty:
        return {"series": []}
    result = []
    for _, row in sa.iterrows():
        result.append({
            "rank": int(row["Rank"]),
            "series": row["Series"],
            "author": row["Author"],
            "genre": "Nonfiction",
            "books": int(row["Books"]),
            "avg_wa": core._clean(round(float(row["Avg WA"]), 2)),
            "adjusted_wa": core._clean(round(float(row["Avg Total Average"]), 3)),
            "avg_total_average": core._clean(round(float(row["Avg Total Average"]), 2)),
        })
    return {"series": result}


@router.get("/api/nonfiction/series/tiers")
def get_nf_series_tiers(user_id: str = Depends(auth.get_current_user_id)):
    """Nonfiction series tier list. Normally empty (no nonfiction series yet)."""
    books = core._get_nf_engine(user_id)[0]
    sa = nfe.series_aggregate(books)
    if sa.empty:
        return {"series": [], "tier_order": views_mod.TIER_ORDER, "tier_counts": {}}
    tiered = nfe.tier_bands(sa.rename(columns={"Avg Total Average": "Total Average"}),
                            "Total Average", 9.0, s_cutoff=views_mod.SERIES_S_CUTOFF)
    result = []
    for _, row in tiered.iterrows():
        result.append({
            "series": row["Series"], "author": row["Author"], "genre": "Nonfiction",
            "books": int(row["Books"]),
            "avg_wa": core._clean(round(float(row["Avg WA"]), 2)),
            "adjusted_wa": core._clean(round(float(row["Total Average"]), 3)),
            "avg_total_average": core._clean(round(float(row["Total Average"]), 2)),
            "tier": row["Tier"],
        })
    return {"series": result, "tier_order": views_mod.TIER_ORDER,
            "tier_counts": nfe.tier_counts(tiered)}


@router.get("/api/nonfiction/timeline")
def get_nf_timeline(user_id: str = Depends(auth.get_current_user_id)):
    """Per-year AND per-month nonfiction timeline (Quality/Aesthetics/Theme). The
    per-month breakdown covers nonfiction books with a read_month."""
    books = core._get_nf_engine(user_id)[0]
    cats = list(NF_CAT_ORDER)
    if len(books) == 0:  # brand-new tenant: nfe.timeline indexes 'Year'
        return {"rows": [], "months": [], "categories": cats}
    books, month_map = core._with_earlier_reads(
        books, core._read_month_map(user_id, "nonfiction_books"), "nonfiction", user_id)
    tl = nfe.timeline(books)
    if tl.empty:
        return {"rows": [], "months": [], "categories": cats}
    rows = []
    for _, row in tl.iterrows():
        rec = {
            "year": int(row["Year"]),
            "books": int(row["Books"]),
            "avg_wa": core._clean(round(float(row["Avg WA"]), 2)),
            "avg_words": None,
        }
        for cat in cats:
            rec[cat.lower()] = core._clean(round(float(row[cat]), 2)) if row[cat] == row[cat] else None
        rows.append(rec)
    months = timeline_month.by_month(
        books,
        month_map,
        nfe.category_average,
        nfe.total_average,
        nfe._category_components(books),
        cats,
    )
    core._unmark_reads(months, core._reread_titles("nonfiction", user_id),
                       db_write.reading_dates_by_title("nonfiction", user_id=user_id))
    return {"rows": rows, "months": months,
            "month_books": core._with_month_pages(core._split_month_books(months), "nonfiction", user_id),
            "categories": cats}


@router.get("/api/nonfiction/reading/stats")
def get_nf_reading_stats(user_id: str = Depends(auth.get_current_user_id)):
    """Nonfiction reading stats. by_genre is omitted (no nonfiction genre
    taxonomy yet); by_author carries the breakdown."""
    books = core._get_nf_engine(user_id)[0]
    rs = nfe.reading_stats(books)
    s = rs["summary"]
    per_year = []
    for _, row in rs["per_year"].iterrows():
        per_year.append({
            "year": int(row["Year"]), "books": int(row["Books"]),
            "avg_wa": core._clean(round(float(row["Avg WA"]), 2)),
            "avg_total_average": core._clean(round(float(row["Avg Total Average"]), 2)),
            "avg_words": None,
        })
    by_author = []
    for _, row in rs["by_author"].iterrows():
        by_author.append({
            "author": row["Author"], "books": int(row["Books"]),
            "avg_wa": core._clean(round(float(row["Avg WA"]), 2)),
        })
    return {
        "summary": {
            "total_books": s["total_books"],
            "avg_wa": core._clean(round(s["avg_wa"], 2)) if s["avg_wa"] == s["avg_wa"] else None,
            "avg_total_average": core._clean(round(s["avg_total_average"], 2))
            if s["avg_total_average"] == s["avg_total_average"] else None,
            "avg_words": core._clean(round(s["avg_words"], 0)) if s["avg_words"] == s["avg_words"] else None,
        },
        "per_year": per_year,
        "by_genre": [],
        "by_author": by_author,
    }


@router.get("/api/nonfiction/reading/status")
def get_nf_reading_status(user_id: str = Depends(auth.get_current_user_id)):
    """Nonfiction reading status. currently-reading / reading-next come from the
    nonfiction_books.status column (there is no nonfiction queue); last_read is
    the most recently added nonfiction book."""
    books = core._get_nf_engine(user_id)[0]
    bt = nfe.add_total_average(books)
    total = int(len(bt))
    ta_vals = bt["Total Average"].values
    snum = core._series_number_map("nonfiction_books", user_id)

    def slot_for(title):
        if not title:
            return None
        m = bt[bt["Book"].str.strip().str.lower() == title.strip().lower()]
        if m.empty:
            return None
        r = m.iloc[0]
        tav = float(r["Total Average"])
        return {
            "title": r["Book"], "author": str(r["Author"]), "genre": str(r["Genre"]),
            "series": str(r.get("Series") or ""),
            "series_number": snum.get((r["Book"] or "").strip().lower()),
            "has_prediction": False,
            "wa": core._clean(round(float(r["WA"]), 2)) if r["WA"] == r["WA"] else None,
            "total_average": core._clean(round(tav, 2)),
            "rank": int((ta_vals > tav).sum() + 1),
            "total": total,
            "category_avgs": {cat: core._clean(round(float(r.get("W" + cat, 0) or 0), 2))
                              for cat in NF_CAT_ORDER},
        }

    con = db_backend.connect(db_write.DB, readonly=True)
    try:
        cur = con.execute("SELECT title FROM nonfiction_books "
                          "WHERE status='currently-reading' AND user_id=? LIMIT 1",
                          (user_id,)).fetchone()
        nxt = con.execute("SELECT title FROM nonfiction_books "
                          "WHERE status='reading-next' AND user_id=? LIMIT 1",
                          (user_id,)).fetchone()
        last = con.execute("SELECT title FROM nonfiction_books "
                           "WHERE user_id=? ORDER BY id DESC LIMIT 1",
                           (user_id,)).fetchone()
        queue = [t for (t,) in con.execute(
            "SELECT title FROM nonfiction_read_queue WHERE user_id=? ORDER BY position", (user_id,))]
        # Reading now: unread to-read books with a pending start (several at once).
        now = db_write.reading_now("nonfiction", user_id=user_id)
        _, gw, gcw = core._get_nf_engine(user_id)[:3]
        comps = db_write.NONFICTION_COMPONENTS
        cols = ", ".join(f'"{c}"' for c in comps)
        wa_vals = bt["WA"].values
        reading_now = []
        for t, started in now:
            r = con.execute(f"SELECT author, genre, series, series_number, words, {cols} FROM nonfiction_recommendations "
                            f"WHERE user_id=? AND title=? AND done=0", (user_id, t)).fetchone()
            if r is None:
                continue
            sc = {c: float(v) for c, v in zip(comps, r[5:]) if v is not None and float(v) > 0}
            wa, cat_avgs = nfe.wa_from_components(sc, r[1] or "Nonfiction", gw, gcw) if sc else (None, {})
            reading_now.append({
                "title": t, "author": r[0] or "", "genre": r[1] or "",
                "series": (r[2] or "").strip().strip("'\""), "series_number": core._norm_snum(r[3]),
                "words": int(r[4]) if r[4] else None,   # so "Rank it" pre-fills it
                "has_prediction": wa is not None,
                "wa": core._clean(round(float(wa), 2)) if wa is not None else None,
                "rank": int((wa_vals > wa).sum() + 1) if wa is not None else None,
                "total": total,
                "category_avgs": {k: core._clean(round(float(v), 2)) for k, v in (cat_avgs or {}).items()},
                **core._reading_now_fields(started),
            })
    finally:
        con.close()
    reading_set = {s["title"] for s in reading_now}
    nxt_title = next((t for t in queue if t not in reading_set), None)
    next_slot = None
    if nxt_title:
        nq = next((x for x in get_nf_read_queue(user_id=user_id)["recommendations"]
                   if x["title"] == nxt_title), None)
        if nq:
            next_slot = {"title": nq["title"], "author": nq.get("author") or "", "genre": nq.get("genre") or "",
                         "series": nq.get("series") or "", "series_number": nq.get("series_number"),
                         "words": nq.get("words") or None,
                         "has_prediction": nq.get("wa") is not None,
                         "wa": core._clean(round(float(nq["wa"]), 2)) if nq.get("wa") is not None else None,
                         "rank": nq.get("predicted_rank"), "total": total, "category_avgs": nq.get("category_avgs") or {}}
    return {
        "last_read": slot_for(last[0] if last else None),
        # The first book being read (older clients); else the legacy status row.
        "currently_reading": reading_now[0] if reading_now else slot_for(cur[0] if cur else None),
        "reading_now": reading_now,
        "reading_next": next_slot or slot_for(nxt[0] if nxt else None),
    }


class NonfictionAddRequest(BaseModel):
    title: str
    author: Optional[str] = None
    genre: Optional[str] = None
    scores: dict
    series: Optional[str] = None
    series_number: Optional[float] = None
    words: Optional[int] = None
    year_read: Optional[int] = None
    read_month: Optional[int] = None  # 1-12; left out = this month, null = not known


@router.post("/api/nonfiction/books")
def add_nf_book(req: NonfictionAddRequest,
                user_id: str = Depends(auth.get_current_user_id)):
    """Add a rated nonfiction book via db_write.add_nonfiction_book."""
    read_month = (req.read_month if "read_month" in req.model_fields_set
                  else datetime.date.today().month)
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            ok = db_write.add_nonfiction_book(
                title=req.title, author=req.author, genre=req.genre,
                scores=req.scores, series=req.series,
                series_number=req.series_number, words=req.words,
                year_read=req.year_read, read_month=read_month, user_id=user_id,
            )
    except db_write.ValidationError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        raise core._server_error(e)
    out = buf.getvalue().strip()
    if not ok or "✗" in out:
        raise HTTPException(status_code=422, detail=out.replace("✗", "").strip() or "Could not add book.")
    db_write.finish_reading_dates("nonfiction", req.title, req.year_read, read_month, user_id=user_id)
    core._invalidate_nf_engine(user_id)
    return {"ok": True, "message": out.replace("✓", "").strip(),
            "standing": core._saved_standing("nonfiction", req.title, user_id)}


class NonfictionScoresRequest(BaseModel):
    scores: dict


@router.post("/api/nonfiction/books/preview")
def preview_nf_book_wa(req: core.PreviewWARequest, user_id: str = Depends(auth.get_current_user_id)):
    """Nonfiction mirror of /api/books/preview (WA so far + rank today). Read-only."""
    books, gw, gcw = core._get_nf_engine(user_id)
    scores = core._preview_scores(req.scores, list(db_write.NONFICTION_COMPONENTS))
    wa, _ = nfe.wa_from_components(scores, req.genre or "Nonfiction", gw, gcw)
    out = core._rank_against(wa, books, exclude_title=req.title)
    # Nonfiction tiers band on Total Average (the nonfiction Tier List's score).
    total = nfe.total_average(scores, books.attrs.get("category_components", {}))
    if total == total and len(books):
        out.update(core._preview_tier(nfe.add_total_average(books), "Total Average", total,
                                 nfe.tier_bands, req.title))
    return out

@router.post("/api/nonfiction/books/{title}/scores")
def edit_nf_scores(title: str, req: NonfictionScoresRequest,
                   user_id: str = Depends(auth.get_current_user_id)):
    """Update component scores on a nonfiction book (recomputes its averages)."""
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            db_write.change_nonfiction_rating(title, req.scores, user_id=user_id)
    except db_write.ValidationError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        raise core._server_error(e)
    out = buf.getvalue().strip()
    if "✗" in out:
        raise HTTPException(status_code=422, detail=out.replace("✗", "").strip() or "Could not update scores.")
    core._invalidate_nf_engine(user_id)
    return {"ok": True, "message": out.replace("✓", "").strip()}


@router.post("/api/nonfiction/books/{title}/metadata")
def edit_nf_book_metadata(title: str, req: core.BookMetadataRequest,
                          user_id: str = Depends(auth.get_current_user_id)):
    """Edit a nonfiction book's metadata via db_write.update_book_metadata (same
    partial-update + rename-cascade behaviour as the fiction endpoint, over the
    nonfiction tables)."""
    report = core._update_metadata(title, "nonfiction_books", req, user_id)
    core._invalidate_nf_engine(user_id)
    return {"ok": True, "renamed_to": report["renamed_to"],
            "cascade": report["cascade"],
            "message": f"Updated metadata for “{report['renamed_to'] or title}”."}


@router.get("/api/nonfiction/valid-genres")
def get_nf_valid_genres(user_id: str = Depends(auth.get_current_user_id)):
    """Nonfiction genres valid for the metadata dropdown: the global set PLUS the
    caller's own private genres."""
    con = db_backend.connect(db_write.DB, readonly=True)
    genres = {r[0] for r in con.execute("SELECT genre FROM nonfiction_genre_weights")}
    genres |= {r[0] for r in con.execute(
        "SELECT DISTINCT genre FROM nonfiction_genre_weight_overrides WHERE user_id=?",
        (user_id,))}
    con.close()
    return sorted(genres)


_NF_META = ("title", "genre", "author", "series", "series_number", "words",
            "year_read", "read_month", "read_seq", "status")


def _nf_book_snapshot(user_id: str, title: str):
    """The `nonfiction_books` row delete_nonfiction_book removes, read first so
    the client can offer Undo. Only the stored inputs: the category averages,
    Total Average and WA are recomputed by add_nonfiction_book on restore."""
    cols = list(_NF_META) + list(db_write.NONFICTION_COMPONENTS)
    con = db_backend.connect(db_write.DB, readonly=True)
    try:
        row = con.execute(
            "SELECT " + ", ".join(f'"{c}"' for c in cols)
            + " FROM nonfiction_books WHERE user_id=? AND title=?", (user_id, title),
        ).fetchone()
    finally:
        con.close()
    if not row:
        return None
    vals = dict(zip(cols, row))
    snap = {k: core._clean(vals[k]) for k in _NF_META}
    snap["scores"] = {c: core._clean(vals[c]) for c in db_write.NONFICTION_COMPONENTS}
    return snap


@router.delete("/api/nonfiction/books/{title}")
def delete_nf_book(title: str,
                   user_id: str = Depends(auth.get_current_user_id)):
    """Permanently delete a nonfiction book via db_write.delete_nonfiction_book.
    Returns the deleted row as `restore`, for POST /api/nonfiction/books/restore."""
    snapshot = _nf_book_snapshot(user_id, title)
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            ok = db_write.delete_nonfiction_book(title, user_id=user_id)
    except Exception as e:
        raise core._server_error(e)
    out = buf.getvalue().strip()
    if not ok or "✗" in out:
        raise HTTPException(status_code=422, detail=out.replace("✗", "").strip() or "Could not delete book.")
    core._invalidate_nf_engine(user_id)
    return {"ok": True, "message": out.replace("✓", "").strip(), "restore": snapshot}


class RestoreNfBookRequest(BaseModel):
    title: str
    genre: Optional[str] = None
    author: Optional[str] = None
    scores: dict[str, Optional[float]]
    series: Optional[str] = None
    series_number: Optional[float] = None
    words: Optional[int] = None
    year_read: Optional[int] = None
    read_month: Optional[int] = None
    read_seq: Optional[int] = None
    status: Optional[str] = None


@router.post("/api/nonfiction/books/restore")
def restore_nf_book(req: RestoreNfBookRequest,
                    user_id: str = Depends(auth.get_current_user_id)):
    """Undo a nonfiction delete: add_nonfiction_book with the deleted row's
    inputs, then set_nonfiction_read_seq. Nothing else is touched."""
    from backend.routers.books import _run_write
    scores = {c: v for c, v in req.scores.items() if v is not None}
    _run_write(
        db_write.add_nonfiction_book, req.title, author=req.author, genre=req.genre,
        scores=scores, series=req.series or None, series_number=req.series_number,
        words=req.words, year_read=req.year_read, read_month=req.read_month,
        status=req.status or "finished", require_scores=False, user_id=user_id,
    )
    if req.read_seq is not None:
        _run_write(db_write.set_nonfiction_read_seq, req.title, req.read_seq, user_id=user_id)
    core._invalidate_nf_engine(user_id)
    return {"ok": True}


@router.post("/api/nonfiction/reading/set-year")
def set_nf_year(req: core.SetYearRequest,
                user_id: str = Depends(auth.get_current_user_id)):
    """Set year_read on a nonfiction book."""
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            ok = db_write.set_nonfiction_year_read(req.title, req.year, user_id=user_id)
    except Exception as e:
        raise core._server_error(e)
    out = buf.getvalue().strip()
    if not ok:
        raise HTTPException(status_code=422, detail=out.replace("✗", "").strip() or "Could not set year.")
    core._invalidate_nf_engine(user_id)
    return {"ok": True, "message": out.replace("✓", "").strip()}


class NonfictionResearchRequest(BaseModel):
    title: core._CleanText
    author: core._CleanText
    genre: Optional[str] = None
    # Explicit no-cache refresh (parity with the fiction ResearchRequest.force):
    # skip both cache layers, re-research, and overwrite this one entry.
    force: bool = False


@router.post("/api/nonfiction/predict/research")
def predict_nf_research(req: NonfictionResearchRequest, request: Request,
                        user_id: str = Depends(auth.get_current_user_id)):
    """Grounded nonfiction prediction: one LLM call (or cache hit) scores the 12
    components, then they roll up through the SAME nonfiction math (category
    averages, Quality-lean WA, Total Average) and are ranked by Total Average
    against the rated nonfiction books. Always low-confidence at n=6.

    Returns the fiction-shaped superset the shared Predict UI consumes — grounding
    counts, from_cache, and the (empty) blurb/series fields fiction carries. There
    is NO served interval at all: nonfiction has no residual table, and the
    regression guard forbids a variance-derived substitute (CLAUDE.md)."""
    core._rate_limit(request, "llm", **core._RL_LLM, user_id=user_id)
    if core._nr is None:
        raise HTTPException(status_code=500, detail="nonfiction_research not available")
    eff_genre = req.genre or "Nonfiction"
    cache = core._rp.load_cache(core._nr.NF_CACHE)
    try:
        data = core._get_nf_engine(user_id)
        r = core._nr.research_and_predict(req.title, req.author, eff_genre,
                                     data=data, cache=cache, force=req.force,
                                     # The reader's own prose→number scale, applied
                                     # to the raw vector before the roll-up (the
                                     # fiction path does the same in
                                     # _build_research_response).
                                     anchors=sa.load_anchors(user_id))
        core._rp.save_cache(cache, core._nr.NF_CACHE)
    except core._rp.AuthorConflict as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    except FileNotFoundError:
        raise HTTPException(status_code=503,
                            detail="apikey.txt not found — add your Anthropic API key.")
    except Exception as e:
        raise core._server_error(e, "Research failed")
    cat_components = data[0].attrs["category_components"]
    grouped = {
        cat: {c: core._clean(round(float(r["scores"][c]), 2))
              for c in cat_components.get(cat, []) if c in r["scores"]}
        for cat in NF_CAT_ORDER
    }
    return {
        "title": r["title"], "author": r["author"], "genre": "Nonfiction",
        "components": grouped,
        "category_avgs": {k: core._clean(round(float(v), 2)) for k, v in r["cat_avgs"].items()},
        "wa": core._clean(round(float(r["wa"]), 4)),
        "total_average": core._clean(round(float(r["total_average"]), 4)),
        "tier": core.views_mod.tier_for(r["total_average"]),
        "rank": r["rank"], "total": r["n"],
        "confidence": r["confidence"], "low_confidence": True,
        "category_order": list(NF_CAT_ORDER),
        # Fiction-shaped parity fields (the shared card reads these). Nonfiction has
        # no web-grounding path and no residual table, so sourcing is always memory,
        # no hybrid upgrade is offered, and no interval is attached.
        "n_genre": r["n_genre"], "n_author": r["n_author"],
        "from_cache": r["from_cache"], "words": None,
        "series": "", "series_number": None,
        "blurb": "", "keywords": "",
        "sourcing": "memory", "hybrid_available": False,
        "genre_auto_detected": False,
    }


class NonfictionDiscoverRequest(BaseModel):
    request: core._CleanQuery
    n: Optional[int] = None
    series: bool = False          # the reader chose "A series" on Predict


@router.post("/api/nonfiction/discover/candidates")
def discover_nf_candidates(req: NonfictionDiscoverRequest, request: Request,
                           user_id: str = Depends(auth.get_current_user_id)):
    """Brainstorm nonfiction candidates for a free-text request (one cheap Sonnet
    call), excluding books already in your nonfiction library or TBR."""
    core._rate_limit(request, "llm", **core._RL_LLM, user_id=user_id)
    if core._nr is None:
        raise HTTPException(status_code=500, detail="nonfiction_research not available")
    request = (req.request or "").strip()
    if not request:
        raise HTTPException(status_code=422, detail="Enter a request.")
    con = db_backend.connect(db_write.DB, readonly=True)
    try:
        rows = con.execute(
            "SELECT title, author FROM nonfiction_books WHERE user_id=? "
            "UNION ALL SELECT title, author FROM nonfiction_recommendations WHERE user_id=?",
            (user_id, user_id)).fetchall()
    finally:
        con.close()
    have = {t.strip().lower() for t, _ in rows if t}
    nf_cache = core._rp.load_cache(core._nr.NF_CACHE)
    if req.n in (None, 1) and not req.series:
        works = [(t, a, "Nonfiction") for t, a in rows]
        works.extend((t, e["author"], "Nonfiction") for t, e in nf_cache.items() if e.get("author"))
        try:
            match = core._rp.local_work(request, works, nf_cache, core._nr.NF_CACHE)
        except core._rp.AuthorConflict as exc:
            raise HTTPException(status_code=409, detail=str(exc))
        if match:
            return {"candidates": [match], "request": request, "note": "", "sources": []}
    spend_cap.require(user_id)
    try:
        client = core._rp.get_client()
    except FileNotFoundError:
        raise HTTPException(status_code=503,
                            detail="apikey.txt not found — add your Anthropic API key.")
    except Exception as e:
        raise HTTPException(status_code=503, detail="The prediction service is temporarily unavailable.")
    try:
        # Avoidance moved INTO the generator so an explicit single-book request
        # can be guaranteed as a candidate even when it's already in library/TBR.
        import series_lookup
        found, is_series = series_lookup.discover(
            core, client, request, ["Nonfiction"], [t for t, _ in rows],
            lambda llm: core._nr.discover_nonfiction_candidates(
                request, n=req.n, client=llm, avoid_titles=have),
            as_series=req.series)
    except HTTPException:
        raise
    except Exception as e:
        raise core._server_error(e, "Candidate generation failed")
    # Flag which candidates are already researched (free to score), so the table
    # shows cached/new like fiction. File cache only (cheap, no per-candidate DB
    # round-trip) — the durable store is still consulted at score time, matching
    # the fiction discover flow.
    cands = found["candidates"] if is_series else found
    for c in cands:
        c["cached"] = core._rl.cache_lookup(nf_cache, c.get("title", "")) is not None
    note = "" if cands else "Every suggestion is already in your library or TBR — try a different request."
    if is_series:
        for c in cands:
            c["genre"] = "Nonfiction"
        note = found["note"]
    return {"candidates": cands, "request": request, "note": note,
            "sources": found.get("sources", []) if is_series else []}


# ─── Nonfiction TBR (recommendations + read queue) ───────────────────────────

@router.get("/api/nonfiction/read-queue")
def get_nf_read_queue(user_id: str = Depends(auth.get_current_user_id)):
    """Not-done nonfiction recommendations with components, category averages,
    predicted WA (computed on read), predicted rank by WA, and a DIRECTIONAL
    prediction interval + upside (mirrors the fiction read-queue). The interval is a
    small-sample CONFORMAL band (empirical P80 of the nonfiction leave-one-out |WA
    error|), NOT a ±sd band, and is labeled directional — nonfiction has too few
    rated books to calibrate it. Omitted when the library is too small to fit one."""
    books, gw, gcw = core._get_nf_engine(user_id)
    bt = nfe.add_total_average(books)
    rated_wa = bt["WA"].values

    # DIRECTIONAL served-interval half-width — one empirical-P80 width for the whole
    # library (no author-density buckets at n≈6). Best-effort: any failure just omits
    # the interval (a width is never invented). See nonfiction_walkforward.
    hw, hw_n = None, 0
    if core._nfw is not None:
        try:
            hw, hw_n = core._nfw.interval_half_width(data=(books, gw, gcw))
        except Exception:
            hw = None

    COMPONENTS = db_write.NONFICTION_COMPONENTS
    comp_cols = ", ".join(f'"{c}"' for c in COMPONENTS)
    con = db_backend.connect(db_write.DB, readonly=True)   # SELECT only
    rows = con.execute(
        f'SELECT title, author, genre, series, series_number, words, blurb, keywords, {comp_cols} '
        f'FROM nonfiction_recommendations WHERE done=0 AND user_id=?',
        (user_id,)
    ).fetchall()
    con.close()
    dnf = db_write.dnf_titles("nonfiction", user_id=user_id)   # off To-Read while DNF
    rows = [r for r in rows if r[0] not in dnf]

    # Where each book would land in the nonfiction Tier List today. That list bands
    # on nonfiction_engine.total_average (plain component means), so the tier is
    # keyed off the same function — not the weighted `total_average` field below.
    tier_of = core._tier_lookup(bt, "Total Average", nfe.tier_bands)
    nf_cat_comps = books.attrs.get("category_components", {})

    result = []
    for r in rows:
        title, author, genre, series, series_number, words, blurb, keywords = r[:8]
        comp_vals = dict(zip(COMPONENTS, r[8:]))
        wa, cat_avgs = nfe.wa_from_components(comp_vals, genre or "Nonfiction", gw, gcw)
        present = [v for v in cat_avgs.values() if v == v]
        total = sum(present) / len(present) if present else float("nan")
        rec = {
            "title": (title or "").strip(),
            "author": (author or "").strip(),
            "genre": genre or "Nonfiction",
            "series": (series or "").strip().strip("'\""),
            "series_number": core._norm_snum(series_number),
            "words": words,
            "blurb": blurb or "",
            "keywords": keywords or "",
            "components": {c: core._clean(float(v)) if v is not None else None
                           for c, v in comp_vals.items()},
            "category_avgs": {k: core._clean(round(float(v), 4)) for k, v in cat_avgs.items()},
            "wa": core._clean(round(float(wa), 4)) if wa == wa else None,
            "total_average": core._clean(round(float(total), 4)) if total == total else None,
            # Rank by WA (matches nfe.rank_table, the WA-primary nonfiction ranking).
            "predicted_rank": int((rated_wa > wa).sum() + 1) if wa == wa else None,
        }
        # Directional interval + upside, centred on the predicted WA (0–10 clamped),
        # only when a half-width was fit and the WA is real.
        if hw is not None and wa == wa:
            rec["wa_low"] = round(max(0.0, wa - hw), 4)
            rec["wa_high"] = round(min(10.0, wa + hw), 4)
            rec["upside"] = round(min(10.0, wa + core.UPSIDE_FRAC * hw), 4)
            rec["interval_label"] = f"directional · n={hw_n}"
        rec.update(tier_of(nfe.total_average(comp_vals, nf_cat_comps)) or {})
        result.append(rec)
    result.sort(key=lambda b: (b["wa"] is not None, b["wa"] or 0.0), reverse=True)
    pages = db_write.pages_by_title("nonfiction", user_id=user_id)
    for r in result:
        r["pages"] = pages.get(r["title"])
    return {"recommendations": result, "genres": []}


@router.post("/api/nonfiction/recommendations/{title}/repredict")
def repredict_nf_recommendation(title: str, request: Request,
                                user_id: str = Depends(auth.get_current_user_id)):
    """GRANULAR re-prediction for ONE unread nonfiction book.

    Deliberately NOT the same operation as its fiction sibling, because the two
    tracks predict differently. Fiction re-prediction is worth doing for free: its
    stored scores come from a correction trained on the reader's rated library, so
    they move as the library grows. Nonfiction has NO correction layer — its stored
    scores are the research vector under the reader's anchors, independent of the
    library — so the cached path would return an identical vector every time.

    This therefore FORCES a fresh research call (force=True), which is the only
    thing that genuinely re-predicts a nonfiction book. That means it always spends
    one Opus call: no cache-hit fast path exists here, unlike /api/predict/research.
    Owner decision, 2026-08-14. Same LLM rate-limit bucket accordingly.

    No delta_log row is written (the table is fiction-shaped) and no interval is
    returned (nonfiction has no residual table). 404 if the title is not on this
    reader's active nonfiction TBR."""
    core._rate_limit(request, "llm", **core._RL_LLM, user_id=user_id)
    spend_cap.require(user_id)
    if core._repred is None or core._nr is None or core._rp is None:
        raise HTTPException(status_code=503,
                            detail="Re-prediction is unavailable on this deployment.")
    try:
        data = core._get_nf_engine(user_id)
    except Exception as e:
        raise core._server_error(e, "Nonfiction engine build failed")

    report = core._repred.repredict_nonfiction_one(
        title, get_data=lambda: data, cache=core._rp.load_cache(core._nr.NF_CACHE),
        user_id=user_id, write_lock=core._repred_lock)
    if report is None:
        raise HTTPException(
            status_code=404,
            detail=f"No unread nonfiction book titled '{title}' on your list.")
    if report.get("skipped"):
        raise HTTPException(
            status_code=422,
            detail=f"Could not re-predict this book ({report['skipped']}).")
    if report.get("changed") and not report.get("written"):
        raise HTTPException(status_code=500,
                            detail="Re-predicted, but the new scores could not be saved.")
    return {"ok": True, "report": report}


class NonfictionRecRequest(BaseModel):
    save_id: Optional[str] = Field(default=None, min_length=1, max_length=64, pattern=r"^[a-zA-Z0-9-]+$")
    title: str
    author: Optional[str] = None
    genre: Optional[str] = None
    scores: dict
    series: Optional[str] = None
    series_number: Optional[float] = None
    words: Optional[int] = None
    blurb: Optional[str] = None
    keywords: Optional[str] = None


def _finish_nf_metadata(req, saved_row):
    blurb, keywords = core._rp.generate_blurb_keywords(
        req.title, req.author or "", req.genre or "Nonfiction", core._rp.get_client())
    changes = {}
    if blurb and not (req.blurb or "").strip():
        changes["blurb"] = blurb
    if keywords and not (req.keywords or "").strip():
        changes["keywords"] = keywords
    if changes:
        saved_row.apply(changes)


@router.post("/api/nonfiction/recommendations")
def add_nf_recommendation(req: NonfictionRecRequest,
                          user_id: str = Depends(auth.get_current_user_id)):
    """Commit first. Fill only missing metadata in a bounded worker."""
    receipt = []
    blurb = (req.blurb or "").strip()
    keywords = (req.keywords or "").strip()
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            ok = db_write.add_nonfiction_recommendation(
                title=req.title, author=req.author, genre=req.genre,
                scores=req.scores, series=req.series,
                series_number=req.series_number, words=req.words,
                blurb=blurb or None, keywords=keywords or None, user_id=user_id, receipt=receipt, save_id=req.save_id)
    except db_write.ValidationError as e:
        raise core.save_refusal("nonfiction", req.title, str(e), user_id)
    except Exception as e:
        raise core._server_error(e)
    out = buf.getvalue().strip()
    if not ok or "✗" in out:
        raise core.save_refusal("nonfiction", req.title, out.replace("✗", "").strip() or "Could not save.", user_id)
    if not receipt:
        return {"ok": True, "message": "Save confirmed", "replayed": True}
    if (not blurb or not keywords) and core._rp is not None:
        core.submit_metadata(_finish_nf_metadata, req, receipt[0])
    return {"ok": True, "message": out.replace("✓", "").strip(),
            "blurb": blurb or "", "keywords": keywords or ""}


@router.delete("/api/nonfiction/recommendations/{title}")
def delete_nf_recommendation(title: str,
                             user_id: str = Depends(auth.get_current_user_id), save_id: Optional[str] = None):
    """Remove a nonfiction TBR recommendation."""
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            ok = db_write.delete_nonfiction_recommendation(title, user_id=user_id, save_id=save_id)
    except Exception as e:
        raise core._server_error(e)
    out = buf.getvalue().strip()
    if not ok:
        raise HTTPException(status_code=422, detail=out.replace("✗", "").strip() or "Could not delete.")
    return {"ok": True, "message": out.replace("✓", "").strip()}


class NfDoneRequest(BaseModel):
    done: bool = True


@router.post("/api/nonfiction/recommendations/{title}/done")
def set_nf_done(title: str, req: NfDoneRequest,
                user_id: str = Depends(auth.get_current_user_id)):
    """Mark a nonfiction recommendation done / not-done."""
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            ok = db_write.set_nonfiction_done(title, req.done, user_id=user_id)
    except Exception as e:
        raise core._server_error(e)
    out = buf.getvalue().strip()
    if not ok:
        raise HTTPException(status_code=422, detail=out.replace("✗", "").strip() or "Could not update.")
    return {"ok": True, "message": out.replace("✓", "").strip()}


@router.get("/api/nonfiction/queue")
def get_nf_queue(user_id: str = Depends(auth.get_current_user_id)):
    """Ordered nonfiction read-queue titles."""
    con = db_backend.connect(db_write.DB, readonly=True)
    titles = [r[0] for r in con.execute(
        "SELECT title FROM nonfiction_read_queue WHERE user_id=? ORDER BY position",
        (user_id,))]
    con.close()
    return {"titles": titles}


@router.post("/api/nonfiction/queue")
def update_nf_queue(req: core.UpdateQueueRequest,
                    user_id: str = Depends(auth.get_current_user_id)):
    """Replace the nonfiction read queue with the given ordered titles."""
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            db_write.update_nonfiction_queue(req.titles, user_id=user_id)
    except Exception as e:
        raise core._server_error(e)
    return {"ok": True, "message": buf.getvalue().strip().replace("✓", "").strip()}


# ── Rereads ──────────────────────────────────────────────────────────────────
class NfRereadRequest(BaseModel):
    scores: dict[str, Optional[float]]
    year_read: int
    read_month: Optional[int] = None


@router.post("/api/nonfiction/books/{title}/reread")
def reread_nf_book(title: str, req: NfRereadRequest,
                   user_id: str = Depends(auth.get_current_user_id)):
    """Nonfiction mirror of POST /api/books/{title}/reread."""
    from backend.routers.books import _run_write
    _run_write(db_write.log_reread, "nonfiction", title, req.scores, req.year_read,
               req.read_month, user_id=user_id)
    core._invalidate_nf_engine(user_id)
    return {"ok": True}


@router.get("/api/nonfiction/books/{title}/reads")
def nf_book_reads(title: str, user_id: str = Depends(auth.get_current_user_id)):
    """Nonfiction mirror of GET /api/books/{title}/reads (WA via the nonfiction
    engine's own wa_from_components, at today's weights)."""
    books, gw, gcw = core._get_nf_engine(user_id)
    match = books[books["Book"] == title]
    if not len(match):
        raise HTTPException(status_code=404, detail="No such book.")
    genre = match.iloc[0]["Genre"] or "Nonfiction"
    cat_comps = books.attrs.get("category_components", {})
    out = []
    for r in db_write.list_book_reads("nonfiction", title, user_id=user_id):
        sc = {c: float(v) for c, v in r["scores"].items() if v is not None}
        wa, cat_avgs = nfe.wa_from_components(sc, genre, gw, gcw)
        out.append({
            "id": r["id"],
            "year_read": r["year_read"], "read_month": r["read_month"], "recorded_at": r["recorded_at"],
            "wa": core._clean(round(float(wa), 4)),
            "category_avgs": {cat: core._clean(round(float(v), 4)) for cat, v in cat_avgs.items()},
            "components": {cat: {c: core._clean(r["scores"].get(c)) for c in cat_comps.get(cat, [])}
                           for cat in NF_CAT_ORDER},
        })
    return {"reads": out}
