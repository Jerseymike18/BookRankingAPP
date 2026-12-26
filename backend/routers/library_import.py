"""
backend/routers/library_import.py — library import (Goodreads or StoryGraph): upload, staging, enrichment and commit.

Split out of backend/main.py. Shared state and helpers are read as
`core.<name>` so a rebinding in backend.core is seen here.
"""

from backend import core  # first: runs the shared setup (sys.path, os.chdir)
import spend_cap
import os
import io
import contextlib
from fastapi import APIRouter, HTTPException, BackgroundTasks, Depends, Request
from pydantic import BaseModel
from typing import Optional
import db_write
import library_csv
import import_enrich
import auth

router = APIRouter()


# ────────────────────────────── Library import ──────────────────────────────
# Onboarding accelerator: a signed-in user uploads their Goodreads or StoryGraph
# export CSV; we tell which by its header row, parse it (library_csv — pure, no
# DB) and stage the metadata per-user (db_write import_staging). No component scores are created
# here. Read-shelf books become a ranking backlog the user works through;
# to-read books drain to recommendations at commit (a later phase). Every route
# is auth-gated on the caller + keyed to its own rate-limit bucket; all staging
# reads/writes are tenant-scoped by user_id in db_write.
_MAX_CSV_CHARS = 8_000_000  # ~8 MB of text — a very large library export


class LibraryImportRequest(BaseModel):
    csv_text: str
    filename: Optional[str] = None


class ImportCommitRequest(BaseModel):
    batch_id: Optional[str] = None
    ids: Optional[list[str]] = None


class StagingRowUpdate(BaseModel):
    """A review edit. Only the fields the client actually sends are applied
    (model_dump(exclude_unset=True)); an explicit null clears a field."""
    kind: Optional[str] = None
    title: Optional[core._CleanText] = None
    author: Optional[core._CleanText] = None
    genre: Optional[core._CleanText] = None
    series: Optional[core._CleanText] = None
    series_number: Optional[int] = None
    words: Optional[int] = None
    year_read: Optional[int] = None
    read_month: Optional[int] = None
    state: Optional[str] = None


# The path predates StoryGraph support and is kept so an open page still uploads.
@router.post("/api/import/goodreads")
def import_library(payload: LibraryImportRequest, background_tasks: BackgroundTasks,
                   request: Request, user_id: str = Depends(auth.get_current_user_id)):
    """Parse an uploaded Goodreads or StoryGraph export CSV (`source` in the reply
    says which), stage its rows for review, and kick a
    background pass that classifies kind (fiction/nonfiction) + genre (cheap Sonnet).
    Returns the parse summary + how many rows were staged / skipped as duplicate, and
    whether background enrichment was scheduled (the client then polls
    GET /api/import/status). IMPORT_AUTOENRICH=0 disables the auto-classify."""
    core._rate_limit(request, "import", **core._RL_IMPORT, user_id=user_id)
    text = payload.csv_text or ""
    if len(text) > _MAX_CSV_CHARS:
        raise HTTPException(
            status_code=413,
            detail="CSV is too large — export a smaller library or split the file.")
    try:
        source, rows, summary = library_csv.parse_library_csv(text)
    except library_csv.UnrecognisedExport as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=422, detail=f"Could not parse CSV: {e}")
    if not rows:
        raise HTTPException(
            status_code=422,
            detail="No books found in that file. Is it your whole library export?")
    try:
        result = db_write.stage_import_rows(user_id, rows, source=source)
    except Exception as e:
        raise core._server_error(e)
    enriching = bool(result["staged"]) and os.environ.get("IMPORT_AUTOENRICH", "1") != "0"
    # A run classifies at most import_enrich.max_per_run() rows; anything past that
    # stays enrich_state='pending' and NOTHING re-runs on its own. Report the count
    # so the client can say so and offer POST /api/import/enrich, rather than
    # polling a `pending` figure that can never reach zero.
    deferred = max(0, result["staged"] - import_enrich.max_per_run()) if enriching else 0
    if enriching:
        background_tasks.add_task(
            import_enrich.enrich_pending, user_id, batch_id=result["batch_id"])
    return {"ok": True, "source": source, "parse": summary, "enriching": enriching,
            "enrich_deferred": deferred, **result}


@router.post("/api/import/enrich")
def rerun_import_enrichment(background_tasks: BackgroundTasks, request: Request,
                            batch_id: Optional[str] = None,
                            user_id: str = Depends(auth.get_current_user_id)):
    """Classify the caller's still-`pending` staging rows. The upload path already
    schedules one pass, but that pass is capped (import_enrich.max_per_run) and dies
    with its worker — so a large library, or a redeploy landing mid-run, left rows
    pending with no way to finish them but classifying every one by hand. This is
    that way.

    BACKGROUND, like the upload's pass and for the same reason: a full batch is
    hundreds of Sonnet calls and can run for minutes, which is not a request to hold
    a connection open for. The client resumes the same poll it already uses
    (GET /api/import/status), so the progress bar simply starts moving again.

    Only ever touches rows still marked `pending`, so it converges rather than redoing
    work — and reports how many are outstanding so the client knows whether another
    pass will be needed after this one.

    Metered on the shared `llm` bucket, not the `import` one: each row is a paid
    Sonnet call, and that is the "does exceeding it cost money" rule."""
    core._rate_limit(request, "llm", **core._RL_LLM, user_id=user_id)
    if os.environ.get("IMPORT_AUTOENRICH", "1") == "0":
        raise HTTPException(status_code=409,
                            detail="Automatic classification is turned off for this deployment.")
    try:
        rows = db_write.get_staging_rows(user_id, batch_id=batch_id, limit=10 ** 9)
    except Exception as e:
        raise core._server_error(e)
    pending = sum(1 for r in rows if r.get("enrich_state") == "pending")
    if not pending:
        return {"ok": True, "pending": 0, "started": 0, "deferred": 0}
    spend_cap.require(user_id)
    background_tasks.add_task(import_enrich.enrich_pending, user_id, batch_id=batch_id)
    started = min(pending, import_enrich.max_per_run())
    return {"ok": True, "pending": pending, "started": started,
            "deferred": pending - started}


@router.get("/api/import/staging")
def list_import_staging(request: Request,
                        batch_id: Optional[str] = None,
                        shelf: Optional[str] = None,
                        state: Optional[str] = None,
                        user_id: str = Depends(auth.get_current_user_id)):
    """The caller's import-staging rows (review buffer + read-shelf ranking
    backlog), with per-shelf counts. Filterable by batch / shelf / state."""
    core._rate_limit(request, "import", **core._RL_IMPORT, user_id=user_id)
    rows = db_write.get_staging_rows(
        user_id, batch_id=batch_id, shelf=shelf, state=state)
    by_shelf, by_enrich = {}, {}
    for r in rows:
        by_shelf[r["shelf"]] = by_shelf.get(r["shelf"], 0) + 1
        by_enrich[r["enrich_state"]] = by_enrich.get(r["enrich_state"], 0) + 1
    return {"rows": rows, "count": len(rows),
            "by_shelf": by_shelf, "by_enrich": by_enrich}


@router.get("/api/import/status")
def import_status(request: Request, batch_id: Optional[str] = None,
                  user_id: str = Depends(auth.get_current_user_id)):
    """Cheap progress counts for polling an import while background enrichment runs:
    {total, by_state, by_enrich}. Enrichment is done when by_enrich has no 'pending'."""
    core._rate_limit(request, "import", **core._RL_IMPORT, user_id=user_id)
    return db_write.staging_status(user_id, batch_id=batch_id)


@router.post("/api/import/commit")
def commit_import(payload: ImportCommitRequest, request: Request,
                  user_id: str = Depends(auth.get_current_user_id),
                  user_md: dict = Depends(auth.get_current_user_metadata)):
    """Fan reviewed staging rows into the library: to-read + currently-reading become
    recommendations (predicted later); did-not-finish books go to the DNF shelf; read
    rows stay as the ranking backlog. Rows
    missing kind/genre are skipped and reported (they stay in staging to fix).
    Currently-reading is treated as a to-read recommendation here — `recommendations`
    has no status column, and a fiction book reads as "currently reading" by sitting at
    the top of the ordered queue, so the shelf distinction needs no field of its own.

    Also derives the reader's star-based per-genre taste offsets HERE, which is the only
    correct moment: the `read` rows carry `goodreads_rating`, and ranking a book deletes
    its staging row — so waiting until later would find the ratings gone."""
    core._rate_limit(request, "import", **core._RL_IMPORT, user_id=user_id)
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            result = db_write.commit_staged(
                user_id, batch_id=payload.batch_id, ids=payload.ids)
    except Exception as e:
        raise core._server_error(e)
    return {"ok": True, **result, "genre_offsets": core._refresh_genre_offsets(user_id, user_md)}


@router.put("/api/import/staging/{staging_id}")
def update_import_staging(staging_id: str, payload: StagingRowUpdate, request: Request,
                          user_id: str = Depends(auth.get_current_user_id)):
    """Apply a review edit (genre / kind / series / …) to one staging row. Only
    the provided fields change. 404 if the row isn't the caller's."""
    core._rate_limit(request, "import", **core._RL_IMPORT, user_id=user_id)
    fields = payload.model_dump(exclude_unset=True)
    try:
        row = db_write.update_staging_row(user_id, staging_id, fields)
    except db_write.ValidationError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        raise core._server_error(e)
    if row is None:
        raise HTTPException(status_code=404, detail="Staging row not found.")
    return row


@router.delete("/api/import/staging/{staging_id}")
def delete_import_staging(staging_id: str, request: Request,
                          user_id: str = Depends(auth.get_current_user_id)):
    """Drop one staging row (discard a book from the import)."""
    core._rate_limit(request, "import", **core._RL_IMPORT, user_id=user_id)
    if not db_write.delete_staging_row(user_id, staging_id):
        raise HTTPException(status_code=404, detail="Staging row not found.")
    return {"ok": True}


@router.delete("/api/import/batch/{batch_id}")
def delete_import_batch(batch_id: str, request: Request,
                        user_id: str = Depends(auth.get_current_user_id)):
    """Discard an entire import batch."""
    core._rate_limit(request, "import", **core._RL_IMPORT, user_id=user_id)
    return {"ok": True, "deleted": db_write.clear_staging_batch(user_id, batch_id)}
