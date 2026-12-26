"""
backend/routers/tuning.py — Per-reader genre / component weights (fiction + nonfiction) and rating-scale anchors.

Split out of backend/main.py. Shared state and helpers are read as
`core.<name>` so a rebinding in backend.core is seen here.
"""

from backend import core  # first: runs the shared setup (sys.path, os.chdir)
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
import db_write
import user_weights
import score_anchors as sa
import auth

router = APIRouter()


@router.get("/api/weights")
def get_weights(user_id: str = Depends(auth.get_current_user_id)):
    """The caller's EFFECTIVE genre + component weights — global defaults overlaid
    with their own overrides, plus per-group `customized` flags — for the weights
    editor. Read-only."""
    return user_weights.effective_weights(user_id)


@router.put("/api/weights/genre/{genre}")
def put_genre_weights(genre: str, req: core.GenreWeightsRequest,
                      user_id: str = Depends(auth.get_current_user_id)):
    """Override the 5 category weights (Story/Character/Theme/Aesthetics/
    Worldbuilding) for one genre, for the caller. Normalized to sum 1.0."""
    if not db_write.set_genre_weights(genre, req.weights, user_id=user_id):
        raise HTTPException(
            status_code=422,
            detail=f"Could not set category weights for '{genre}'. "
                   "Provide the 5 categories as non-negative numbers.")
    core._invalidate_engine(user_id)
    return {"ok": True}


@router.put("/api/weights/component/{genre}/{category}")
def put_component_weights(genre: str, category: str, req: core.ComponentWeightsRequest,
                          user_id: str = Depends(auth.get_current_user_id)):
    """Override the within-category component weights for one (genre, category),
    for the caller. Must supply exactly that group's components; normalized to
    sum 1.0."""
    if not db_write.set_component_weights(genre, category, req.weights,
                                          user_id=user_id):
        raise HTTPException(
            status_code=422,
            detail=f"Could not set component weights for '{genre}' / {category}. "
                   "Supply exactly that category's components as non-negative numbers.")
    core._invalidate_engine(user_id)
    return {"ok": True}


@router.post("/api/weights/reset")
def post_reset_weights(req: core.ResetWeightsRequest,
                       user_id: str = Depends(auth.get_current_user_id)):
    """Revert the caller's weight overrides to the global defaults. Scope: whole
    account (no body), one genre (`genre`), or one component split (`genre` +
    `category`)."""
    if not db_write.reset_weights(user_id=user_id, genre=req.genre,
                                  category=req.category):
        raise HTTPException(status_code=422, detail="Could not reset weights.")
    core._invalidate_engine(user_id)
    return {"ok": True}


@router.post("/api/weights/genre")
def post_add_genre(req: core.AddGenreRequest,
                   user_id: str = Depends(auth.get_current_user_id)):
    """Create a PRIVATE fiction genre for the caller (category weights, plus
    component splits when given, else equal). It becomes selectable when adding
    books and rankable."""
    if not db_write.add_genre(req.name, req.weights, user_id=user_id,
                              component_weights=req.components):
        raise HTTPException(
            status_code=422,
            detail=f"Could not add genre “{req.name}”. It may already exist, or the "
                   "category weights are missing/invalid.")
    core._invalidate_engine(user_id)
    return {"ok": True}


@router.patch("/api/weights/genre/{genre}")
def patch_genre_name(genre: str, req: core.RenameGenreRequest,
                     user_id: str = Depends(auth.get_current_user_id)):
    """Rename one of the caller's PRIVATE fiction genres; its books, to-read books
    and weights follow. Refused for built-in genres and names already in use."""
    if not db_write.rename_user_genre(genre, req.name, user_id=user_id):
        raise HTTPException(
            status_code=422,
            detail=f"Could not rename “{genre}”. It must be one of your own genres, and "
                   "the new name can't already be in use or contain a slash.")
    core._invalidate_engine(user_id)
    return {"ok": True}


@router.delete("/api/weights/genre/{genre}")
def delete_genre(genre: str, user_id: str = Depends(auth.get_current_user_id)):
    """Delete one of the caller's PRIVATE fiction genres. Refused for global
    genres or if any of the caller's books still use it."""
    if not db_write.delete_user_genre(genre, user_id=user_id):
        raise HTTPException(
            status_code=422,
            detail=f"Could not delete “{genre}”. It must be one of your own genres "
                   "with no books or predictions assigned to it.")
    core._invalidate_engine(user_id)
    return {"ok": True}


# ─────────────────────────────────────────────────────────────────────────────
# SCORE ANCHORS  (the reader's prose→number rating scale)
# ─────────────────────────────────────────────────────────────────────────────
# Grounded research turns what reviewers SAY about a book into 0-10 component
# scores through a fixed sentiment table ("really strong / recommend it" → 8.0-8.5).
# These routes let each tenant set their own number for each of the seven bands;
# score_anchors applies them as a monotone remap of the raw research vector, before
# the engine's corrections. No engine invalidation is needed — the anchors touch the
# RESEARCH input, not the weights the cached engine is built from, so they take
# effect on the next prediction. Books already predicted keep their stored scores
# until they're re-predicted (same as a weights change re-ranking, not re-scoring).
class ScoreAnchorsRequest(BaseModel):
    anchors: dict[str, float]          # every band key -> its 0-10 centre


@router.get("/api/score-anchors")
def get_score_anchors(user_id: str = Depends(auth.get_current_user_id)):
    """The caller's EFFECTIVE rating-scale anchors: one row per sentiment band
    (label, canonical range, default, their value) plus a `customized` flag, for
    the anchor editor in the first-run tutorial. Read-only."""
    return sa.effective_anchors(user_id)


@router.put("/api/score-anchors")
def put_score_anchors(req: ScoreAnchorsRequest,
                      user_id: str = Depends(auth.get_current_user_id)):
    """Set the caller's rating-scale anchors. Must supply every band, each a
    number in 0-10, nondecreasing from "bad / DNF" up to "best in genre" (an
    inversion would reorder books rather than re-price them)."""
    if not db_write.set_score_anchors(req.anchors, user_id=user_id):
        raise HTTPException(
            status_code=422,
            detail="Could not save your rating scale. Give every band a number "
                   "between 0 and 10, rising from the weakest band to the best.")
    return {"ok": True}


@router.post("/api/score-anchors/reset")
def post_reset_score_anchors(user_id: str = Depends(auth.get_current_user_id)):
    """Revert the caller to the canonical anchor table (the identity remap)."""
    db_write.reset_score_anchors(user_id=user_id)
    return {"ok": True}
