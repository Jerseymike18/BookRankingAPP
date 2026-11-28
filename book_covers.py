"""
book_covers.py — resolve a (title, author) to a cover-image URL
==============================================================
Presentation only. Nothing here touches reader data, the scoring model or the DB
schema: a cover is looked up from Open Library's free, keyless search API and the
answer is cached.

Caching (three layers, cheapest first):
  1. an in-process dict — every worker, every backend;
  2. `app_state` under the `cover:` prefix — ONLY when the deployment has shared
     storage (`shared=True`, i.e. hosted Postgres). Local dev never writes it, so
     the tracked `books.db` doesn't churn (same rule as the other app_state users);
  3. Open Library itself.

WHO LOOKS UP: the reader's BROWSER, not this server. Open Library tarpits
requests from Railway's datacenter egress (every lookup hung to the timeout —
measured 2026-11-27: 36s per batch, ~0 resolved), while it answers residential
clients in ~0.5s and sends `Access-Control-Allow-Origin: *`. So the hosted
endpoint serves cache only (`max_fetch=0`); unknown books come back `pending`,
the browser searches Open Library itself (frontend/lib/covers.ts), and reports
what it found through `record_reported`, which fills the shared cache for
everyone. `fetch_cover` stays for local/offline use (seeding, scripts).

A hit is kept permanently. A miss ("Open Library has no cover for this book") is
kept for NEG_TTL_S so a book with no cover isn't re-searched on every page view,
but a cover added upstream is eventually picked up. A NETWORK failure is not
cached at all: the next request simply tries again.
"""
from __future__ import annotations

import json
import logging
import re
import threading
import unicodedata
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from typing import Callable, Iterable, Optional

SEARCH_URL = "https://openlibrary.org/search.json"
COVER_URL = "https://covers.openlibrary.org/b/id/{id}-M.jpg"
# Generic client name on purpose — no owner details in outbound requests.
USER_AGENT = "TheReadingLedger/1.0 (book cover lookup)"
TIMEOUT_S = 6.0
NEG_TTL_S = 7 * 24 * 3600
MAX_LOCAL = 5000
FETCH_CONCURRENCY = 8
KEY_PREFIX = "cover:"
# Bump when the search gets better (more fallbacks): every stored "no cover"
# answer from an older search is then treated as unknown and retried, while
# found covers are kept. Must match SEARCH_VERSION in frontend/lib/covers.ts.
#   1 — title+author, +surname, pre-colon title (stored as "")
#   2 — + free-text `q` fallback with a surname check ("Station 11" → Station
#       Eleven, "The Stone of Farewell" → Stone of Farewell)
#   3 — + Apple Books then Apple audiobooks when Open Library has nothing
#       (indie / newer titles, or works with no image); title AND surname
#       must match. 19 of 555 to-read books missed on v2; Apple found 12.
SEARCH_VERSION = 3
_MISS = f"none:v{SEARCH_VERSION}"   # stored value meaning "looked, no cover"


def _is_hit(v: Optional[str]) -> bool:
    return bool(v) and v.startswith("https://")


def _is_current(v: Optional[str]) -> bool:
    """A stored value we can serve: a cover, or a miss from the CURRENT search."""
    return _is_hit(v) or v == _MISS

_log = logging.getLogger(__name__)
_lock = threading.Lock()
_local: dict[str, str] = {}


def cover_key(title: str, author: str) -> str:
    """Normalized cache key: case-, accent-, punctuation- and spacing-insensitive."""
    def norm(s: str) -> str:
        s = unicodedata.normalize("NFKD", s or "")
        s = "".join(c for c in s if not unicodedata.combining(c)).lower()
        return " ".join(re.sub(r"[^a-z0-9]+", " ", s).split())
    return f"{norm(title)}|{norm(author)}"


def _search(params: dict) -> Optional[list]:
    """One Open Library search. Returns its docs, or None on a network/parse error."""
    q = urllib.parse.urlencode({**params, "fields": "cover_i,title,author_name", "limit": 5})
    req = urllib.request.Request(f"{SEARCH_URL}?{q}", headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
            return json.loads(r.read().decode("utf-8")).get("docs") or []
    except Exception:
        _log.info("open library search failed for %r", params.get("title"), exc_info=True)
        return None


def fetch_cover(title: str, author: str) -> Optional[str]:
    """Look one book up upstream. Returns a URL, `_MISS` (no cover exists), or None
    (couldn't reach Open Library — don't cache)."""
    # Drop a trailing "(Series #1)" or ": subtitle" — Open Library indexes the bare title.
    bare = re.sub(r"\s*\(.*?\)\s*$", "", title or "").strip()
    attempts = [{"title": bare, "author": author}] if author else []
    last = (author or "").split()[-1:] or []
    if last and last[0] != author:
        attempts.append({"title": bare, "author": last[0]})
    if ":" in bare:
        attempts.append({"title": bare.split(":", 1)[0].strip(), "author": author})
    if not attempts:
        attempts = [{"title": bare}]
    # Last resort: free text, which forgives "11" vs "Eleven" and a leading "The".
    # Looser, so a result only counts when the author's surname matches.
    surname = last[0].lower() if last else ""
    if surname:
        attempts.append({"q": f"{bare} {author}", "_surname": surname})
    reached = False
    for p in attempts:
        need = p.pop("_surname", None)
        docs = _search(p)
        if docs is None:
            continue
        reached = True
        for d in docs:
            if need and not any(need in (n or "").lower() for n in d.get("author_name") or []):
                continue
            if d.get("cover_i"):
                return COVER_URL.format(id=int(d["cover_i"]))
    # Open Library had nothing: Apple Books, then Apple audiobooks (search v3).
    final = reached
    for media in ("ebook", "audiobook"):
        a = _apple_cover(title, author, media)
        if a and a != _MISS:
            return a
        if a is None:
            final = False
    return _MISS if final else None


def _remember(key: str, value: str) -> None:
    with _lock:
        if len(_local) >= MAX_LOCAL:
            _local.pop(next(iter(_local)))
        _local[key] = value


_warmed = False


def _warm_once(store_load: Callable[[str], dict]) -> None:
    """Load every shared `cover:` row into this worker once — one round trip
    instead of one per book. A cover another worker resolves afterwards is just
    re-fetched here on demand; that costs a free upstream call, never a wrong one."""
    global _warmed
    if _warmed:
        return
    try:
        rows = store_load(KEY_PREFIX)
    except Exception:
        _log.warning("cover cache warm failed", exc_info=True)
        return                                  # try again next call
    for k, v in rows.items():
        if k.startswith(KEY_PREFIX) and _is_current(v):
            _remember(k[len(KEY_PREFIX):], v)
    _warmed = True


def resolve_many(
    books: Iterable[tuple[str, str]],
    *,
    shared: bool = False,
    max_fetch: int = 24,
    store_load: Optional[Callable[[str], dict]] = None,
    store_put: Optional[Callable[..., None]] = None,
    fetch: Callable[[str, str], Optional[str]] = fetch_cover,
) -> dict:
    """Map each book's `cover_key` → URL (or None when there is no cover, or it
    wasn't resolved this call). At most `max_fetch` books go upstream per call; the
    rest come back as `pending` so the client can ask again.

    Returns {"covers": {key: url|None}, "pending": [keys]}."""
    want: dict[str, tuple[str, str]] = {}
    for t, a in books:
        want.setdefault(cover_key(t, a), (t, a))

    if shared and store_load:
        _warm_once(store_load)

    out: dict[str, Optional[str]] = {}
    misses: list[str] = []
    for k in want:
        with _lock:
            v = _local.get(k)
        if not _is_current(v):          # unknown, or a miss from an older search
            misses.append(k)
        else:
            out[k] = v if _is_hit(v) else None

    todo, pending = misses[:max_fetch], misses[max_fetch:]
    if todo:
        with ThreadPoolExecutor(max_workers=min(FETCH_CONCURRENCY, len(todo))) as ex:
            results = list(ex.map(lambda k: fetch(*want[k]), todo))
        for k, v in zip(todo, results):
            if v is None:                       # unreachable: not cached, retry later
                out[k] = None
                continue
            _remember(k, v)
            if shared and store_put:
                try:
                    store_put(KEY_PREFIX + k, v, ttl_s=None if _is_hit(v) else NEG_TTL_S)
                except Exception:
                    _log.warning("cover cache write failed", exc_info=True)
            out[k] = v if _is_hit(v) else None
    return {"covers": out, "pending": pending}


# The only URL shapes a report may store: an Open Library cover by numeric id,
# or Apple's artwork CDN at the 400x600 size lib/covers.ts asks for.
_REPORTED_URL = re.compile(
    r"^(?:https://covers\.openlibrary\.org/b/id/\d{1,12}-M\.jpg"
    r"|https://is\d-ssl\.mzstatic\.com/image/thumb/[A-Za-z0-9._/-]{1,300}/400x600bb\.jpg)$"
)

APPLE_SEARCH_URL = "https://itunes.apple.com/search"
_APPLE_ART = re.compile(r"^(https://is\d-ssl\.mzstatic\.com/image/thumb/[A-Za-z0-9._/-]+)/\d+x\d+bb\.(?:jpg|png)$")


def _norm_title(t: str) -> str:
    t = unicodedata.normalize("NFKD", t or "")
    t = "".join(c for c in t if not unicodedata.combining(c)).lower()
    return " ".join(re.sub(r"[^a-z0-9]+", " ", t).split())


def same_title(listing: str, title: str) -> bool:
    """Mirrors lib/covers.ts sameTitle: the part before any colon / bracket must
    match exactly on both sides — a shared surname alone isn't enough."""
    head = lambda t: _norm_title(re.sub(r"\s*\(.*?\)\s*", " ", t or "").split(":")[0])
    a, b = head(listing), head(title)
    return bool(a) and a == b


def apple_artwork(url100: str) -> Optional[str]:
    m = _APPLE_ART.match(url100 or "")
    return f"{m.group(1)}/400x600bb.jpg" if m else None


def _apple_cover(title: str, author: str, media: str) -> Optional[str]:
    """One Apple Books / audiobook search: URL, _MISS (answered, no match), None (unreachable)."""
    surname = ((author or "").split() or [""])[-1].lower()
    if not surname:
        return _MISS
    q = urllib.parse.urlencode({"term": f"{title} {author}", "media": media, "limit": 8})
    req = urllib.request.Request(f"{APPLE_SEARCH_URL}?{q}", headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
            results = json.loads(r.read().decode("utf-8")).get("results") or []
    except Exception:
        return None
    for res in results:
        name = res.get("trackName") or res.get("collectionName") or ""
        if surname in (res.get("artistName") or "").lower() and same_title(name, title):
            art = apple_artwork(res.get("artworkUrl100") or "")
            if art:
                return art
    return _MISS


def record_reported(
    items: Iterable[tuple[str, str, str, int]],
    *,
    shared: bool = False,
    store_load: Optional[Callable[[str], dict]] = None,
    store_put: Optional[Callable[..., None]] = None,
) -> int:
    """Store browser-reported lookups: (title, author, url, search_version) with
    url either an Open Library cover URL or "" (searched, no cover). Anything else
    is dropped, and so is a "no cover" from a browser running an older search (a
    stale bundle mid-deploy) — its miss may be one the current search would find.

    First writer wins for a hit — a report never overwrites a cover already known,
    so a bad client can't swap an existing cover. A miss never overwrites anything
    (it only fills an unknown key). Returns how many were stored."""
    if shared and store_load:
        _warm_once(store_load)
    stored = 0
    for title, author, url, version in items:
        url = url or ""
        if url and not _REPORTED_URL.match(url):
            continue
        if not url and version != SEARCH_VERSION:
            continue
        k = cover_key(title, author)
        if not k.strip("|"):
            continue
        with _lock:
            cur = _local.get(k)
        if _is_hit(cur):                # a known cover is never replaced
            continue
        if cur == _MISS and not url:    # nothing new
            continue
        value = url or _MISS
        _remember(k, value)
        stored += 1
        if shared and store_put:
            try:
                store_put(KEY_PREFIX + k, value, ttl_s=None if url else NEG_TTL_S)
            except Exception:
                _log.warning("cover cache write failed", exc_info=True)
    return stored


def _reset_for_tests() -> None:
    global _warmed
    _warmed = False
    with _lock:
        _local.clear()
