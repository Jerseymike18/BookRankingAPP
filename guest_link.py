"""
guest_link.py — the owner's private "come in as a guest" link (hosted app only).
===============================================================================
The deployment owner (SEED_USER_ID) can mint ONE secret link. Anyone who opens it
gets their own fresh account — no email, no password to type — and can use the
app like any reader, plus browse the owner's library read-only even when the
owner's profile is private.

Security shape:
  * The link carries a random 256-bit token. Only its SHA-256 is stored (app_state
    key GUEST_LINK_KEY), so a database read can't reconstruct the link; the owner
    sees it once, at creation. Replacing it invalidates the old one; turning it
    off deletes it.
  * Verification is constant-time.
  * The guest → owner grant lives in the account's `app_metadata`, which only the
    service role can write. `user_metadata` is editable by the user themself and
    must never carry it (anyone could name any owner).
  * The guest's password is random, generated here, handed to the browser once to
    sign in, and never stored or shown.

Pure helpers only; the routes live in backend/main.py.
"""

import hashlib
import hmac
import json
import secrets
import time
import uuid

GUEST_LINK_KEY = "guestlink:v1"
GUEST_EMAIL_DOMAIN = "guests.thereadingledger.com"


def new_token() -> str:
    """A fresh URL-safe link token (256 bits)."""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256((token or "").encode()).hexdigest()


def record_for(token: str, now: float = None) -> str:
    """The app_state value stored for a token: its hash and when it was made."""
    return json.dumps({"hash": hash_token(token), "created_at": now if now is not None else time.time()})


def parse_record(value):
    """The stored record as a dict, or None when absent / malformed."""
    if not value:
        return None
    try:
        rec = json.loads(value)
    except (TypeError, ValueError):
        return None
    if not isinstance(rec, dict) or not isinstance(rec.get("hash"), str) or len(rec["hash"]) != 64:
        return None
    return rec


def verify(token: str, stored_value) -> bool:
    """Does `token` match the stored link? False when there is no link."""
    rec = parse_record(stored_value)
    if rec is None or not token:
        return False
    return hmac.compare_digest(hash_token(token), rec["hash"])


def guest_credentials():
    """(email, password) for a new guest account. The email is never mailed (the
    account is created pre-confirmed) — it only has to be unique and valid."""
    email = f"guest-{uuid.uuid4().hex[:16]}@{GUEST_EMAIL_DOMAIN}"
    return email, secrets.token_urlsafe(32)


def guest_of(app_metadata) -> str:
    """The owner a viewer is a guest of, from their token's app_metadata, or ''."""
    if not isinstance(app_metadata, dict):
        return ""
    v = app_metadata.get("guest_of")
    return v if isinstance(v, str) else ""
