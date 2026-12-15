"""Page counts from Open Library — the one standard source (owner, 2026-12-14).

`number_of_pages_median` on Open Library's search API is the median page count
across every edition of a work: one figure per book, from a free, keyless,
public catalogue. A match must share the title (case, punctuation, apostrophes, spacing, a
leading article and a subtitle ignored — and Open Library's own series
prefix, "Star Wars - Thrawn Trilogy - Heir to the Empire") and an author
surname (found anywhere in the catalogue's name for them, so "Cervantes"
matches "Miguel de Cervantes Saavedra"); among matches, the work with the most
editions wins, so an omnibus that merely contains the book ("Dune, Dune
Messiah, Children of Dune") never does. The title search goes out with the
title as written (apostrophes kept: "ender s game" finds nothing) and, when it
finds no match, once more as a plain keyword search ("Light Bringer").

Nothing here writes: callers store the result through db_write
(record_looked_up_pages). No reader data beyond a book's title and author is
sent. Guard: test_pages.py.
"""
from __future__ import annotations

import json
import re
import unicodedata
import urllib.parse
import urllib.request

SEARCH_URL = "https://openlibrary.org/search.json"
USER_AGENT = "TheReadingLedger/1.0 (page counts)"
TIMEOUT_S = 8
# Misses recorded before the matcher was last improved are asked again once
# (backend/pages_fill passes this to db_write.books_missing_pages). Bump it
# whenever a change here could turn an old miss into a hit.
MISS_RETRY_BEFORE = "2026-12-15T20:28:00+00:00"


def _norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    s = s.split(":")[0].split(" (")[0]          # drop a subtitle / series note
    s = re.sub(r"['\u2018\u2019\u02bc`]", "", s)  # "ender's" -> "enders" (never "ender s")
    s = re.sub(r"[^a-z0-9 ]+", " ", s)
    s = re.sub(r"^(the|a|an) ", "", s.strip())
    return re.sub(r"\s+", " ", s).strip()


def _surnames(author: str) -> set:
    out = set()
    for part in re.split(r",|&| and ", author or ""):
        words = [w for w in _norm(part).split() if w not in ("jr", "sr", "ii", "iii", "iv")]
        if words:
            out.add(words[-1])
    return out


def _title_forms(title: str) -> set:
    """The ways a catalogue title can name the book: itself, and the last part
    after a series prefix ("Star Wars - Thrawn Trilogy - Heir to the Empire").
    Each also without spaces, so "Light Bringer" names "Lightbringer"."""
    raw = unicodedata.normalize("NFKD", title or "").encode("ascii", "ignore").decode()
    forms = {_norm(raw)}
    parts = re.split(r"\s+[-\u2013\u2014]\s+", raw.split(" (")[0])
    if len(parts) > 1:
        forms.add(_norm(parts[-1]))
    forms.discard("")
    return forms | {f.replace(" ", "") for f in forms}


def _name_words(author: str) -> set:
    return {w for w in _norm(author).replace(",", " ").split() if len(w) > 1}


def pick_pages(docs: list, title: str, author: str) -> int | None:
    """The page count from Open Library search docs for this title/author, or None."""
    want, names = _norm(title), _surnames(author)
    wants = {want, want.replace(" ", "")}
    best = None
    for d in docs or []:
        pages = d.get("number_of_pages_median")
        if not isinstance(pages, int) or pages <= 0:
            continue
        if not want or not (wants & _title_forms(d.get("title", ""))):
            continue
        if names and not (names & {w for a in d.get("author_name") or [] for w in _name_words(a)}):
            continue
        key = d.get("edition_count") or 0
        if best is None or key > best[0]:
            best = (key, pages)
    return best[1] if best else None


def _query_title(title: str) -> str:
    """The title as written, minus a subtitle or series note."""
    t = (title or "").split(":")[0].split(" (")[0].strip()
    return t or (title or "")


def _search(params: dict) -> list:
    q = {**params, "fields": "title,author_name,number_of_pages_median,edition_count", "limit": "20"}
    req = urllib.request.Request(f"{SEARCH_URL}?{urllib.parse.urlencode(q)}", headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
        return json.load(r).get("docs") or []


def lookup_pages(title: str, author: str) -> int | None:
    """Ask Open Library for a book's median page count. None when no match (or
    the catalogue can't be reached — callers decide whether to retry)."""
    q = {"title": _query_title(title), "sort": "editions"}
    if author:
        q["author"] = author
    pages = pick_pages(_search(q), title, author)
    if pages is None:
        pages = pick_pages(_search({"q": f"{_query_title(title)} {author}".strip()}), title, author)
    return pages
