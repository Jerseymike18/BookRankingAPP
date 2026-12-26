"""
backend/routers/profiles.py — Public profiles: the directory, cross-user reads and library export.

Split out of backend/main.py. Shared state and helpers are read as
`core.<name>` so a rebinding in backend.core is seen here.
"""

from backend import core  # first: runs the shared setup (sys.path, os.chdir)
import re
import datetime
import db_backend
from fastapi import APIRouter, HTTPException, Depends, Request
from typing import Optional
import db_write
import read_together
import score_anchors as sa
import shelf_export
import auth
import guest_link
# The cross-user routes are thin delegations to the tenant-scoped handlers.
from backend.routers.books import get_books, get_tiers
from backend.routers.nonfiction import get_nf_books, get_nf_read_queue, get_nf_tiers
from backend.routers.reading import get_combined_stats
from backend.routers.to_read import _read_queue, get_read_queue

router = APIRouter()


def _book_count(table: str, user_id: str) -> int:
    """Cheap COUNT(*) for a tenant's rated library — used by the directory so it
    doesn't have to warm every public tenant's full engine just to show a count.
    `table` is a fixed literal ('books' / 'nonfiction_books'), never user input."""
    con = db_backend.connect(db_write.DB, readonly=True)
    try:
        r = con.execute(
            f"SELECT COUNT(*) FROM {table} WHERE user_id=?", (user_id,)).fetchone()
    finally:
        con.close()
    return int(r[0]) if r and r[0] is not None else 0


def _resolve_public_target(handle: str, guest_of: str = "") -> str:
    """Resolve a PUBLIC profile handle → its user_id, or raise 404. Returns 404
    (never 403) for a missing OR private handle, so a private handle's existence is
    never confirmed. This is the one intentional cross-tenant read; the caller has
    already been authenticated + rate-limited as the viewer.

    One exception: a GUEST of the profile's owner (see guest_link.py) may read it
    even while it is private. `guest_of` must come from the viewer's verified
    app_metadata — never from anything the viewer can set."""
    prof = db_write.get_profile_by_handle(handle)
    if prof is None:
        raise HTTPException(status_code=404, detail="Profile not found.")
    if not prof["is_public"] and not (guest_of and prof["user_id"] == guest_of):
        raise HTTPException(status_code=404, detail="Profile not found.")
    return prof["user_id"]


def _cross_user_target(handle: str, request: Request, viewer_id: str) -> str:
    """Rate-limit the VIEWER, then resolve the public target. Shared preamble for
    every cross-user data route."""
    core._rate_limit(request, "profile", **core._RL_PROFILE, user_id=viewer_id)
    guest_of = guest_link.guest_of(
        auth.app_metadata_from_header(request.headers.get("authorization")))
    return _resolve_public_target(handle, guest_of=guest_of)


# ── Public directory (every is_public profile, with book counts) ──
@router.get("/api/profiles/directory")
def get_profiles_directory(request: Request,
                           viewer_id: str = Depends(auth.get_current_user_id)):
    """Browsable list of every public profile. Signed-in only; viewer-keyed rate
    limit. Book counts come from a cheap COUNT (no engine warm-up per tenant)."""
    core._rate_limit(request, "profile", **core._RL_PROFILE, user_id=viewer_id)
    out = []
    for p in db_write.list_public_profiles():
        tuid = p["user_id"]
        out.append({
            "handle": p["handle"],
            "display_name": p["display_name"],
            "fiction_books": _book_count("books", tuid),
            "nonfiction_books": _book_count("nonfiction_books", tuid),
        })
    return {"profiles": out}


# ── One public profile's header (identity + counts) ──
@router.get("/api/users/{handle}")
def get_user_profile(handle: str, request: Request,
                     viewer_id: str = Depends(auth.get_current_user_id)):
    """Header for one public profile: handle, display name, and library sizes."""
    tuid = _cross_user_target(handle, request, viewer_id)
    prof = db_write.get_profile_by_handle(handle)
    return {
        "handle": prof["handle"],
        "display_name": prof["display_name"],
        "fiction_books": _book_count("books", tuid),
        "nonfiction_books": _book_count("nonfiction_books", tuid),
    }


# ── Cross-user data: thin delegations to the existing tenant-scoped handlers,
#    called with the TARGET's user_id. A `kind` query param selects the track. ──
@router.get("/api/users/{handle}/books")
def get_user_books(handle: str, request: Request, kind: str = "fiction",
                   viewer_id: str = Depends(auth.get_current_user_id)):
    tuid = _cross_user_target(handle, request, viewer_id)
    return get_nf_books(user_id=tuid) if kind == "nonfiction" else get_books(user_id=tuid)


@router.get("/api/users/{handle}/tiers")
def get_user_tiers(handle: str, request: Request, kind: str = "fiction",
                   year: Optional[int] = None,
                   viewer_id: str = Depends(auth.get_current_user_id)):
    tuid = _cross_user_target(handle, request, viewer_id)
    if kind == "nonfiction":
        return get_nf_tiers(user_id=tuid)   # nonfiction has no year filter
    return get_tiers(year=year, user_id=tuid)


@router.get("/api/users/{handle}/read-queue")
def get_user_read_queue(handle: str, request: Request, kind: str = "fiction",
                        viewer_id: str = Depends(auth.get_current_user_id)):
    tuid = _cross_user_target(handle, request, viewer_id)
    if kind == "nonfiction":
        return get_nf_read_queue(user_id=tuid)
    # user_md={}: the target's JWT preferences (word-count/fav-authors) aren't
    # reachable cross-user. Data-rich targets use their FITTED cold-start term, so
    # this is a no-op for them; a cold-start target just loses the preference nudge.
    # "_public" also keeps a visit from starting the owner's one-time cold-fold
    # conversion with a term missing their favourite-author / genre priors.
    return get_read_queue(user_id=tuid, user_md={"_public": True})


@router.get("/api/users/{handle}/stats")
def get_user_stats(handle: str, request: Request,
                   viewer_id: str = Depends(auth.get_current_user_id)):
    """Combined fiction+nonfiction stats for the target — the same payload the
    owner's own /stats page uses (also carries combined_ranking for the profile's
    'All' rankings toggle)."""
    tuid = _cross_user_target(handle, request, viewer_id)
    return get_combined_stats(user_id=tuid)


# ─────────────────────────────────────────────────────────────────────────────
# WHAT SHOULD WE READ?  —  picks for the viewer and one public reader
# ─────────────────────────────────────────────────────────────────────────────

def _pair_reader(user_id: str, user_md: dict) -> read_together.Reader:
    """One side of a pair. The To-Read scores are the ones that reader's list serves."""
    books = core._get_engine(user_id)[0]
    numbers = books["Series #"] if "Series #" in books else [None] * len(books)
    return read_together.Reader(
        read=[{"title": t, "author": a, "series": s, "series_number": n} for t, a, s, n in
              zip(books["Book"], books["Author"], books["Series"], numbers)],
        gave_up=db_write.dnf_titles("fiction", user_id=user_id),
        to_read=_read_queue(user_id, user_md, blurbs=False, why=False)["recommendations"])


def _pair_scorer(user_id: str, user_md: dict):
    """score(row) -> this reader's predicted WA for a book on the OTHER reader's list, or
    None. The same core every prediction uses (_predict_rec), on research already saved:
    never a paid call, and nothing is written to either reader's list. A genre this reader
    has no weights for (the other's private one) can't be scored."""
    if core._rp is None or core._repred is None:
        return lambda row: None
    engine = core._get_engine(user_id)
    books, gw, gcw, resid_sd = engine[0], engine[1], engine[2], engine[5]
    pool = core._correction_pool(user_id, books)
    pairs, corr_models = core._corr_statics(user_id, pool)
    web = None
    if core._hybrid is not None and core._hybrid.HYBRID_SOURCING_DEFAULT:
        try:
            web = core._hybrid._shared_web()
        except Exception:
            web = None
    shared = dict(books=pool, gw=gw, gcw=gcw, resid_sd=resid_sd, cache=core._rp.load_cache(),
                  web=web, corr_models=corr_models, pairs=pairs,
                  anchors=sa.load_anchors(user_id), rank_pool=books,
                  cold_term=core._user_cold_term(user_id, user_md),
                  allow_research=False, web_cache_only=True)

    def score(row):
        if not any((gw.get(row["genre"]) or {}).values()):
            return None
        blank = dict.fromkeys(db_write.FICTION_COMPONENTS)
        try:
            out = core._repred._predict_rec({**blank, **{
                k: row[k] for k in ("title", "author", "genre", "words", "series_number")}}, **shared)
        except Exception:
            core.log.exception("pair pick not scored")
            return None
        return None if "skipped" in out else round(float(out["new_wa"]), 4)
    return score


@router.get("/api/users/{handle}/together")
def get_read_together(handle: str, request: Request,
                      viewer_id: str = Depends(auth.get_current_user_id),
                      viewer_md: dict = Depends(auth.get_current_user_metadata)):
    """"What should we read?" for the viewer and one public reader (fiction). Books on
    either To-Read list that neither has read, ranked by the lower of the two predicted
    scores (read_together.py).

    The same gate as every cross-user route. It adds no kind of data a profile doesn't
    already show: the other reader's To-Read list and predictions are on their profile.
    Their did-not-finish books are left out and never named. Empty until both have rated
    a book: before that a prediction isn't about them."""
    tuid = _cross_user_target(handle, request, viewer_id)
    if tuid == viewer_id or not all(len(core._get_engine(u)[0]) for u in (viewer_id, tuid)):
        return {"picks": []}
    their_md = {"_public": True}    # as in get_user_read_queue
    pool = read_together.candidates(_pair_reader(viewer_id, viewer_md),
                                    _pair_reader(tuid, their_md))
    # The books that may need a second score, in the order they will be asked for.
    works = [((a or b)["title"], (a or b)["author"]) for _known, _key, a, b in pool
             if not (a and b)][:read_together.MAX_SCORED]
    if works and core._rp is not None:
        core._warm_research(works)      # one query; before the scorers, which key on the cache
    found = read_together.picks(pool, score_mine=_pair_scorer(viewer_id, viewer_md),
                                score_theirs=_pair_scorer(tuid, their_md))
    return {"picks": [{
        "title": p["row"]["title"], "author": p["row"]["author"],
        "series": p["row"]["series"], "series_number": p["row"]["series_number"],
        "words": p["row"]["words"],
        "yours": p["mine"], "theirs": p["theirs"],
        "on": {"both": "both", "mine": "yours", "theirs": "theirs"}[p["on"]],
    } for p in found]}


# ─────────────────────────────────────────────────────────────────────────────
# LIBRARY EXPORT  —  a Goodreads/StoryGraph-importable CSV of a reader's shelves
# ─────────────────────────────────────────────────────────────────────────────
# The mirror of the Goodreads IMPORT above, and the exit door beside it: a reader
# whose library lives here can move it (or a copy of it) to either site. The file
# shape, the star map and everything left deliberately blank are documented in
# `shelf_export.py`; this layer only gathers rows and never computes a rating.
#
# Two things this endpoint is NOT, both load-bearing:
#
#   * It is not a CSV response. It returns {filename, csv, summary} as JSON
#     because the SUMMARY has to reach the UI: how many read books arrived
#     unrated, how many rows were dropped as duplicates, how many in-progress
#     books were left out. `parse_goodreads_csv` returns exactly that shape on
#     the way in for exactly that reason — nothing is dropped silently, on
#     either side of the door. (A `text/csv` body would have had to smuggle the
#     counts through response headers, which CORS does not expose by default —
#     so they would have gone missing precisely on the hosted deploy.)
#   * It writes NOTHING and touches no scoring math. It reads the two ranked
#     library endpoints (already tenant-cached) for scores and ranks, and the
#     two recommendation tables directly for the to-read shelf.
#
# The to-read shelf is read with a plain SELECT rather than through
# get_read_queue on purpose: the queue endpoint fits the cold-start term and the
# conformal interval, and every one of those numbers is a PREDICTION that this
# file must not carry. Paying ~2s to compute figures we are contractually
# obliged to throw away would be the wrong kind of thorough.


def _status_month_map(table: str, user_id: str) -> dict:
    """{normalized-title: (status, read_month)} for one tenant + table.

    `get_books` exposes neither: status is a read-only passthrough the ranking
    doesn't show, and read_month only reaches the Timeline. The export needs
    both — status to keep an unfinished book off the `read` shelf, read_month to
    date the row. `table` is a trusted internal literal, never user input."""
    con = db_backend.connect(db_write.DB, readonly=True)
    rows = con.execute(
        f"SELECT title, status, read_month FROM {table} WHERE user_id=?",
        (user_id,)).fetchall()
    con.close()
    return {(t or "").strip().lower(): ((s or "finished").strip(), m)
            for (t, s, m) in rows}


def _tbr_export_rows(table: str, user_id: str) -> list:
    """The not-done recommendations for one tenant + table, as export dicts.

    No score and no rank: these go out on the `to-read` shelf with a blank
    rating (see shelf_export). Deliberately a bare SELECT — the read-queue
    endpoint's predicted WA, rank and interval are all things this file must
    not carry, so computing them would be pure cost."""
    con = db_backend.connect(db_write.DB, readonly=True)
    rows = con.execute(
        f"SELECT title, author, series, series_number FROM {table} "
        f"WHERE done=0 AND user_id=?", (user_id,)).fetchall()
    con.close()
    # A did-not-finish book is not on the to-read shelf.
    dnf = db_write.dnf_titles("fiction" if table == "recommendations" else "nonfiction",
                              user_id=user_id)
    rows = [r for r in rows if r[0] not in dnf]
    pages = db_write.pages_by_title("fiction" if table == "recommendations" else "nonfiction",
                                    user_id=user_id)
    return [{"title": (t or "").strip(),
             "author": (a or "").strip(),
             "series": (s or "").strip().strip("'\""),
             "series_number": core._norm_snum(n),
             "pages": pages.get(t)}
            for (t, a, s, n) in rows]


def _library_export(user_id: str, slug: str, include_notes: bool = False) -> dict:
    """Build one reader's full export: fiction + nonfiction, read + to-read.

    Fiction's star comes from WA (the genre-weighted ranking score); nonfiction's
    from Total Average, which is what the nonfiction track actually ranks by —
    its `wa` is the Quality-lean variant and is not the number its own tier list
    uses. `score_label` carries that distinction into the private note, so a
    reader reading the file a year later in another app can tell which scale a
    figure is on.

    Read rows are emitted BEFORE to-read ones so that if a title somehow sits in
    both, `dedupe` keeps the one carrying the real rating."""
    fiction = get_books(user_id=user_id)["books"]
    nonfiction = get_nf_books(user_id=user_id)["books"]

    rows, skipped = [], 0
    for books, table, score_key, label in (
            (fiction, "books", "wa", "WA"),
            (nonfiction, "nonfiction_books", "total_average", "Total Average")):
        meta = _status_month_map(table, user_id)
        # The reader's own notes ride in their OWN export only (include_notes is
        # never set on the cross-user /api/users/{handle}/export route).
        notes = (db_write.current_notes_by_title(db_write.reads_kind_for(table), user_id=user_id)
                 if include_notes else {})
        read = []
        for b in books:
            status, month = meta.get((b["title"] or "").strip().lower(),
                                     ("finished", None))
            # An unfinished book is not on the `read` shelf, and the reader chose
            # not to export a `currently-reading` one — so it is left out and
            # COUNTED, never quietly promoted to read (which would export a
            # finish date and a rating for a book still being read).
            if status != "finished":
                skipped += 1
                continue
            read.append({
                "title": b["title"], "author": b["author"],
                "series": b.get("series"), "series_number": b.get("series_number"),
                "score": b.get(score_key), "rank": b.get("rank"),
                "year_read": b.get("year_read"), "read_month": month,
                "note": notes.get(b["title"]), "pages": b.get("pages"),
            })
        tbr_table = ("recommendations" if table == "books"
                     else "nonfiction_recommendations")
        rows += shelf_export.build_rows(
            read=read, to_read=_tbr_export_rows(tbr_table, user_id),
            score_label=label)

    rows, dropped = shelf_export.dedupe(rows)
    stamp = datetime.date.today().isoformat()
    return {
        "filename": f"reading-ledger-{slug}-{stamp}.csv",
        "csv": shelf_export.to_csv(rows),
        "summary": shelf_export.summarise(
            rows, dropped_duplicate=dropped, skipped_in_progress=skipped),
    }


def _export_slug(text: str) -> str:
    """A filename-safe stem. The handle is already validated by db_write, but
    this string ends up in a Content-Disposition-shaped filename on the client,
    so it is narrowed here rather than trusted twice."""
    s = re.sub(r"[^a-z0-9]+", "-", (text or "").strip().lower()).strip("-")
    return s[:40] or "library"


@router.get("/api/export/library")
def export_my_library(request: Request,
                      user_id: str = Depends(auth.get_current_user_id)):
    """The CALLER's own library as a Goodreads/StoryGraph-importable CSV.

    Shares the `import` rate-limit bucket: the two are the same operation in
    opposite directions, and a reader moving a library does one or the other,
    not both at speed."""
    core._rate_limit(request, "import", **core._RL_IMPORT, user_id=user_id)
    prof = db_write.get_profile_by_user(user_id)
    return _library_export(user_id, _export_slug((prof or {}).get("handle") or "library"),
                           include_notes=True)


@router.get("/api/users/{handle}/export/library")
def export_user_library(handle: str, request: Request,
                        viewer_id: str = Depends(auth.get_current_user_id)):
    """A PUBLIC profile's library as an importable CSV.

    Same gate as every other cross-user read — `_cross_user_target` rate-limits
    the viewer and 404s a missing OR private handle, so a private library is not
    reachable here and its existence is never confirmed. It exposes nothing the
    profile page does not already render; this is that same data in a shape
    another site can read."""
    tuid = _cross_user_target(handle, request, viewer_id)
    return _library_export(tuid, _export_slug(handle))


# ─────────────────────────────────────────────────────────────────────────────
# SHARE LINKS (owner-authorized 2026-12-14) — the one SIGNED-OUT read.
# ─────────────────────────────────────────────────────────────────────────────
# Four slices of a PUBLIC profile, readable without signing in, so a shared link
# opens for anyone: one book, one year, the top 10, the tier list. Rules:
#   * public profiles only — _resolve_public_target 404s a missing OR private
#     handle, and the guest exception is NOT honoured here (no viewer at all);
#   * rate-limited per client IP on its own `share` bucket;
#   * the payload is a SLIM row (_share_row): titles, scores, tiers, years and
#     reading time — never components, notes, DNF reasons, the to-read list,
#     predictions or anything else the profile page does not already show;
#   * read-only delegations to the tenant-scoped handlers, like every
#     cross-user route above.
SHARE_TOP_N = 10


def _share_target(handle: str, request: Request) -> tuple:
    core._rate_limit(request, "share", **core._RL_PROFILE)
    tuid = _resolve_public_target(handle)          # no guest_of: signed-out
    prof = db_write.get_profile_by_handle(handle)
    return tuid, {"handle": prof["handle"], "display_name": prof["display_name"]}


def _share_row(kind: str, b: dict, tier: Optional[str]) -> dict:
    years = sorted({y for y in [b.get("year_read")] + [e.get("year_read") for e in (b.get("earlier_reads") or [])]
                    if y is not None})
    return {
        "kind": kind, "title": b["title"], "author": b.get("author") or "",
        "genre": b.get("genre") or "", "series": b.get("series") or "",
        "series_number": b.get("series_number"), "words": b.get("words"),
        "pages": b.get("pages"), "year_read": b.get("year_read"), "years": years,
        "score": b.get("wa"), "rank": b.get("rank"), "tier": tier,
        "reading_days": b.get("reading_days"),
    }


def _share_rows(kind: str, tuid: str) -> list:
    """The target's rated books of one kind as slim rows, best first."""
    if kind == "nonfiction":
        books, tiers = get_nf_books(user_id=tuid)["books"], get_nf_tiers(user_id=tuid)["books"]
    else:
        books, tiers = get_books(user_id=tuid)["books"], get_tiers(year=None, user_id=tuid)["books"]
    tier_of = {t["title"]: t.get("tier") for t in tiers}
    rows = [_share_row(kind, b, tier_of.get(b["title"])) for b in books]
    rows.sort(key=lambda r: (r["rank"] is None, r["rank"] or 0))
    return rows


def _share_kind(kind: str) -> str:
    if kind not in ("fiction", "nonfiction"):
        raise HTTPException(status_code=422, detail="Unknown kind.")
    return kind


@router.get("/api/share/{handle}/book")
def share_book(handle: str, title: str, request: Request, kind: str = "fiction"):
    tuid, header = _share_target(handle, request)
    rows = _share_rows(_share_kind(kind), tuid)
    row = next((r for r in rows if r["title"] == title), None)
    if row is None:
        raise HTTPException(status_code=404, detail="Book not found.")
    return {"profile": header, "book": row, "total": len(rows)}


@router.get("/api/share/{handle}/year/{year}")
def share_year(handle: str, year: int, request: Request):
    tuid, header = _share_target(handle, request)
    books = [r for k in ("fiction", "nonfiction") for r in _share_rows(k, tuid) if year in r["years"]]
    if not books:
        raise HTTPException(status_code=404, detail="No books read that year.")
    return {"profile": header, "year": year, "books": books}


@router.get("/api/share/{handle}/top")
def share_top(handle: str, request: Request, kind: str = "fiction"):
    tuid, header = _share_target(handle, request)
    rows = _share_rows(_share_kind(kind), tuid)
    return {"profile": header, "kind": kind, "books": rows[:SHARE_TOP_N], "total": len(rows)}


@router.get("/api/share/{handle}/tiers")
def share_tiers(handle: str, request: Request, kind: str = "fiction"):
    tuid, header = _share_target(handle, request)
    rows = _share_rows(_share_kind(kind), tuid)
    order = (get_nf_tiers(user_id=tuid) if kind == "nonfiction" else get_tiers(year=None, user_id=tuid))["tier_order"]
    return {"profile": header, "kind": kind, "tier_order": order, "books": rows}
