"""Opt-in prediction diagnostics. Never log payloads or exception messages."""
from contextvars import ContextVar, copy_context
from functools import wraps
import json
import logging
import re
from time import perf_counter
from uuid import uuid4

_current = ContextVar("ledger_prediction", default=None)
_log = logging.getLogger("uvicorn.error")
_first = True


def emit(stage, started=None, **fields):
    trace = _current.get()
    if trace is None:
        return
    trace, origin = trace
    fields["offset_ms"] = round((perf_counter() - origin) * 1000, 2)
    if started is not None:
        fields["ms"] = round((perf_counter() - started) * 1000, 2)
    _log.info("ledger %s", json.dumps({**trace, "stage": stage, **fields}))


class TraceRequests:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        global _first
        if scope["type"] != "http" or scope["method"] != "POST":
            return await self.app(scope, receive, send)
        header = dict(scope["headers"]).get(b"x-ledger-trace", b"")
        if not re.fullmatch(rb"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/[0-9]{1,6}", header):
            return await self.app(scope, receive, send)
        run, candidate = header.decode().split("/")
        start = perf_counter()
        token = _current.set((dict(run=run, candidate=int(candidate), request=uuid4().hex), start))
        emit("start", first_traced_request=_first)
        _first = False
        status = 500

        async def relay(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)

        try:
            return await self.app(scope, receive, relay)
        finally:
            emit("response", start, status=status, endpoint=getattr(scope.get("endpoint"), "__name__", "unknown"))
            _current.reset(token)


def timed(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if _current.get() is None:
            return fn(*args, **kwargs)
        start = perf_counter()
        try:
            result = fn(*args, **kwargs)
        except Exception as exc:
            emit(fn.__name__, start, error=type(exc).__name__)
            raise
        emit(fn.__name__, start)
        return result
    return wrapper


def submit(executor, fn, *args):
    if _current.get() is None:
        return executor.submit(fn, *args)
    start = perf_counter()

    def run():
        emit("review_wait", start)
        return fn(*args)

    future = executor.submit(copy_context().run, run)
    emit("review_accepted")
    return future


def client_options():
    if _current.get() is None:
        return {}
    from anthropic import DefaultHttpxClient

    def attempt(request):
        request.extensions["ledger_start"] = perf_counter()
        retries = request.headers.get("x-stainless-retry-count", "")
        emit("provider_attempt", retry=int(retries) if re.fullmatch(r"[0-9]{1,5}", retries) else None)

    def response(res):
        emit("provider_headers", res.request.extensions.get("ledger_start"), status=res.status_code)

    return {"http_client": DefaultHttpxClient(event_hooks={"request": [attempt], "response": [response]})}
