"""
backend/routers/reading.py — Reading status, stats, mid-book checkpoints, year-read, series and timeline.

Split out of backend/main.py. Shared state and helpers are read as
`core.<name>` so a rebinding in backend.core is seen here.
"""

from backend import core  # first: runs the shared setup (sys.path, os.chdir)
import io
import contextlib
import db_backend
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel, Field
from typing import Optional, Literal
import pandas as pd
import db_loader
import db_write
import score_anchors as sa
import views as views_mod
import nonfiction_engine as nfe
import auth
import delta_log_view
import timeline_month
import intervals as _intervals

router = APIRouter()


# ─────────────────────────────────────────────────────────────────────────────
# READING STATS
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/api/reading/stats")
def get_reading_stats(user_id: str = Depends(auth.get_current_user_id)):
    """Reading stats: totals, per-year, by-genre, by-author breakdowns."""
    books = core._get_engine(user_id)[0]
    rs = views_mod.reading_stats(books)
    s = rs["summary"]

    per_year = []
    for _, row in rs["per_year"].iterrows():
        per_year.append({
            "year": int(row["Year"]),
            "books": int(row["Books"]),
            "avg_wa": core._clean(round(float(row["Avg WA"]), 2)),
            "avg_total_average": core._clean(round(float(row["Avg Total Average"]), 2)),
            "avg_words": core._clean(round(float(row["Avg Words"]), 0)) if row["Avg Words"] == row["Avg Words"] else None,
        })

    by_genre = []
    for _, row in rs["by_genre"].iterrows():
        by_genre.append({
            "genre": row["Genre"],
            "books": int(row["Books"]),
            "avg_wa": core._clean(round(float(row["Avg WA"]), 2)),
            "avg_total_average": core._clean(round(float(row["Avg Total Average"]), 2)),
            "avg_words": core._clean(round(float(row["Avg Words"]), 0)) if row["Avg Words"] == row["Avg Words"] else None,
        })

    by_author = []
    for _, row in rs["by_author"].iterrows():
        by_author.append({
            "author": row["Author"],
            "books": int(row["Books"]),
            "avg_wa": core._clean(round(float(row["Avg WA"]), 2)),
        })

    return {
        "summary": {
            "total_books": s["total_books"],
            "avg_wa": core._clean(round(s["avg_wa"], 2)),
            "avg_total_average": core._clean(round(s["avg_total_average"], 2)),
            "avg_words": core._clean(round(s["avg_words"], 0)) if s["avg_words"] == s["avg_words"] else None,
        },
        "per_year": per_year,
        "by_genre": by_genre,
        "by_author": by_author,
    }


# ─────────────────────────────────────────────────────────────────────────────
# READING STATUS
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/api/reading/status")
def get_reading_status(user_id: str = Depends(auth.get_current_user_id),
                       user_md: dict = Depends(auth.get_current_user_metadata)):
    """Queue-derived reading status: last read, currently reading, reading next."""
    core._ensure_cold_folded(user_id, user_md)
    books, gw, gcw = core._get_engine(user_id)[:3]
    rated_wa = books["WA"].values
    total_rated = len(books)
    author_counts = books["Author"].value_counts()
    genre_counts = books["Genre"].value_counts()
    cold_term = core._get_cold_term(user_id, user_md.get("word_count_pref"),
                               user_md.get("fav_authors"),
                               user_md.get("fav_genres"),
                               user_md.get(core.STAR_GENRE_OFFSETS_KEY))

    COMPONENTS = db_write.FICTION_COMPONENTS
    comp_cols = ", ".join(f'"{c}"' for c in COMPONENTS)

    con = db_backend.connect(db_write.DB, readonly=True)

    # Up Next, in order (the plan), and the books being read now (several at once).
    queue_titles = [r[0].strip() for r in con.execute(
        "SELECT title FROM read_queue WHERE user_id=? ORDER BY position",
        (user_id,)).fetchall()]
    now = db_write.reading_now("fiction", user_id=user_id)

    def _slot_from_rec(title: str):
        """Build a status slot from the recommendations table (this tenant only)."""
        row = con.execute(
            f'SELECT author, genre, series, series_number, words, {comp_cols} '
            f'FROM recommendations WHERE LOWER(TRIM(title))=LOWER(TRIM(?)) AND user_id=?',
            (title, user_id)
        ).fetchone()
        if row is None:
            # In queue but not in recommendations — show name only, no scores
            return {
                "title": title, "author": "", "genre": "", "series": "",
                "series_number": None,
                "has_prediction": False,
                "wa": None, "rank": None, "total": total_rated,
                "category_avgs": {},
            }
        author, genre, series, series_number, words = row[:5]
        # The To-Read row's word count rides along so "Rank it" pre-fills it.
        words_out = int(words) if words else None
        comp_vals = dict(zip(COMPONENTS, row[5:]))
        has_scores = any(v is not None for v in comp_vals.values())
        if not has_scores:
            return {
                "title": title,
                "author": (author or "").strip(),
                "genre": (genre or "").strip(),
                "series": (series or "").strip().strip("'\""),
                "series_number": core._norm_snum(series_number),
                "words": words_out,
                "has_prediction": False,
                "wa": None, "rank": None, "total": total_rated,
                "category_avgs": {},
            }
        genre_str = (genre or "Unknown").strip()
        wa = 0.0
        category_avgs = {}
        for cat in db_loader.CATEGORY_OF_INTEREST:
            wcat = db_loader._weighted_cat_avg(comp_vals, genre_str, cat, gcw)
            category_avgs[cat] = round(wcat, 2)
            wa += wcat * ((gw.get(genre_str, {}) or {}).get(cat, 0) or 0)
        n_author = int(author_counts.get((author or "").strip(), 0))
        n_genre = int(genre_counts.get(genre_str, 0))
        wa = core._cold_adjust_rec_wa(wa, words, series_number, author, genre_str,
                                 n_author, n_genre, cold_term, user_id=user_id)
        predicted_rank = int((rated_wa > wa).sum() + 1)
        slot = {
            "title": title,
            "author": (author or "").strip(),
            "genre": genre_str,
            "series": (series or "").strip().strip("'\""),
            "series_number": core._norm_snum(series_number),
            "words": words_out,
            "has_prediction": True,
            "wa": round(wa, 2),
            "rank": predicted_rank,
            "total": total_rated,
            "category_avgs": category_avgs,
        }
        # The served 80% conformal band — the SAME interval_for call the
        # read-queue makes (same-author analog count). Omitted when no residual
        # table is loaded; a width is never invented. The mid-book checkpoint
        # view draws the reader's gut scores against it.
        iv = _intervals.interval_for(core._RESIDUALS, n_author, core._ENGINE_HASH)
        if iv is not None:
            hw = iv["half_width"]
            slot["wa_low"] = round(max(0.0, wa - hw), 2)
            slot["wa_high"] = round(min(10.0, wa + hw), 2)
            slot["interval_label"] = iv["bucket_label"]
            slot["interval_stale"] = iv["stale"]
        return slot

    reading_now = [{**_slot_from_rec(t), **core._reading_now_fields(s)} for t, s in now]
    reading_set = {t for t, _ in now}
    nxt = next((t for t in queue_titles if t not in reading_set), None)
    currently_reading = reading_now[0] if reading_now else None   # first, for older clients
    reading_next = _slot_from_rec(nxt) if nxt else None

    # Last read: most recently inserted row in books (by rowid)
    last_row = con.execute(
        "SELECT title FROM books WHERE user_id=? ORDER BY id DESC LIMIT 1",
        (user_id,)
    ).fetchone()
    con.close()

    last_read = None
    if last_row:
        lr_title = (last_row[0] or "").strip()
        match = books[books["Book"].str.strip().str.lower() == lr_title.lower()]
        if not match.empty:
            brow = match.iloc[0]
            wa_val = float(brow["WA"])
            rank = int((rated_wa > wa_val).sum() + 1)
            category_avgs = {
                cat: round(float(brow["W" + cat]), 2)
                for cat in db_loader.CATEGORY_OF_INTEREST
            }
            last_read = {
                "title": lr_title,
                "author": str(brow["Author"]),
                "genre": str(brow["Genre"]),
                "series": str(brow["Series"]),
                "series_number": core._series_number_map("books", user_id).get(lr_title.lower()),
                "has_prediction": False,
                "wa": round(wa_val, 2),
                "rank": rank,
                "total": total_rated,
                "category_avgs": category_avgs,
            }

    return {
        "last_read": last_read,
        "currently_reading": currently_reading,
        "reading_now": reading_now,
        "reading_next": reading_next,
    }


# ─────────────────────────────────────────────────────────────────────────────
# MID-BOOK REVIEWS (reading checkpoints) — display only, never fed to the engine
# ─────────────────────────────────────────────────────────────────────────────

class CheckpointRequest(BaseModel):
    kind: Literal["fiction", "nonfiction"]
    title: str = Field(..., max_length=500)
    progress_pct: int = Field(..., ge=0, le=100)
    gut_score: float = Field(..., ge=0, le=10)
    note: Optional[str] = Field(None, max_length=db_write.CHECKPOINT_NOTE_MAX)


@router.get("/api/reading/checkpoints")
def get_reading_checkpoints(kind: Literal["fiction", "nonfiction"], title: str,
                            user_id: str = Depends(auth.get_current_user_id)):
    """This reader's mid-book checkpoints for one book, oldest first."""
    return {"checkpoints": db_write.get_checkpoints(kind, title, user_id=user_id)}


@router.post("/api/reading/checkpoints")
def post_reading_checkpoint(req: CheckpointRequest,
                            user_id: str = Depends(auth.get_current_user_id)):
    """Log a checkpoint for the reader's CURRENT book. No engine invalidation:
    the engine never reads checkpoints."""
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        cp = db_write.add_checkpoint(req.kind, req.title, req.progress_pct,
                                     req.gut_score, req.note, user_id=user_id)
    if cp is None:
        msg = buf.getvalue().replace("✗", "").strip()
        raise HTTPException(status_code=422, detail=msg or "Could not log checkpoint.")
    return {"ok": True, "checkpoint": cp}


@router.delete("/api/reading/checkpoints/{checkpoint_id}")
def delete_reading_checkpoint(checkpoint_id: str,
                              user_id: str = Depends(auth.get_current_user_id)):
    if not db_write.delete_checkpoint(checkpoint_id, user_id=user_id):
        raise HTTPException(status_code=404, detail="Checkpoint not found.")
    return {"ok": True}


@router.get("/api/reading/checkpoints/finished")
def get_finished_checkpoints(kind: Literal["fiction", "nonfiction"] = "fiction",
                             user_id: str = Depends(auth.get_current_user_id)):
    """Mid-book reviews vs the outcome: every FINISHED book this reader logged
    checkpoints on, with its final WA (live from the engine, so it follows later
    rating edits — the same choice the Track Record makes) and, for fiction, the
    frozen predicted WA from delta_log (one authoritative row per finished book
    via delta_log_view.visible_rows — never a re-predict audit row).

    READ-ONLY presentation: copies numbers, computes no new math. A book is
    finished when fiction `books.status='finished'` / nonfiction
    `nonfiction_books.status='finished'`. Newest-logged book first."""
    by_title = db_write.get_all_checkpoints(kind, user_id=user_id)
    if not by_title:
        return {"books": []}

    final, meta, pred = {}, {}, {}
    if kind == "fiction":
        eng_books = core._get_engine(user_id)[0]
        con = db_backend.connect(db_write.DB, readonly=True)
        try:
            finished = {(r[0] or "").strip().lower() for r in con.execute(
                "SELECT title FROM books WHERE user_id=? AND status=?",
                (user_id, "finished")).fetchall()}
            rows = con.execute(
                "SELECT id, title, pred_wa, tag, logged_at FROM delta_log "
                "WHERE user_id=? ORDER BY id DESC", (user_id,)).fetchall()
        finally:
            con.close()
        entries = [dict(zip(["id", "title", "pred_wa", "tag", "logged_at"], r)) for r in rows]
        for e in delta_log_view.visible_rows(entries, finished, db_write.DELTA_BACKFILL_MARKER):
            if e.get("pred_wa") is not None:
                pred[(e["title"] or "").strip().lower()] = round(float(e["pred_wa"]), 2)
    else:
        eng_books = core._get_nf_engine(user_id)[0]
        con = db_backend.connect(db_write.DB, readonly=True)
        try:
            finished = {(r[0] or "").strip().lower() for r in con.execute(
                "SELECT title FROM nonfiction_books WHERE user_id=? AND status=?",
                (user_id, "finished")).fetchall()}
        finally:
            con.close()

    for _, row in eng_books.iterrows():
        k = str(row.get("Book") or "").strip().lower()
        if k not in finished or k not in by_title:
            continue
        try:
            wa = float(row["WA"])
        except (TypeError, ValueError, KeyError):
            continue
        if wa != wa:                       # NaN — no usable final score
            continue
        final[k] = round(wa, 2)
        meta[k] = {"title": str(row["Book"]).strip(), "author": str(row.get("Author") or ""),
                   "genre": str(row.get("Genre") or "")}

    out = []
    for k, cps in by_title.items():
        if k not in final:
            continue
        out.append({**meta[k], "final_wa": final[k], "predicted_wa": pred.get(k),
                    "checkpoints": cps})
    out.sort(key=lambda b: max(c["created_at"] for c in b["checkpoints"]), reverse=True)
    return {"books": out}


@router.post("/api/reading/set-year")
def set_year_read(req: core.SetYearRequest,
                  user_id: str = Depends(auth.get_current_user_id)):
    """Set year_read on a rated book."""
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            ok = db_write.set_year_read(req.title, req.year, user_id=user_id)
    except Exception as e:
        raise core._server_error(e)
    out = buf.getvalue().strip()
    if not ok:
        raise HTTPException(status_code=422, detail=out.replace("✗", "").strip() or "Could not set year.")
    core._invalidate_engine(user_id)
    return {"ok": True, "message": out.replace("✓", "").strip()}


# ─────────────────────────────────────────────────────────────────────────────
# SERIES
# ─────────────────────────────────────────────────────────────────────────────

def _series_terms(row):
    """The per-term breakdown of one series' score, so the UI can show WHY a
    series ranks where it does instead of just asserting a number. Avg WA plus
    these terms reconstructs Adjusted WA exactly (up to the shared clamp)."""
    weakest = row["Weakest Pct"]
    return {
        "consistency": core._clean(round(float(row["Consistency"]), 3)),
        "peak": core._clean(round(float(row["Peak"]), 3)),
        "finale": core._clean(round(float(row["Finale"]), 3)),
        # Got better (+) or worse (−) through the series, in order.
        "trajectory": core._clean(round(float(row["Trajectory"]), 3)),
        # Standing charge for a series that has not ended. Distinct from finale=0,
        # which only means "no evidence about the ending".
        "unfinished": core._clean(round(float(row["Unfinished"]), 3)),
        "evidence": core._clean(round(float(row["Evidence"]), 3)),
        # Share of the reader's rated books the series' WEAKEST volume beats.
        # None for a one-book series, where there is nothing to be consistent
        # about — the UI must show that as "n/a", never as 0.
        "weakest_pct": (None if weakest is None or pd.isna(weakest)
                        else core._clean(round(float(weakest), 4))),
        "peak_lift": core._clean(round(float(row["Peak Lift"]), 3)),
        "finale_lift": core._clean(round(float(row["Finale Lift"]), 3)),
        # Fitted first-to-last change in WA along the series (0 under 3 books).
        "trajectory_rise": core._clean(round(float(row["Trajectory Rise"]), 3)),
        "complete": bool(row["Complete"]),
    }


@router.get("/api/series")
def get_series(user_id: str = Depends(auth.get_current_user_id)):
    """Series rankings: per-series aggregates sorted by the series score."""
    books = core._get_engine(user_id)[0]
    sa = views_mod.series_aggregate(
        books, series_meta=db_write.get_series_meta(user_id=user_id))
    if sa.empty:
        return {"series": []}
    result = []
    for _, row in sa.iterrows():
        result.append({
            "rank": int(row["Rank"]),
            "series": row["Series"],
            "author": row["Author"],
            "genre": row["Genre"],
            "books": int(row["Books"]),
            "avg_wa": core._clean(round(float(row["Avg WA"]), 2)),
            "adjusted_wa": core._clean(round(float(row["Adjusted WA"]), 3)),
            "avg_total_average": core._clean(round(float(row["Avg Total Average"]), 2)),
            **_series_terms(row),
        })
    return {"series": result}


@router.get("/api/series/tiers")
def get_series_tiers(user_id: str = Depends(auth.get_current_user_id)):
    """Series tier list: same bands as book tier list but by the series score
    (S+ >= 9.0)."""
    books = core._get_engine(user_id)[0]
    sa = views_mod.series_aggregate(
        books, series_meta=db_write.get_series_meta(user_id=user_id))
    if sa.empty:
        return {"series": [], "tier_order": views_mod.TIER_ORDER, "tier_counts": {}}
    sa_renamed = sa.rename(columns={"Adjusted WA": "Total Average"})
    tiered = views_mod.tier_bands(sa_renamed, "Total Average", 9.0,
                                  s_cutoff=views_mod.SERIES_S_CUTOFF)
    result = []
    for _, row in tiered.iterrows():
        result.append({
            "series": row["Series"],
            "author": row["Author"],
            "genre": row["Genre"],
            "books": int(row["Books"]),
            "avg_wa": core._clean(round(float(row["Avg WA"]), 2)),
            "adjusted_wa": core._clean(round(float(row["Total Average"]), 3)),
            "avg_total_average": core._clean(round(float(row["Avg Total Average"]), 2)),
            "tier": row["Tier"],
            **_series_terms(row),
        })
    counts = views_mod.tier_counts(tiered)
    return {"series": result, "tier_order": views_mod.TIER_ORDER, "tier_counts": counts}


class SeriesCompleteRequest(BaseModel):
    complete: bool


@router.put("/api/series/{series_name}/complete")
def put_series_complete(series_name: str, req: SeriesCompleteRequest,
                        user_id: str = Depends(auth.get_current_user_id)):
    """Mark a series finished (or ongoing again). This is what licenses the
    Finale term: the last volume's Ending only counts as an ENDING once the
    series has actually ended, so an ongoing series is never penalised for a
    finale it hasn't written yet. No engine invalidation — the flag is read
    per-request in the series routes, not baked into the cached engine."""
    if not db_write.set_series_complete(series_name, req.complete,
                                        user_id=user_id):
        raise HTTPException(
            status_code=404,
            detail=f"No rated books found in a series called '{series_name}'.")
    return {"ok": True, "series": series_name, "complete": bool(req.complete)}


@router.get("/api/timeline")
def get_timeline(user_id: str = Depends(auth.get_current_user_id)):
    """Reading timeline: per-year AND per-month book count, avg WA, five category
    averages, avg words. The per-month breakdown covers books with a read_month;
    year-only books still appear in the per-year rows."""
    books = core._get_engine(user_id)[0]
    if len(books) == 0:  # brand-new tenant: views_mod.timeline indexes 'Year'
        return {"rows": [], "months": [], "categories": views_mod.CATEGORY_ORDER}
    # A reread counts in every year it was read (see core._with_earlier_reads).
    books, month_map = core._with_earlier_reads(
        books, core._read_month_map(user_id, "books"), "fiction", user_id)
    tl = views_mod.timeline(books)
    if tl.empty:
        return {"rows": [], "months": [], "categories": views_mod.CATEGORY_ORDER}
    rows = []
    for _, row in tl.iterrows():
        rec = {
            "year": int(row["Year"]),
            "books": int(row["Books"]),
            "avg_wa": core._clean(round(float(row["Avg WA"]), 2)),
            "avg_words": core._clean(round(float(row["Avg Words"]), 0)) if row["Avg Words"] == row["Avg Words"] else None,
        }
        for cat in views_mod.CATEGORY_ORDER:
            rec[cat.lower()] = core._clean(round(float(row[cat]), 2)) if row[cat] == row[cat] else None
        rows.append(rec)
    months = timeline_month.by_month(
        books,
        month_map,
        views_mod.category_average,
        views_mod.total_average,
        views_mod._category_components(books),
        views_mod.CATEGORY_ORDER,
    )
    core._unmark_reads(months, core._reread_titles("fiction", user_id),
                       db_write.reading_dates_by_title("fiction", user_id=user_id))
    return {"rows": rows, "months": months,
            "month_books": core._with_month_pages(core._split_month_books(months), "fiction", user_id),
            "categories": views_mod.CATEGORY_ORDER}


@router.get("/api/stats")
def get_combined_stats(user_id: str = Depends(auth.get_current_user_id)):
    """Combined Fiction + Nonfiction stats. The two WAs come from different
    formulas, so the cross-type ranking is by TOTAL AVERAGE (the unweighted mean
    of category averages — directly comparable across types on the same 0-10
    scale). WA is shown only inside each type. Tier distributions are reported
    per type (fiction banded by WA, nonfiction by Total Average) since the bases
    differ. Reuses the fiction + nonfiction engines; computes no new math."""
    # Worldbuilding is stored as a literal 0 for books where it doesn't apply
    # (realist genres, plus a few character-driven SF/literary titles). The app
    # treats a 0 component as "not scored" everywhere else — it sorts to the
    # bottom and renders as "—" — but Total Average (the unweighted mean of the
    # category averages) only skips a category when its components are NaN, not 0.
    # So those books had a worldbuilding average of 0 folded into their Total
    # Average, unfairly sinking them in this cross-type ranking. Mask the 0
    # sentinels to NaN on a COPY (never the cached engine frame) so the canonical
    # views.add_total_average skips the empty worldbuilding category exactly as
    # its docstring intends. Only Total Average is affected; WA is precomputed in
    # the loader and untouched (the 0 component values contribute 0 either way).
    _fbooks = core._get_engine(user_id)[0]
    _fmasked = _fbooks.copy()
    _fmasked.attrs = dict(_fbooks.attrs)
    for _wbc in _fmasked.attrs.get("category_components", {}).get("Worldbuilding", []):
        if _wbc in _fmasked.columns:
            _fmasked.loc[_fmasked[_wbc] == 0, _wbc] = float("nan")
    fbt = views_mod.add_total_average(_fmasked)
    nbt = nfe.add_total_average(core._get_nf_engine(user_id)[0])

    def _summ(bt):
        words = bt["Words"].dropna() if "Words" in bt else []
        return {
            "books": int(len(bt)),
            "avg_wa": core._clean(round(float(bt["WA"].mean()), 2)) if len(bt) else None,
            "avg_total_average": core._clean(round(float(bt["Total Average"].mean()), 2)) if len(bt) else None,
            "total_words": int(words.sum()) if len(words) else 0,
        }

    f_sum, n_sum = _summ(fbt), _summ(nbt)

    def _rows(bt, kind):
        out = []
        for _, r in bt.iterrows():
            wa = r.get("WA")
            out.append({
                "title": r["Book"], "author": str(r["Author"]),
                "genre": str(r["Genre"]), "type": kind,
                "total_average": core._clean(round(float(r["Total Average"]), 4))
                if r["Total Average"] == r["Total Average"] else None,
                "wa": core._clean(round(float(wa), 4)) if wa is not None and wa == wa else None,
            })
        return out

    combined = [b for b in (_rows(fbt, "fiction") + _rows(nbt, "nonfiction"))
                if b["total_average"] is not None]
    combined.sort(key=lambda b: b["total_average"], reverse=True)
    for i, b in enumerate(combined):
        b["rank"] = i + 1

    f_tiers = views_mod.tier_counts(views_mod.tier_bands(fbt, "WA", 9.5)) if len(fbt) else {}
    n_tiers = nfe.tier_counts(nfe.tier_bands(nbt, "Total Average", 9.5)) if len(nbt) else {}

    years: dict = {}
    for bt, key in ((fbt, "fiction"), (nbt, "nonfiction")):
        # A reread counts in every year it was read: its own year plus each
        # earlier read's (book_reads; titles no longer in the library are dropped).
        earlier = db_write.earlier_reads_by_title(key, user_id=user_id)
        for _, r in bt.iterrows():
            ys = [r.get("Year")] + [e["year_read"] for e in earlier.get(r["Book"], [])]
            for y in ys:
                if y is None or y != y:
                    continue
                years.setdefault(int(y), {"fiction": 0, "nonfiction": 0})[key] += 1
    per_year = [{"year": y, "fiction": v["fiction"], "nonfiction": v["nonfiction"],
                 "books": v["fiction"] + v["nonfiction"]}
                for y, v in sorted(years.items())]

    all_ta = ([float(x) for x in fbt["Total Average"] if x == x]
              + [float(x) for x in nbt["Total Average"] if x == x])
    return {
        "totals": {
            "total_books": f_sum["books"] + n_sum["books"],
            "fiction_books": f_sum["books"],
            "nonfiction_books": n_sum["books"],
            "total_words": f_sum["total_words"] + n_sum["total_words"],
            "avg_total_average": round(sum(all_ta) / len(all_ta), 2) if all_ta else None,
        },
        "by_type": {"fiction": f_sum, "nonfiction": n_sum},
        "tier_distribution": {
            "tier_order": views_mod.TIER_ORDER,
            "fiction": f_tiers,
            "nonfiction": n_tiers,
        },
        "per_year": per_year,
        "combined_ranking": combined,
    }
