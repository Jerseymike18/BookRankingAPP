"""spend_cap.py — a daily and monthly ceiling on what each reader's AI calls cost.

The rule is the CALL, not the endpoint: install() wraps the Anthropic SDK's one
method this app uses (Messages.create), so every paid call in the backend is priced
from the token counts the API returned and charged to a reader, including calls made
from background jobs and from routes with no rate limit of their own. A cached book
makes no call, so it costs nothing and still works once the allowance is spent.

WHO PAYS. A request carries a small mutable "bill" (BillRequests creates it and
auth.get_current_user_id writes the verified reader onto it; mutable because sync
dependencies run in a copied context). Background jobs outlive that context, so they
say it outright with paid_by(user_id). A call nobody claimed is charged to one shared
UNCLAIMED account with an ordinary reader's allowance, so a forgotten path is capped
rather than free, and logged.

WHERE IT IS KEPT. app_state, one row per reader, day and worker process:
'spend:<user>:<YYYYMMDD>:<worker>' = dollars. Each process only ever writes its own
row, so concurrent workers can't lose each other's spending. Hosted app only: on local
SQLite nothing is metered or stored (the database there is the tracked books.db).

HOW EXACT. A call's price is known only after it returns, so calls in flight are held
at an estimate. Another worker's spending is re-read every OTHERS_TTL_S. The ceiling
can therefore be passed by a call or two per worker, never by a multiple.
"""
import contextlib
import datetime as dt
import logging
import os
import threading
import time
from contextvars import ContextVar

log = logging.getLogger("uvicorn.error")

# Dollars per million tokens (input, output). test_spend_cap.py fails if a model the
# app uses is missing here; at runtime an unknown model is priced high, never free.
RATES = {
    "claude-opus-4-8": (5.0, 25.0),
    "claude-sonnet-4-6": (3.0, 15.0),
    "claude-haiku-4-5": (1.0, 5.0),
}
UNKNOWN_RATE = (15.0, 75.0)
WEB_SEARCH_USD = 0.01

# Held against the allowance while a call is in flight, and charged if it times out
# (the API may still bill it, but never says how much).
HOLD_SEARCH_USD = 0.15
HOLD_USD = 0.03

OTHERS_TTL_S = 15.0
KEEP_S = 40 * 86400.0      # a row outlives the month it counts towards

UNCLAIMED = "unclaimed"
DEMO = "demo"              # /try has its own daily call cap; recorded here, not capped


def _limits(env, default):
    """'<per day>/<per month>' in dollars from the environment, else the default."""
    raw = os.environ.get(env, "").strip()
    if not raw:
        return default
    try:
        day, month = (float(x) for x in raw.split("/"))
        if day >= 0 and month >= 0:
            return day, month
    except ValueError:
        pass
    log.warning("spend_cap: %s is not '<day>/<month>' dollars; using %s/%s", env, *default)
    return default


READER_USD = _limits("AI_CAP_READER", (3.0, 15.0))
GUEST_USD = _limits("AI_CAP_GUEST", (0.5, 2.0))
OWNER_USD = _limits("AI_CAP_OWNER", (10.0, 50.0))
OWNER_ID = None            # set by backend.core


class SpendCapReached(Exception):
    """The reader's allowance is spent. str() is safe to show them."""

    def __init__(self, message, retry_after):
        super().__init__(message)
        self.retry_after = retry_after


# ── Who pays ─────────────────────────────────────────────────────────────────
_bill = ContextVar("ledger_bill", default=None)
_guests = set()


class BillRequests:
    """ASGI middleware: give each request an empty bill for auth to put a name on."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        token = _bill.set({"user": None})
        try:
            await self.app(scope, receive, send)
        finally:
            _bill.reset(token)


def bill_to(user_id, guest=False):
    """Name the reader on the current request's bill (called by auth)."""
    if guest:
        _guests.add(user_id)
    bill = _bill.get()
    if bill is not None:
        bill["user"] = user_id


@contextlib.contextmanager
def paid_by(user_id):
    """Charge calls made in this block to `user_id`. For work off the request."""
    token = _bill.set({"user": user_id})
    try:
        yield
    finally:
        _bill.reset(token)


def _payer():
    bill = _bill.get()
    return (bill or {}).get("user") or UNCLAIMED


def limits_for(user_id):
    if user_id == DEMO:
        return None
    if OWNER_ID and user_id == OWNER_ID:
        return OWNER_USD
    return GUEST_USD if user_id in _guests else READER_USD


# ── The tally ────────────────────────────────────────────────────────────────
_lock = threading.Lock()
_mine = {}                 # {user: {YYYYMMDD: usd}} — this process's own spending
_held = {}                 # {user: usd} — calls in flight
_others = {}               # {user: (month, day, month_usd, day_usd, read_at)}


def _now():
    return time.time()


def _today():
    return dt.datetime.fromtimestamp(_now(), dt.timezone.utc).strftime("%Y%m%d")


def enabled():
    import cache_sync
    return cache_sync.enabled() and os.environ.get("RATE_LIMIT_ENABLED", "1").strip() != "0"


def _worker():
    import cache_sync
    return cache_sync.WORKER_ID


def _others_spent(user, day):
    """(this month, today) spent by every OTHER process, re-read every few seconds."""
    import db_write
    month = day[:6]
    hit = _others.get(user)
    if hit and hit[0] == month and hit[1] == day and _now() - hit[4] < OTHERS_TTL_S:
        return hit[2], hit[3]
    m = d = 0.0
    try:
        for key, value in db_write.app_state_prefix(f"spend:{user}:{month}").items():
            _, _, when, worker = key.rsplit(":", 3)
            if worker == _worker():
                continue
            m += float(value)
            d += float(value) if when == day else 0.0
    except Exception:
        # A tally that can't be read must not take predictions down with it. This
        # process's own spending still counts, plus the last figures we did read.
        log.warning("spend_cap: couldn't read the shared tally", exc_info=True)
        if hit and hit[0] == month:
            m, d = hit[2], hit[3] if hit[1] == day else 0.0
    _others[user] = (month, day, m, d, _now())
    return m, d


def spent(user):
    """(this month, today) in dollars across every process, calls in flight included."""
    day = _today()
    m, d = _others_spent(user, day)
    with _lock:
        mine = _mine.get(user, {})
        held = _held.get(user, 0.0)
        return (m + held + sum(v for k, v in mine.items() if k[:6] == day[:6]),
                d + held + mine.get(day, 0.0))


def _refusal(user):
    """The SpendCapReached this reader has earned, or None while they have allowance."""
    limits = limits_for(user)
    if limits is None:
        return None
    month_usd, day_usd = spent(user)
    now = dt.datetime.fromtimestamp(_now(), dt.timezone.utc)
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    if month_usd >= limits[1]:
        until = (midnight.replace(day=1) + dt.timedelta(days=32)).replace(day=1)
        text = f"You’ve used this month’s AI allowance. It refills on {until.day} {until:%B}."
    elif day_usd >= limits[0]:
        until = midnight + dt.timedelta(days=1)
        text = "You’ve used today’s AI allowance. It refills at midnight UTC."
    else:
        return None
    return SpendCapReached(text + " Books that have already been looked up still work.",
                           int((until - now).total_seconds()) + 1)


def allowed(user):
    return not enabled() or _refusal(user) is None


def require(user):
    """Raise SpendCapReached if this reader has nothing left. For routes that always
    make a paid call, so they stop before doing any work."""
    refusal = _refusal(user) if enabled() else None
    if refusal:
        raise refusal


def _charge(user, usd):
    import db_write
    day = _today()
    with _lock:
        mine = _mine.setdefault(user, {})
        mine[day] = mine.get(day, 0.0) + usd
        for old in [k for k in mine if k[:6] != day[:6]]:
            del mine[old]
        # Written under the lock so a slower, older total can't land last.
        try:
            db_write.app_state_put(f"spend:{user}:{day}:{_worker()}", f"{mine[day]:.6f}",
                                   ttl_s=KEEP_S)
        except Exception:
            # The running total stays in memory; the next charge writes all of it.
            log.warning("spend_cap: couldn't save the tally", exc_info=True)


# ── Pricing and the wrapped call ─────────────────────────────────────────────
def rate_for(model):
    name = str(model or "")
    return next((r for known, r in RATES.items() if name.startswith(known)), UNKNOWN_RATE)


def price(model, usage):
    """Dollars for one response, from the usage the API reported."""
    rate_in, rate_out = rate_for(model)

    def n(obj, field):
        v = getattr(obj, field, None)
        return v if isinstance(v, (int, float)) else 0

    tokens = (n(usage, "input_tokens") * rate_in
              + n(usage, "cache_creation_input_tokens") * rate_in * 1.25
              + n(usage, "cache_read_input_tokens") * rate_in * 0.1
              + n(usage, "output_tokens") * rate_out)
    searches = n(getattr(usage, "server_tool_use", None), "web_search_requests")
    return tokens / 1e6 + searches * WEB_SEARCH_USD


def metered(create):
    """Wrap Messages.create: refuse when the payer is over, else charge what it cost."""
    def call(self, *args, **kwargs):
        if not enabled():
            return create(self, *args, **kwargs)
        import anthropic
        user = _payer()
        if user == UNCLAIMED:
            log.warning("spend_cap: a paid call has no reader on its bill")
        refusal = _refusal(user)
        if refusal:
            raise refusal
        hold = HOLD_SEARCH_USD if kwargs.get("tools") else HOLD_USD
        with _lock:
            _held[user] = _held.get(user, 0.0) + hold
        cost = 0.0
        try:
            msg = create(self, *args, **kwargs)
            usage = getattr(msg, "usage", None)
            cost = price(kwargs.get("model"), usage) if usage is not None else hold
            return msg
        except anthropic.APITimeoutError:
            cost = hold
            raise
        finally:
            if cost:
                _charge(user, cost)
            with _lock:
                left = _held.get(user, 0.0) - hold
                if left > 1e-9:
                    _held[user] = left
                else:
                    _held.pop(user, None)

    call.metered = True
    return call


def install():
    """Meter every Anthropic call this process makes. Safe to call twice."""
    from anthropic.resources.messages import Messages
    if not getattr(Messages.create, "metered", False):
        Messages.create = metered(Messages.create)
