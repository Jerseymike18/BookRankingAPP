"""
backend/routers/account.py — Sign-up, the owner's guest link and the reader's own profile.

Split out of backend/main.py. Shared state and helpers are read as
`core.<name>` so a rebinding in backend.core is seen here.
"""

from backend import core  # first: runs the shared setup (sys.path, os.chdir)
import logging
import os
from fastapi import APIRouter, HTTPException, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from typing import Optional
import account_deletion
import db_write
import auth
import signup as signup_mod
import guest_link

router = APIRouter()


class SignupRequest(BaseModel):
    email: str
    password: str
    invite_code: str


@router.post("/api/signup")
def signup(req: SignupRequest, request: Request):
    """Invite-code-gated account creation (hosted multi-user). PUBLIC/global —
    the caller isn't authenticated yet, so no Depends(get_current_user_id); the
    invite code is the gate and it (plus the service-role key) lives only on the
    server (see signup.py). 404 when sign-up isn't configured (local/static)."""
    if not signup_mod.SIGNUP_ENABLED:
        raise HTTPException(status_code=404, detail="Sign-up is not enabled here.")
    # Rate-limit before the invite-code check so the code can't be brute-forced.
    core._rate_limit(request, "signup", **core._RL_SIGNUP)
    if not signup_mod.check_invite_code(req.invite_code):
        raise HTTPException(status_code=403, detail="Invalid invite code.")
    email = (req.email or "").strip().lower()
    if not email or not req.password:
        raise HTTPException(status_code=400, detail="Email and password are required.")
    try:
        signup_mod.create_user(email, req.password)
    except signup_mod.SignupError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {"ok": True}


# ── The owner's guest link (see guest_link.py) ──
# Guest accounts per day, across the whole deployment — each one can spend on
# predictions under its own `llm` budget, so the link's reach is capped too.
_GUEST_DAILY_CAP = int(os.environ.get("GUEST_DAILY_CAP", "20"))


def _guest_links_available() -> bool:
    """Hosted app only: needs auth, the Admin API, and shared state to keep the link."""
    return auth.AUTH_ENABLED and signup_mod.ADMIN_ENABLED and core._shared_state()


def _require_owner(user_id: str):
    """The guest link belongs to the deployment owner alone; everyone else (and
    every deployment without the hosted-app setup) gets a 404."""
    if not _guest_links_available() or user_id != core.SEED_USER_ID:
        raise HTTPException(status_code=404, detail="Not found.")


def _owner_handle():
    prof = db_write.get_profile_by_user(core.SEED_USER_ID)
    return prof["handle"] if prof else None


@router.get("/api/guest-link")
def get_guest_link(user_id: str = Depends(auth.get_current_user_id)):
    """Owner only: whether a guest link is live (never the link itself — only its
    hash is kept) and the handle guests land on."""
    _require_owner(user_id)
    rec = guest_link.parse_record(db_write.app_state_get(guest_link.GUEST_LINK_KEY))
    return {"enabled": rec is not None,
            "created_at": rec.get("created_at") if rec else None,
            "owner_handle": _owner_handle()}


@router.post("/api/guest-link")
def create_guest_link(user_id: str = Depends(auth.get_current_user_id)):
    """Owner only: make a new guest link, replacing (and so disabling) any old
    one. The token is returned ONCE; only its hash is stored."""
    _require_owner(user_id)
    token = guest_link.new_token()
    db_write.app_state_put(guest_link.GUEST_LINK_KEY, guest_link.record_for(token))
    return {"token": token, "owner_handle": _owner_handle()}


@router.delete("/api/guest-link")
def delete_guest_link(user_id: str = Depends(auth.get_current_user_id)):
    """Owner only: turn the guest link off. Existing guest accounts keep working."""
    _require_owner(user_id)
    db_write.app_state_delete(guest_link.GUEST_LINK_KEY)
    return {"enabled": False}


class GuestClaimRequest(BaseModel):
    token: str


@router.post("/api/guest/claim")
def claim_guest(req: GuestClaimRequest, request: Request):
    """PUBLIC: trade a valid guest-link token for a brand-new guest account. Returns
    that account's generated email + password once, for the browser to sign in
    with; the visitor never sees or types them. The account is pre-confirmed,
    marked onboarded, and carries `app_metadata.guest_of` = the owner, which lets
    it read the owner's library even while the owner's profile is private."""
    if not _guest_links_available():
        raise HTTPException(status_code=404, detail="Not found.")
    # Per-IP first (shared with sign-up), so the token can't be brute-forced.
    core._rate_limit(request, "signup", **core._RL_SIGNUP)
    if not guest_link.verify(req.token, db_write.app_state_get(guest_link.GUEST_LINK_KEY)):
        raise HTTPException(status_code=404, detail="This guest link isn't valid any more.")
    # Then the deployment-wide daily cap on new guest accounts.
    if not core._rate_limit(None, "guest_global", max_calls=_GUEST_DAILY_CAP, window_s=86400.0,
                       user_id="guest:global", raise_on_limit=False):
        raise HTTPException(status_code=429,
                            detail="Too many guests today — please try again tomorrow.")
    email, password = guest_link.guest_credentials()
    try:
        signup_mod.create_user(email, password,
                               app_metadata={"guest_of": core.SEED_USER_ID},
                               user_metadata={"onboarded": True, "guest": True})
    except signup_mod.SignupError as exc:
        raise HTTPException(status_code=502, detail=str(exc))
    return JSONResponse(
        {"email": email, "password": password, "owner_handle": _owner_handle()},
        headers={"Cache-Control": "no-store"})


# ── Delete my account (hosted app only; see account_deletion.py) ──
class DeleteAccountRequest(BaseModel):
    password: str = ""
    confirm: str = ""


def _delete_confirmation(user_id: str, request: Request):
    """What this reader must give to delete their account: "password", or "word" for a
    guest-link visitor, who has never seen theirs. 404 where there is nothing to delete:
    off the hosted app, and for the owner, whose library every new reader starts from."""
    if (not (auth.AUTH_ENABLED and signup_mod.ADMIN_ENABLED and core._shared_state())
            or user_id == core.SEED_USER_ID):
        raise HTTPException(status_code=404, detail="Not found.")
    app_md = auth.app_metadata_from_header(request.headers.get("authorization"))
    return "word" if guest_link.guest_of(app_md) else "password"


@router.get("/api/account")
def get_account(request: Request, user_id: str = Depends(auth.get_current_user_id)):
    """How this account is deleted. 404 = it can't be, so the page shows nothing."""
    return {"confirm": _delete_confirmation(user_id, request)}


@router.post("/api/account/delete")
def delete_account(req: DeleteAccountRequest, request: Request,
                   user_id: str = Depends(auth.get_current_user_id)):
    """Erase the caller's account and everything stored about them. Immediate, and it
    can't be undone.

    The order is the point. Block first, so nothing can write behind the erase. Data
    before sign-in, so a failure in between leaves a reader who can sign in and try
    again, never an orphaned library. Then erase once more for whatever was in flight."""
    kind = _delete_confirmation(user_id, request)
    core._rate_limit(request, "account_delete", user_id=user_id, **core._RL_ACCOUNT_DELETE)
    if kind == "word":
        if req.confirm.strip().upper() != "DELETE":
            raise HTTPException(status_code=400, detail="Type DELETE to confirm.")
    else:
        email = auth.claims_from_header(request.headers.get("authorization")).get("email")
        try:
            right = signup_mod.check_password(user_id, email, req.password)
        except signup_mod.SignupError as exc:
            raise HTTPException(status_code=502, detail=str(exc))
        if not right:
            raise HTTPException(status_code=400, detail="That password isn't right.")

    log = logging.getLogger("uvicorn.error")
    account_deletion.block(user_id)
    try:
        db_write.delete_reader(user_id)
    except Exception:
        log.exception("delete_account: erase failed, nothing removed")
        account_deletion.unblock(user_id)
        raise HTTPException(status_code=500, detail="Nothing was deleted. Try again in a minute.")
    core._invalidate_engine(user_id)
    core._invalidate_nf_engine(user_id)
    try:
        signup_mod.delete_user(user_id)
    except signup_mod.SignupError as exc:
        log.warning("delete_account: sign-in not removed: %s", exc)
        account_deletion.unblock(user_id)
        raise HTTPException(
            status_code=502,
            detail="Your books are erased, but your sign-in isn't yet. Try again in a minute.")
    try:
        db_write.delete_reader(user_id)
    except Exception:                        # cache_sync's sweep erases again anyway
        log.warning("delete_account: second erase failed", exc_info=True)
    return {"ok": True}


# ─────────────────────────────────────────────────────────────────────────────
# PUBLIC PROFILES — opt-in cross-user browse (rankings / queue / tiers / stats)
# ─────────────────────────────────────────────────────────────────────────────
# A deliberate, gated cross-tenant read path that coexists with the tenant
# isolation enforced everywhere else. Every route here is AUTH-gated (the VIEWER
# must be signed in — cross-user browse is a hosted-app feature, off the static
# showcase). Identity has TWO parts on these routes: `viewer_id` from the verified
# token (rate-limit principal + must-be-signed-in) and `target_uid` resolved from
# the {handle}, gated by is_public. The intentional cross-tenant hole is EXACTLY
# `_resolve_public_target` → target_uid: everything downstream reuses the existing
# tenant-scoped handlers UNCHANGED, so a viewer sees the owner's own rankings
# computed on the owner's OWN weights (never re-scored on the viewer's). No
# prediction math is reimplemented; these are thin delegations.

class ProfilePayload(BaseModel):
    handle: str
    display_name: Optional[str] = None
    is_public: bool = False


# ── The viewer's OWN profile (settings: claim a handle, toggle public) ──
@router.get("/api/profile/me")
def get_my_profile(user_id: str = Depends(auth.get_current_user_id)):
    """The caller's own profile ({handle, display_name, is_public, …}) or null if
    they haven't claimed one yet."""
    return db_write.get_profile_by_user(user_id)


@router.put("/api/profile/me")
def set_my_profile(payload: ProfilePayload,
                   user_id: str = Depends(auth.get_current_user_id)):
    """Claim/update the caller's public profile. Validates the handle + enforces
    global uniqueness in db_write; a bad/taken handle → 400."""
    try:
        return db_write.set_profile(
            user_id, payload.handle,
            display_name=payload.display_name, is_public=payload.is_public)
    except db_write.ValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
