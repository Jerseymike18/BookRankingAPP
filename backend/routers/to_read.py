"""
backend/routers/to_read.py — To-Read and Up Next: the ordered queue, the read-queue, saved recommendations and re-prediction.

Split out of backend/main.py. Shared state and helpers are read as
`core.<name>` so a rebinding in backend.core is seen here.
"""

from backend import core  # first: runs the shared setup (sys.path, os.chdir)
import spend_cap
import prediction_trace as timing
import io
from backend import review_status as jobs
from uuid import uuid4
import contextlib
import json
import re
import db_backend
from fastapi import APIRouter, HTTPException, Depends, Request
from pydantic import BaseModel, Field
from typing import Optional
import db_loader
import db_write
import score_explain
import score_anchors as sa
import views as views_mod
import auth
import intervals as _intervals

router = APIRouter()


@router.get("/api/prediction-reviews/{token}")
def review_status(token: str, user_id: str = Depends(auth.get_current_user_id)):
    return jobs.lookup((user_id, token))


def _review_job(key, metadata, title, author, genre, user_id, *args):
    try:
        # Preserve the series ordinal used by the personalized cold-start term.
        # Only the background worker waits for this, never the save response.
        if metadata is not None:
            metadata.result()
        with spend_cap.paid_by(user_id):
            result = _run_background_ground(title, author, genre, user_id, *args)
    except Exception:
        result = None
    jobs.record(key, result or {"status": "unavailable"})


def _submit_background_ground(title: str, author: str, genre: str, user_id: str,
                              user_md: Optional[dict] = None, saved_row=None, metadata=None):
    """Enqueue after-save grounding for one saved rec onto the dedicated grounding
    executor (bounded width = rate-limit politeness). Non-blocking best-effort: a
    disabled feature, missing deps, or a full/rejected submit just leaves the rec
    memory-scored (the user can still refine it manually). Never raises into the
    request path."""
    if core._ground_executor is None or core._repred is None or core._rp is None:
        timing.emit("review_unavailable")
        return
    key = (user_id, uuid4().hex)
    tracked = jobs.record(key, {"status": "queued"})
    try:
        timing.submit(core._ground_executor, _review_job, key, metadata, title, author, genre,
                      user_id, user_md, saved_row)
        return key[1] if tracked else None
    except Exception:
        jobs.record(key, {"status": "unavailable"})
        timing.emit("review_rejected")


@timing.timed
def _run_background_ground(title: str, author: str, genre: str, user_id: str,
                           user_md: Optional[dict] = None, saved_row=None):
    """Grounding-executor worker: upgrade one saved rec's stored scores from memory
    to the grounded prediction, using the tenant's CACHED engine + per-run statics
    (so no rebuild per book). Writes are serialized on _repred_lock against other
    background writers (repredict / other groundings) so the SQLite writer never
    contends. The lock is threaded into ground_saved_rec and held ONLY around its
    write — never around the slow web_search — so the executor's 3 workers still
    ground in parallel. Fully best-effort — a failure just leaves the rec
    memory-scored."""
    try:
        engine = core._get_engine(user_id)
        books_e = engine[0]
        corr_pool = core._correction_pool(user_id, books_e)
        pairs, corr_models = core._corr_statics(user_id, corr_pool)
        res = core._repred.ground_saved_rec(
            title, author, genre, saved_row=saved_row,
            get_engine=lambda: (corr_pool,) + tuple(engine[1:]),
            corr_models=corr_models, pairs=pairs, user_id=user_id,
            write_lock=core._repred_lock, rank_pool=books_e,
            cold_term=core._user_cold_term(user_id, user_md))
        outcome = ("unavailable" if not res else "skipped" if res.get("skipped")
                   else "updated" if res.get("changed") else "unchanged")
        if res and res.get("source") == "memory":
            outcome = "unavailable"
        timing.emit("review_finished", outcome=outcome)
        return {"status": outcome, "wa": res.get("new_wa") if outcome == "updated" else None}
    except Exception:
        timing.emit("review_failed")
        return {"status": "unavailable"}


@router.post("/api/recommendations/{title}/repredict")
def repredict_recommendation(title: str, request: Request,
                             user_id: str = Depends(auth.get_current_user_id),
                             user_md: dict = Depends(auth.get_current_user_metadata)):
    """GRANULAR re-prediction: re-predict ONE unread recommendation, on demand.

    The counterpart to the automatic cohort pass above. Finishing a book sweeps
    every peer whose baseline moved; this re-predicts exactly the book the reader
    pointed at, against the library as it stands right now — nothing else in the
    TBR is touched.

    SYNCHRONOUS and potentially slow (up to a couple of minutes) when the book
    has never been web-grounded: it runs the same live path as /api/predict/research,
    so it carries the same LLM rate-limit bucket. A warm book is engine-only and
    returns in milliseconds. Deliberately not backgrounded — the reader asked for
    this one book by name and is waiting on its answer, unlike the on-add cohort
    pass whose whole point is that the add returns instantly.

    Fiction only (the nonfiction track has its own table and engine). Returns the
    old→new report; 404 if the title is not on this reader's active TBR."""
    core._rate_limit(request, "llm", **core._RL_LLM, user_id=user_id)
    if core._repred is None or core._rp is None:
        raise HTTPException(status_code=503,
                            detail="Re-prediction is unavailable on this deployment.")
    try:
        engine = core._get_engine(user_id)
        books_e = engine[0]
        corr_pool = core._correction_pool(user_id, books_e)
        pairs, corr_models = core._corr_statics(user_id, corr_pool)
    except Exception as e:
        raise core._server_error(e, "Engine build failed")

    # books = the (possibly seed-borrowed) CORRECTION pool; rank_pool = the
    # reader's OWN library, so a cold-start reader is never ranked against the
    # seed corpus. cold_term is passed so the reported WA is the one the reader
    # sees on the read-queue and Predict page for this book rather than the raw
    # correction output — same term, same gate as _cold_adjust_rec_wa.
    # _repred_lock is threaded in as the WRITE lock only — it is never held
    # across the slow web call, so this can't stall the background grounding
    # executor.
    report = core._repred.repredict_one(
        title,
        get_engine=lambda: (corr_pool,) + tuple(engine[1:]),
        rank_pool=books_e, corr_models=corr_models, pairs=pairs,
        cold_term=core._get_cold_term(user_id, user_md.get("word_count_pref"),
                                 user_md.get("fav_authors"),
                                 user_md.get("fav_genres"),
                                 user_md.get(core.STAR_GENRE_OFFSETS_KEY)),
        user_id=user_id, write_lock=core._repred_lock)
    if report is None:
        raise HTTPException(status_code=404,
                            detail=f"No unread book titled '{title}' on your list.")
    if report.get("skipped"):
        raise HTTPException(
            status_code=422,
            detail="Could not re-predict this book — no research vector available "
                   f"({report['skipped']}).")
    # A moved prediction that failed to persist is an error, not a result — surface
    # it rather than letting the client render it as an unchanged re-prediction.
    if report.get("changed") and not report.get("written"):
        raise HTTPException(status_code=500,
                            detail="Re-predicted, but the new scores could not be saved.")
    return {"ok": True, "report": report}


def _read_repredict_report(token: str, user_id: str):
    """The report for `token`, or None while it is still pending. Checks this
    worker's own memory first (free, and the common case when there is one worker),
    then the shared table (only when there is one — see _shared_state)."""
    report = core._repred.get_report(token)
    if report is not None or not core._shared_state():
        return report
    try:
        raw = db_write.app_state_get(core._repredict_report_key(token, user_id))
    except Exception:
        return None
    if not raw:
        return None
    try:
        return json.loads(raw)
    except ValueError:
        return None


@router.get("/api/repredict/recent")
def repredict_recent(token: str, user_id: str = Depends(auth.get_current_user_id)):
    """Poll for a background cohort re-prediction's report by its token. Returns
    {status:"pending"} until the background pass finishes, then {status:"done",
    report:{...}}. Never 404s — a token that never existed just stays pending
    (the client stops polling on its own timeout)."""
    if core._repred is None:
        return {"status": "done", "report": None}
    report = _read_repredict_report(token, user_id)
    if report is None:
        return {"status": "pending"}
    return {"status": "done", "report": report}


@router.post("/api/recommendations/{title}/metadata")
def edit_recommendation_metadata(title: str, req: core.BookMetadataRequest,
                                 user_id: str = Depends(auth.get_current_user_id)):
    """Edit a predicted (TBR) book's metadata — author/genre/series/series_number/
    words — via db_write.update_book_metadata on the recommendations table. Title
    and year_read are not editable there (the write layer rejects them). No engine
    invalidation: recommendations aren't part of the rated-books engine; the
    predicted WA simply re-weights on the next read if the genre changed."""
    core._update_metadata(title, "recommendations", req, user_id)
    return {"ok": True, "message": f"Updated metadata for “{title}”."}


@router.delete("/api/recommendations/{title}")
def delete_recommendation(title: str,
                          user_id: str = Depends(auth.get_current_user_id), save_id: Optional[str] = None):
    """Permanently delete a TBR recommendation via db_write.delete_recommendation."""
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            ok = db_write.delete_recommendation(title, user_id=user_id, save_id=save_id)
    except Exception as e:
        raise core._server_error(e)
    out = buf.getvalue().strip()
    if not ok:
        msg = out.replace("✗", "").strip()
        raise HTTPException(status_code=422, detail=msg or "Could not delete recommendation.")
    return {"ok": True, "message": out.replace("✓", "").strip()}


# ─────────────────────────────────────────────────────────────────────────────
# READ QUEUE — mood-filtered recommendations
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/api/queue")
def get_queue(user_id: str = Depends(auth.get_current_user_id)):
    """Return the ordered read-queue titles."""
    con = db_backend.connect(db_write.DB, readonly=True)
    titles = [r[0] for r in con.execute(
        "SELECT title FROM read_queue WHERE user_id=? ORDER BY position",
        (user_id,))]
    con.close()
    return {"titles": titles}


@router.post("/api/queue")
def update_queue(req: core.UpdateQueueRequest,
                 user_id: str = Depends(auth.get_current_user_id)):
    """Replace the read queue with the given ordered list of titles."""
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            db_write.update_queue(req.titles, user_id=user_id)
    except Exception as e:
        raise core._server_error(e)
    return {"ok": True, "message": buf.getvalue().strip().replace("✓", "").strip()}


class QueueSelection(BaseModel):
    title: str = Field(min_length=1)
    nonfiction: bool = False


@router.post("/api/queue/append")
def append_selection(req: QueueSelection, user_id: str = Depends(auth.get_current_user_id)):
    try:
        return {"position": db_write.append_to_queue(req.title, req.nonfiction, user_id)}
    except db_write.ValidationError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except Exception as exc:
        raise core._server_error(exc)


class AddSeriesRequest(BaseModel):
    series_name: str


def _series_key(s: str) -> str:
    """Normalise a series name for matching: lowercase, punctuation → space,
    leading 'the' dropped. 'Discworld: City Watch' → 'discworld city watch'."""
    k = re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()
    return re.sub(r"^the ", "", k)


def _library_series_books(con, user_id: str, series_name: str):
    """
    Resolve `series_name` against the series the reader ALREADY has (books ∪
    recommendations). Returns (canonical_name, books) in the same shape the
    LLM path produces, ordered by the stored series_number — or None when the
    name matches no library series, or more than one.

    The library's own series grouping wins over the LLM's: the LLM answers from
    general knowledge, so for a series the reader has curated (e.g. Discworld
    split into sub-series) it can return a different reading order — it once
    put The Truth in place of Night Watch for City Watch.
    """
    want = _series_key(series_name)
    if not want:
        return None
    rows = []
    for table in ("books", "recommendations"):
        rows += con.execute(
            f"SELECT series, series_number, title, author, genre, words FROM {table} "
            f"WHERE user_id=? AND series IS NOT NULL AND series <> ''", (user_id,)).fetchall()
    # A name matches the full series, or the part after its last ':'
    # ('City Watch' → 'Discworld: City Watch').
    matches = {r[0] for r in rows
               if want in (_series_key(r[0]), _series_key(r[0].rsplit(":", 1)[-1]))}
    if len(matches) != 1:
        return None
    canonical = matches.pop()
    seen, books = set(), []
    picked = sorted((r for r in rows if r[0] == canonical),
                    key=lambda r: (r[1] is None, r[1] if r[1] is not None else 0, r[2]))
    for _, num, title, author, genre, words in picked:
        if title.strip().lower() in seen:
            continue  # read books keep their recommendations row (done=1)
        seen.add(title.strip().lower())
        books.append({"title": title, "author": author or "", "genre": genre,
                      "words": words, "order": len(books) + 1})
    return canonical, books


@router.post("/api/queue/add-series")
def add_series_to_queue(req: AddSeriesRequest,
                        user_id: str = Depends(auth.get_current_user_id)):
    """
    Resolve a series name, then append the unread books (in reading order) to
    the end of the current queue. A series the reader already has is resolved
    from their own rows, ordered by series_number (no LLM call); any other
    name is resolved via LLM. Books not already in the TBR or read tables are
    added to recommendations (no scores). Already-read books are skipped.
    Returns a summary of what happened.
    """
    series_name = req.series_name.strip()
    if not series_name:
        raise HTTPException(status_code=422, detail="Series name is required.")

    con = db_backend.connect(db_write.DB, readonly=True)
    library_match = _library_series_books(con, user_id, series_name)
    allowed_genres = sorted(r[0] for r in con.execute("SELECT genre FROM genre_weights"))

    # Fetch existing data for de-dupe checks (scoped to this tenant)
    read_titles = {t.strip().lower() for (t,) in con.execute(
        "SELECT title FROM books WHERE user_id=?", (user_id,))}
    tbr_titles = {t.strip().lower() for (t,) in con.execute(
        "SELECT title FROM recommendations WHERE done=0 AND user_id=?", (user_id,))}
    current_queue = [t for (t,) in con.execute(
        "SELECT title FROM read_queue WHERE user_id=? ORDER BY position", (user_id,))]
    queue_set = {t.strip().lower() for t in current_queue}
    con.close()

    if library_match is not None:
        data = {"ambiguous": False, "series_canonical": library_match[0],
                "books": library_match[1]}
    else:
        data = _resolve_series_via_llm(series_name, allowed_genres)
    return _apply_series_to_queue(data, series_name, allowed_genres, read_titles,
                                  tbr_titles, current_queue, queue_set, user_id)


def _resolve_series_via_llm(series_name: str, allowed_genres: list) -> dict:
    """Ask DISCOVER_MODEL for a series' ordered book list (series the reader
    doesn't have yet)."""
    if core._rp is None:
        raise HTTPException(status_code=500, detail="research_predict not available")
    try:
        client = core._rp.get_client()
    except FileNotFoundError:
        raise HTTPException(status_code=503,
                            detail="apikey.txt not found — add your Anthropic API key.")

    # ── LLM: resolve series → ordered book list ───────────────────────────
    genres_str = ", ".join(allowed_genres)
    prompt = f"""You are a book-data assistant. Return ONLY a JSON object — no prose, no markdown.

Series name: "{series_name}"

If the series name is ambiguous or does not match a known book series, return:
{{"ambiguous": true, "reason": "brief explanation"}}

Otherwise return:
{{
  "ambiguous": false,
  "series_canonical": "canonical series name",
  "books": [
    {{"title": "...", "author": "...", "genre": "...", "words": 123456, "order": 1}},
    ...
  ]
}}

Rules:
- Use the standard reading order (publication order, or chronological if that is the convention for this series).
- "genre" must be one of these exact values: {genres_str}
- "words" is an integer word count estimate (null if unknown).
- "order" is 1-indexed reading position.
- Include every main-series entry. Omit novellas and short stories unless they are essential to the main plot.
- Do not include any text outside the JSON object."""

    try:
        msg = client.messages.create(
            model=core._rp.DISCOVER_MODEL,
            max_tokens=1500,
            messages=[{"role": "user", "content": prompt}],
        )
        raw = msg.content[0].text.strip()
        return core._rl._extract_json(raw)
    except Exception as e:
        raise core._server_error(e, "LLM call failed")


def _apply_series_to_queue(data, series_name, allowed_genres, read_titles,
                           tbr_titles, current_queue, queue_set, user_id):
    """Append a resolved series' unread books to the queue, adding any missing
    ones to the TBR. `data` is the resolver's {ambiguous, series_canonical, books}."""
    if data.get("ambiguous"):
        return {
            "ok": False,
            "ambiguous": True,
            "message": data.get("reason", "Series name is ambiguous — please be more specific."),
        }

    books = data.get("books", [])
    if not books:
        return {
            "ok": False,
            "ambiguous": True,
            "message": "No books found for that series — please check the name and try again.",
        }

    series_canonical = data.get("series_canonical", series_name)
    books.sort(key=lambda b: b.get("order", 999))

    already_read = []
    already_tbr = []
    newly_added = []
    skipped_errors = []
    to_append = []  # titles in order to append to queue

    for book in books:
        title = (book.get("title") or "").strip()
        author = (book.get("author") or "").strip()
        genre = (book.get("genre") or "").strip()
        words = book.get("words")
        if not title or not author:
            continue

        title_lower = title.lower()

        # Skip already-read books
        if title_lower in read_titles:
            already_read.append(title)
            continue

        # Already in TBR
        if title_lower in tbr_titles:
            already_tbr.append(title)
            # Still append to queue if not already there
            if title_lower not in queue_set:
                to_append.append(title)
            continue

        # Add to TBR (no scores — series bulk-add)
        if genre not in allowed_genres:
            genre = allowed_genres[0] if allowed_genres else "Fantasy"
        buf = io.StringIO()
        try:
            with contextlib.redirect_stdout(buf):
                ok = db_write.add_recommendation(
                    title, genre, author, scores={},
                    series=series_canonical,
                    words=int(words) if words else None,
                    done=0,
                    require_scores=False,
                    user_id=user_id,
                )
        except Exception as e:
            skipped_errors.append(f"{title}: {e}")
            continue
        if ok:
            newly_added.append(title)
            tbr_titles.add(title_lower)
            if title_lower not in queue_set:
                to_append.append(title)
        else:
            skipped_errors.append(f"{title}: {buf.getvalue().strip()}")

    # Append to queue
    if to_append:
        new_queue = current_queue + to_append
        buf2 = io.StringIO()
        try:
            with contextlib.redirect_stdout(buf2):
                db_write.update_queue(new_queue, user_id=user_id)
        except Exception as e:
            raise core._server_error(e, "Queue update failed")

    summary_parts = []
    total = len(already_read) + len(already_tbr) + len(newly_added)
    if already_read:
        summary_parts.append(f"{len(already_read)} already read and skipped")
    if newly_added:
        summary_parts.append(f"{len(newly_added)} newly added to your TBR")
    if already_tbr:
        summary_parts.append(f"{len(already_tbr)} already in your TBR")
    appended_count = len(to_append)

    if appended_count == 0 and not already_read:
        message = f"All books from {series_canonical} are already in your queue."
    else:
        detail = " · ".join(summary_parts) if summary_parts else ""
        message = f"Added {appended_count} book{'s' if appended_count != 1 else ''} from {series_canonical} to the queue"
        if detail:
            message += f" — {detail}"
        message += "."

    return {
        "ok": True,
        "ambiguous": False,
        "series_canonical": series_canonical,
        "total_books": total,
        "already_read": len(already_read),
        "already_tbr": len(already_tbr),
        "newly_added": len(newly_added),
        "appended_to_queue": appended_count,
        "appended_titles": to_append,
        "message": message,
        "errors": skipped_errors,
    }


# "Why this score" → "how it got there": the inputs to describe a saved prediction
# as the model's read plus the tuning to this reader. Presentation only (see
# score_explain.explain_how). Cached per tenant on the same key as the correction
# statics, since the taste gaps are built from that same pairs table.
_why_how_cache = core._LRUCache(core._TENANT_CACHE_MAX)   # uid -> (key, ctx)


def _why_how_context(user_id, books_e):
    """(cache, anchors, web, gaps_genre, gaps_author, borrowed) for this reader, or
    None when the research path isn't available. Best-effort: never raises."""
    if core._rp is None or core._repred is None:
        return None
    uid = core._uid(user_id)
    key = (core._engine_epoch.get(uid, 0), core._engine_epoch.get(core.SEED_USER_ID, 0),
           core._research_cache_mtime())
    hit = _why_how_cache.get(uid)
    if hit is not None and hit[0] == key:
        return hit[1]
    try:
        corr_pool = core._correction_pool(user_id, books_e)
        pairs, _models = core._corr_statics(user_id, corr_pool)
        if pairs is None:
            return None
        cache = core._rp.load_cache()
        anchors = sa.load_anchors(user_id)
        web = None
        if core._hybrid is not None and core._hybrid.HYBRID_SOURCING_DEFAULT:
            try:
                web = core._hybrid._shared_web()
            except Exception:
                web = None
        gaps_genre, gaps_author = score_explain.taste_gaps(
            pairs, core._get_engine(user_id)[2], db_write.FICTION_COMPONENTS)
        ctx = (cache, anchors, web, gaps_genre, gaps_author, len(corr_pool) != len(books_e))
    except Exception:
        return None
    _why_how_cache[uid] = (key, ctx)
    return ctx


def _why_how(ctx, title, author, genre, category_avgs, weights, gcw, wa_plain):
    """The `how` block for one saved rec, or None (uncached book, no context)."""
    if ctx is None:
        return None
    cache, anchors, web, gaps_genre, gaps_author, borrowed = ctx
    try:
        raw, _conf, _src = core._repred._raw_scores_for(
            title, author, genre, cache, web, web_cache_only=True, allow_research=False)
        if raw is None:
            return None
        raw = sa.remap_scores(raw, anchors)
        return score_explain.explain_how(raw, category_avgs, weights, gcw, wa_plain,
                                         genre, author, gaps_genre, gaps_author, borrowed)
    except Exception:
        return None


@router.get("/api/read-queue")
def get_read_queue(blurbs: bool = True, lean: bool = False,
                   user_id: str = Depends(auth.get_current_user_id),
                   user_md: dict = Depends(auth.get_current_user_metadata)):
    """Return all not-done recommendations with flat component scores and predicted rank.

    `lean=1` is what the app's own lists ask for. It OMITS `blurb` and `why`, which only
    render inside an opened book (GET /api/recommendations/{title}/detail serves them
    there), and sends components to 4 decimals like every other score here. Together
    they are two thirds of this response on a large TBR, and `why` is a third of its
    compute. `keywords` is NOT droppable: the page's keyword filter searches it
    client-side over the whole list. The default keeps every field, so the static export
    and the public-profile delegation are unchanged. `blurbs=0` drops only the blurbs:
    an older open page still asks for that."""
    return _read_queue(user_id, user_md, blurbs=blurbs and not lean, why=not lean,
                       component_decimals=4 if lean else None)


def _read_queue(user_id, user_md, *, blurbs, why, component_decimals=None, only=None):
    """The read-queue payload. `only` narrows it to one title (case-insensitive): the
    book's own detail is built by the same code as the list, so they cannot disagree."""
    core._ensure_cold_folded(user_id, user_md)
    books, gw, gcw = core._get_engine(user_id)[:3]
    rated_wa = books["WA"].values
    # Same-author analog counts drive the conformal interval bucket (author is the
    # engine's innermost density tier). Precompute once so the per-rec lookup is O(1).
    # Same-genre counts gate the favorite-genre cold-start prior the same way.
    author_counts = books["Author"].value_counts()
    genre_counts = books["Genre"].value_counts()
    cold_term = core._get_cold_term(user_id, user_md.get("word_count_pref"),
                               user_md.get("fav_authors"),
                               user_md.get("fav_genres"),
                               user_md.get(core.STAR_GENRE_OFFSETS_KEY))

    COMPONENTS = db_write.FICTION_COMPONENTS
    comp_cols = ", ".join(f'"{c}"' for c in COMPONENTS)
    con = db_backend.connect(db_write.DB, readonly=True)   # SELECT only
    rows = con.execute(
        f'SELECT title, author, genre, series, series_number, words, blurb, keywords, {comp_cols} '
        f'FROM recommendations WHERE done=0 AND user_id=?',
        (user_id,)
    ).fetchall()
    con.close()
    dnf = db_write.dnf_titles("fiction", user_id=user_id)   # off To-Read while DNF
    rows = [r for r in rows if r[0] not in dnf]
    if only is not None:
        rows = [r for r in rows if (r[0] or "").strip().lower() == only.strip().lower()]

    # Where each predicted WA would land in the Tier List today (presentation of
    # the served `wa`; the banding is the engine's, see _tier_lookup).
    tier_of = core._tier_lookup(books, "WA", views_mod.tier_bands)
    # "Why this score": the reader's genre/author averages, to place each served WA
    # against (presentation only — see score_explain.py).
    why_genre, why_author = score_explain.library_baselines(books) if why else ({}, {})
    how_ctx = _why_how_context(user_id, books) if why else None

    result = []
    for r in rows:
        title, author, genre, series, series_number, words, blurb, keywords = r[:8]
        comp_vals = dict(zip(COMPONENTS, r[8:]))

        components = {
            c: core._clean(float(v)) if v is not None else None
            for c, v in comp_vals.items()
        }

        genre_str = (genre or "Unknown").strip()
        wa = 0.0
        category_avgs = {}
        for cat in db_loader.CATEGORY_OF_INTEREST:
            wcat = db_loader._weighted_cat_avg(comp_vals, genre_str, cat, gcw)
            category_avgs[cat] = round(wcat, 4)
            wa += wcat * ((gw.get(genre_str, {}) or {}).get(cat, 0) or 0)

        # Cold-start term on the no-analog slice — keeps this rec's WA (and its rank
        # here) consistent with what the Predict page showed for the same book.
        n_author = int(author_counts.get((author or "").strip(), 0))
        n_genre = int(genre_counts.get(genre_str, 0))
        wa_plain = wa
        wa = core._cold_adjust_rec_wa(wa, words, series_number, author, genre_str,
                                 n_author, n_genre, cold_term, user_id=user_id)
        predicted_rank = int((rated_wa > wa).sum() + 1)

        rec = {
            "title": (title or "").strip(),
            "author": (author or "").strip(),
            "genre": genre_str,
            "series": (series or "").strip().strip("'\""),
            "series_number": core._norm_snum(series_number),
            "words": words,
            "keywords": keywords or "",
            "components": components,
            "wa": round(wa, 4),
            "predicted_rank": predicted_rank,
            "category_avgs": category_avgs,
        }
        if component_decimals is not None:
            rec["components"] = {c: None if v is None else round(v, component_decimals)
                                 for c, v in components.items()}
        if why:
            rec["why"] = score_explain.explain(
                category_avgs, gw.get(genre_str, {}) or {}, wa_plain, wa,
                genre_str, author, why_genre, why_author)
            how = _why_how(how_ctx, rec["title"], rec["author"], genre_str, category_avgs,
                           gw.get(genre_str, {}) or {}, gcw, wa_plain)
            if how is not None:
                rec["why"]["how"] = how
        rec.update(tier_of(wa) or {})
        if blurbs:
            rec["blurb"] = blurb or ""
        # Honest 80% prediction interval — the SAME density-bucketed LOO residual
        # table served on the Predict page, keyed by how many same-author books the
        # library holds. The point estimate is a shrunk expected value; this is the
        # calibrated spread around it (bounded to the 0–10 WA scale). Omitted when
        # no residual table is loaded, so a width is never invented.
        iv = _intervals.interval_for(core._RESIDUALS, n_author, core._ENGINE_HASH)
        if iv is not None:
            hw = iv["half_width"]
            rec["wa_low"] = round(max(0.0, wa - hw), 4)
            rec["wa_high"] = round(min(10.0, wa + hw), 4)
            rec["interval_label"] = iv["bucket_label"]
            rec["interval_stale"] = iv["stale"]
            # "Upside" for ranking: a REALISTIC good outcome, not the interval
            # ceiling. wa_high is the ~P90 outcome (beaten ~1 in 10) — too
            # optimistic to expect across a whole TBR. UPSIDE_FRAC scales the
            # headroom to the ~P75 outcome (beaten ~1 in 4): on the researched LOO
            # residuals the one-sided P75 upside is 43% of the P80 half-width. Still
            # density-scaled, so thin-author/frontier books keep proportionally more
            # upside — just not the best case.
            rec["upside"] = round(min(10.0, wa + core.UPSIDE_FRAC * hw), 4)
        result.append(rec)

    pages = db_write.pages_by_title("fiction", user_id=user_id)
    for r in result:
        r["pages"] = pages.get(r["title"])
    genres = sorted(set(r["genre"] for r in result if r["genre"]))
    return {"recommendations": result, "genres": genres}

class SaveRecommendationRequest(BaseModel):
    save_id: Optional[str] = Field(default=None, min_length=1, max_length=64, pattern=r"^[a-zA-Z0-9-]+$")
    title: str
    genre: str
    author: str
    scores: dict[str, float]
    words: Optional[int] = None
    blurb: Optional[str] = None
    keywords: Optional[str] = None
    series: Optional[str] = None
    series_number: Optional[int] = None


# ─────────────────────────────────────────────────────────────────────────────
# GENERATE BLURB & KEYWORDS
# ─────────────────────────────────────────────────────────────────────────────

class GenerateMetaRequest(BaseModel):
    title: core._CleanText
    author: core._CleanText
    genre: str


@router.get("/api/recommendations/{title}/detail")
def get_recommendation_detail(title: str,
                              user_id: str = Depends(auth.get_current_user_id),
                              user_md: dict = Depends(auth.get_current_user_metadata)):
    """What an opened To-Read book shows beyond its list row: `blurb` and `why`.

    The lazy half of `/api/read-queue?lean=1`. Read-only and tenant-scoped, so it can
    never surface another reader's prose. `blurb` is "" (not a 404) when the book has
    none yet, which is what lets the card offer to generate one. 404 only when the reader
    has no such active recommendation."""
    recs = _read_queue(user_id, user_md, blurbs=True, why=True, only=title)["recommendations"]
    if not recs:
        raise HTTPException(status_code=404, detail="No such recommendation.")
    return {"blurb": recs[-1]["blurb"], "why": recs[-1]["why"]}


@router.get("/api/recommendations/{title}/blurb")
def get_recommendation_blurb(title: str,
                             user_id: str = Depends(auth.get_current_user_id)):
    """One recommendation's stored blurb, for pages opened before `/detail` existed.

    Read-only and tenant-scoped, so it can never surface another reader's prose. Returns
    an empty string (not 404) when the row exists but has no blurb yet, which is exactly
    what the card needs to decide between rendering a blurb and offering to generate one.
    404 only when the reader has no such active recommendation. Unthrottled, like the
    other tenant-scoped data GETs — it is one indexed row read, auth-gated, and only
    reachable for the caller's own recommendations."""
    con = db_backend.connect(db_write.DB, readonly=True)
    row = con.execute(
        "SELECT blurb FROM recommendations "
        "WHERE LOWER(title)=LOWER(?) AND done=0 AND user_id=? ORDER BY id DESC LIMIT 1",
        (title.strip(), user_id)).fetchone()
    con.close()
    if row is None:
        raise HTTPException(status_code=404, detail="No such recommendation.")
    return {"blurb": row[0] or ""}


@router.post("/api/recommendations/generate-meta")
def generate_recommendation_meta(req: GenerateMetaRequest, request: Request,
                                 user_id: str = Depends(auth.get_current_user_id)):
    """Generate blurb + keywords for a recommendation that was added without research."""
    core._rate_limit(request, "llm", **core._RL_LLM, user_id=user_id)
    spend_cap.require(user_id)
    if core._rp is None:
        raise HTTPException(status_code=500, detail="research_predict not available")
    try:
        client = core._rp.get_client()
    except FileNotFoundError:
        raise HTTPException(status_code=503,
                            detail="apikey.txt not found — add your Anthropic API key.")
    except Exception as e:
        raise HTTPException(status_code=503, detail="The prediction service is temporarily unavailable.")
    try:
        blurb, keywords = core._rp.generate_blurb_keywords(req.title, req.author, req.genre, client)
    except Exception as e:
        raise core._server_error(e, "Generation failed")
    if not blurb and not keywords:
        raise HTTPException(status_code=422,
                            detail="Model returned nothing usable for this book — try again.")
    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            db_write.set_recommendation_meta(req.title, blurb or None, keywords or None,
                                             user_id=user_id)
    except Exception as e:
        raise core._server_error(e)
    return {"ok": True, "blurb": blurb or "", "keywords": keywords or ""}


@timing.timed
def _enrich_recommendation(req: "SaveRecommendationRequest", user_id: str):
    """Generate the rich house-style blurb and resolve series + ordinal at SAVE
    time (deferred from scoring so the two extra LLM calls are only paid for
    books actually kept). Best-effort: returns (blurb, series, series_number),
    falling back to whatever the request already carried if the LLM is
    unavailable or the calls fail. The blurb's WA/CI frame is built from the
    caller's OWN engine (user_id-scoped)."""
    blurb = req.blurb or None
    series = req.series or None
    series_number = req.series_number or None

    if core._rp is None:
        return blurb, series, series_number
    try:
        client = core._rp.get_client()
    except Exception:
        return blurb, series, series_number  # no key → keep what was passed

    # Series + ordinal via the shared meta-prompt path.
    try:
        meta = None if series and series_number is not None else core._lookup_series_meta(client, req.title, req.author)
        if meta and meta["series"]:
            series = meta["series"]
            series_number = meta["series_number"]
    except Exception:
        pass

    # Rich blurb from the corrected scores + the reader's own library. Needs the
    # engine for WA/CI, grounding counts, and the analog source.
    if req.scores:
        try:
            books_e, gw_e, gcw_e, _coeffs, _r2, _resid_sd, _ginfo, _up = core._get_engine(user_id)
            genre = req.genre
            wa = 0.0
            for cat in db_loader.CATEGORY_OF_INTEREST:
                wcat = db_loader._weighted_cat_avg(req.scores, genre, cat, gcw_e)
                wa += wcat * ((gw_e.get(genre, {}) or {}).get(cat, 0) or 0)
            n_genre = int((books_e["Genre"] == genre).sum())
            n_author = int((books_e["Author"] == req.author).sum())
            # Confidence frame for the blurb = the SAME served conformal 80% band
            # (density-bucketed by same-author analogs), never the overconfident
            # ±1.645·resid_sd band. Soft default only if no residual table loaded.
            _iv = _intervals.interval_for(core._RESIDUALS, n_author, core._ENGINE_HASH)
            half = _iv["half_width"] if _iv else 0.5
            ci = (wa - half, wa + half)
            read_books = [
                (str(r["Book"]), str(r["Author"]), str(r["Genre"]))
                for _, r in books_e.iterrows()
            ]
            rich = core._rp.generate_rich_blurb(
                client, req.title, req.author, genre,
                req.scores, wa, ci, n_genre, n_author, read_books,
                analogs=core._rp.closest_shelf_analogs(req.scores, books_e,
                                                  exclude_title=req.title,
                                                  genre=genre),
            )
            if rich:
                blurb = rich
        except Exception:
            pass

    return blurb, series, series_number


def _finish_metadata(req, user_id, saved_row):
    blurb, series, number = _enrich_recommendation(req, user_id)
    changes = {}
    if blurb and blurb != req.blurb:
        changes["blurb"] = blurb
    if series and (not req.series or (req.series == series and req.series_number is None and number is not None)):
        changes.update(series=series, series_number=db_write._norm_series_number(number))
    if changes:
        timing.emit("metadata_finished", outcome="updated" if saved_row.apply(changes) else "skipped")


@router.post("/api/recommendations")
def save_recommendation(req: SaveRecommendationRequest,
                        user_id: str = Depends(auth.get_current_user_id),
                        user_md: dict = Depends(auth.get_current_user_metadata)):
    """Commit the supplied prediction before optional metadata and review work."""
    # A first visit can go directly to Predict. The legacy migration must
    # snapshot old rows before inserting a score that already includes the prior.
    uid = core._uid(user_id)
    if not core._cold_fold_done(uid):
        core._fold_saved_recs(uid, core._without_own_level(core._user_cold_term(uid, user_md)))
    receipt = []
    blurb, series, series_number = req.blurb or None, req.series or None, req.series_number

    buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(buf):
            ok = db_write.add_recommendation(
                req.title, req.genre, req.author, req.scores,
                series=series,
                series_number=series_number,
                words=req.words or None,
                blurb=blurb,
                keywords=req.keywords or None,
                user_id=user_id, receipt=receipt, save_id=req.save_id,
            )
    except Exception as e:
        raise core._server_error(e)
    out = buf.getvalue().strip()
    if not ok:
        msg = out.replace("✗", "").strip()
        raise core.save_refusal("fiction", req.title, msg or "Could not save recommendation.", user_id)

    if not receipt:
        return {"ok": True, "message": "Save confirmed", "replayed": True}
    # Ground the saved rec in the BACKGROUND (off this response): run the deferred
    # web_search server-side and upgrade its stored scores from memory to the
    # calibrated grounded prediction. Non-blocking + best-effort — the save returns
    # now; the upgrade lands async and shows on the next fetch. A no-op (cache hit,
    # already grounded) for a book the client already refined. Bounded width keeps
    # it polite to the rate limiter (see _ground_executor).
    metadata = core.submit_metadata(_finish_metadata, req, user_id, receipt[0])
    queued = _submit_background_ground(req.title, req.author, req.genre, user_id,
                                       user_md, receipt[0], metadata)
    return {"ok": True, "message": out.replace("✓", "").strip(),
            "review_id": queued, "metadata_queued": metadata is not None,
            "blurb": blurb or "", "series": series or "", "series_number": series_number}
