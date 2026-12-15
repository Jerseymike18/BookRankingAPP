"""Page counts from Open Library — the one standard source (owner, 2026-12-14).

`number_of_pages_median` on Open Library's search API is the median page count
across every edition of a work: one figure per book, from a free, keyless,
public catalogue. A match must share the title (case, punctuation, a leading
article and a subtitle ignored) and an author surname; among matches, the work
with the most editions wins, so an omnibus that merely contains the book
("Dune, Dune Messiah, Children of Dune") never does.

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


def _norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    s = s.split(":")[0].split(" (")[0]          # drop a subtitle / series note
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


def pick_pages(docs: list, title: str, author: str) -> int | None:
    """The page count from Open Library search docs for this title/author, or None."""
    want, names = _norm(title), _surnames(author)
    best = None
    for d in docs or []:
        pages = d.get("number_of_pages_median")
        if not isinstance(pages, int) or pages <= 0:
            continue
        if _norm(d.get("title", "")) != want:
            continue
        if names and not (names & {s for a in d.get("author_name") or [] for s in _surnames(a)}):
            continue
        key = d.get("edition_count") or 0
        if best is None or key > best[0]:
            best = (key, pages)
    return best[1] if best else None


def lookup_pages(title: str, author: str) -> int | None:
    """Ask Open Library for a book's median page count. None when no match (or
    the catalogue can't be reached — callers decide whether to retry)."""
    q = {"title": _norm(title) or title, "fields": "title,author_name,number_of_pages_median,edition_count",
         "limit": "20"}
    if author:
        q["author"] = author
    req = urllib.request.Request(f"{SEARCH_URL}?{urllib.parse.urlencode(q)}", headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
        docs = json.load(r).get("docs") or []
    return pick_pages(docs, title, author)
