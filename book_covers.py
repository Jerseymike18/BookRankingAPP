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

A hit is kept permanently — for the search version that found it (see
SEARCH_VERSION). A miss ("Open Library has no cover for this book") is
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
#   4 — EVERY result's title must match the book (`same_title`). Up to v3 an
#       Open Library result counted on author alone, so the free-text fallback
#       gave Deadhouse Gates the cover of Memories of Ice (same author, first
#       result with an image). Covers found by v1–v3 are therefore re-searched
#       too, not only misses: hits are stored tagged with their version.
SEARCH_VERSION = 4
_MISS = f"none:v{SEARCH_VERSION}"   # stored value meaning "looked, no cover"
_HIT_TAG = f"v{SEARCH_VERSION}|"    # stored value "v4|https://…" = a cover found by v4


def _stored_hit(url: str) -> str:
    return _HIT_TAG + url


def _served(v: Optional[str]) -> Optional[str]:
    """The cover URL in a stored value — only when the CURRENT search found it.
    A bare "https://…" is a v1–v3 hit (pre-title-check) and is not served."""
    if v and v.startswith(_HIT_TAG) and v[len(_HIT_TAG):].startswith("https://"):
        return v[len(_HIT_TAG):]
    return None


def _is_current(v: Optional[str]) -> bool:
    """A stored value we can serve: a cover or a miss, from the CURRENT search."""
    return _served(v) is not None or v == _MISS

# Hand-checked corrections for covers the sources get WRONG — e.g. Open Library's
# "Deadhouse Gates" work (OL5734770W) carries the "Memories of Ice" jacket as its
# cover (id 525197), so every search lands on the wrong image. Keyed by
# cover_key(title, author). Served ahead of the cache and never overwritten by a
# browser report. Add an entry only after looking at the replacement image.
COVER_OVERRIDES: dict[str, str] = {
    "deadhouse gates|steven erikson": (
        "https://is1-ssl.mzstatic.com/image/thumb/Publication128/v4/a2/1b/93/"
        "a21b93f3-908d-7a04-c478-eda82fc919c7/9781429926492.jpg/400x600bb.jpg"),
    # Open Library resolves it to "The Dark Forest" jacket (id 10526598).
    "the three body problem|liu cixin": (
        "https://is1-ssl.mzstatic.com/image/thumb/Publication211/v4/25/2f/92/"
        "252f926a-1db7-c938-3477-8e78d29e8704/9781466853447.jpg/400x600bb.jpg"),
    # Apple lists it as "Light Bringer", so the title check never matches.
    "lightbringer|pierce brown": (
        "https://is1-ssl.mzstatic.com/image/thumb/Publication122/v4/6f/fe/ab/"
        "6ffeabd9-7ae1-500e-248f-97dab18217ec/9780425285985.d.jpg/400x600bb.jpg"),
    # Open Library only has the print volumes ("Lord of Mysteries, Vol. 1").
    "lord of the mysteries|cuttlefish that loves diving": (
        "https://covers.openlibrary.org/b/id/15123148-M.jpg"),
}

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
            if not same_title(d.get("title") or "", title):
                continue                    # same author, different book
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
        if k in COVER_OVERRIDES:          # a hand-checked correction always wins
            out[k] = COVER_OVERRIDES[k]
            continue
        with _lock:
            v = _local.get(k)
        if not _is_current(v):          # unknown, or a miss from an older search
            misses.append(k)
        else:
            out[k] = _served(v)

    todo, pending = misses[:max_fetch], misses[max_fetch:]
    if todo:
        with ThreadPoolExecutor(max_workers=min(FETCH_CONCURRENCY, len(todo))) as ex:
            results = list(ex.map(lambda k: fetch(*want[k]), todo))
        for k, v in zip(todo, results):
            if v is None:                       # unreachable: not cached, retry later
                out[k] = None
                continue
            hit = v != _MISS
            stored = _stored_hit(v) if hit else _MISS
            _remember(k, stored)
            if shared and store_put:
                try:
                    store_put(KEY_PREFIX + k, stored, ttl_s=None if hit else NEG_TTL_S)
                except Exception:
                    _log.warning("cover cache write failed", exc_info=True)
            out[k] = v if hit else None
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


_NUM_WORDS = ("zero one two three four five six seven eight nine ten eleven twelve "
              "thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty").split()
_ARTICLES = {"the", "a", "an"}


def _title_head(t: str) -> str:
    """Loose form of the part of a title before any colon / bracket: normalized,
    a leading article dropped, small numbers spelled out ("Station 11" ≡
    "Station Eleven", "The Stone of Farewell" ≡ "Stone of Farewell")."""
    words = _norm_title(re.sub(r"\s*\(.*?\)\s*", " ", t or "").split(":")[0]).split()
    words = [_NUM_WORDS[int(w)] if w.isdigit() and int(w) < len(_NUM_WORDS) else w for w in words]
    if len(words) > 1 and words[0] in _ARTICLES:
        words = words[1:]
    return " ".join(words)


def same_title(listing: str, title: str) -> bool:
    """Does a search result / store listing name THIS book? Mirrors lib/covers.ts
    sameTitle. The loose head (`_title_head`) must match on both sides — a shared
    author alone isn't enough (that's how Deadhouse Gates got Memories of Ice's
    cover, and "A Succession of Bad Days" the wrong Saunders). A listing that
    leads with a series name ("Malazan Book of the Fallen: Deadhouse Gates") also
    matches on the part after its colon."""
    b = _title_head(title)
    if not b:
        return False
    if _title_head(listing) == b:
        return True
    _, sep, rest = (listing or "").partition(":")
    return bool(sep) and _title_head(rest) == b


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
    url either an Open Library / Apple cover URL or "" (searched, no cover).
    Anything else is dropped, and so is ANY report from a browser running an older
    search (a stale bundle mid-deploy): its miss may be one the current search
    would find, and its hit may be another book's cover (pre-v4 had no title check).

    First writer wins for a hit — a report never overwrites a cover the CURRENT
    search already found, so a bad client can't swap an existing cover. A miss
    never overwrites a current hit; it may replace a pre-v4 hit, which is exactly
    the case where the old search took another book's cover. Returns how many
    were stored."""
    if shared and store_load:
        _warm_once(store_load)
    stored = 0
    for title, author, url, version in items:
        url = url or ""
        if url and not _REPORTED_URL.match(url):
            continue
        if version != SEARCH_VERSION:
            continue
        k = cover_key(title, author)
        if not k.strip("|") or k in COVER_OVERRIDES:
            continue                      # nothing to store, or a correction owns it
        with _lock:
            cur = _local.get(k)
        if _served(cur) is not None:    # a cover the current search found is never replaced
            continue
        if cur == _MISS and not url:    # nothing new
            continue
        value = _stored_hit(url) if url else _MISS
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
