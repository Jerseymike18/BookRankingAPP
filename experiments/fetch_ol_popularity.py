#!/usr/bin/env python3
"""
fetch_ol_popularity.py — Open Library popularity counts for the rated library, a
free (no Anthropic spend) obscurity signal for experiments/obscurity_weight.py.

For each rated fiction book: Open Library search by title + author, keep the best
title match (most reading-log entries among close title matches) and store only
public counts: readinglog_count, ratings_count, ratings_average, edition_count.
Sends only title + author with a generic client name. Writes
validation/openlibrary_popularity.json (title → counts, or null when not found).
Counts are TODAY's, not as of when the book was read — a known, small leak.
"""
import difflib
import json
import os
import sys
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.chdir(ROOT)
os.environ.setdefault("DB_BACKEND", "sqlite")

import db_loader

OUT = os.path.join(ROOT, "validation", "openlibrary_popularity.json")
FIELDS = "key,title,author_name,ratings_count,ratings_average,readinglog_count,edition_count"
UA = "ReadingLedger-analysis/1.0"
# Hand-checked canonical works the automatic match misses (Open Library files the
# Three-Body trilogy under its Chinese title/author; "The" breaks the Abercrombie match).
OVERRIDES = {
    "The Three-Body Problem": "/works/OL17267881W",
    "The Dark Forest": "/works/OL16314245W",
    "Death’s End": "/works/OL17610507W",
    "The Last Argument of Kings": "/works/OL8400952W",
}


def norm(s):
    return " ".join("".join(ch.lower() if ch.isalnum() else " " for ch in str(s)).split())


def _search(params):
    q = urllib.parse.urlencode({**params, "fields": FIELDS, "limit": 20})
    req = urllib.request.Request(f"https://openlibrary.org/search.json?{q}", headers={"User-Agent": UA})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r).get("docs", [])
        except Exception:
            time.sleep(3 * (attempt + 1))
    return []


_COLLECTION = ("set of", "box set", "boxed set", "collection", "books 1", "books 5",
               "omnibus", "series,", "sparknotes", "cliffsnotes")


def _is_collection(d):
    t = norm(d.get("title", ""))
    return any(norm(c) in t for c in _COLLECTION) or "sparknotes" in norm(
        " ".join(d.get("author_name") or []))


def _title_ok(ours, theirs):
    a, b = norm(ours), norm(theirs)
    b_main = norm(str(theirs).split("(")[0].split(":")[0])
    return (difflib.SequenceMatcher(None, a, b).ratio() >= 0.85
            or difflib.SequenceMatcher(None, a, b_main).ratio() >= 0.9)


def _by_key(key):
    docs = _search({"q": f"key:{key}"})
    return docs[0] if docs else None


def lookup(title, author):
    """Best Open Library work for title + author. Candidates: close title matches
    sharing an author-name token (title+author and title-only searches), plus the
    top relevance hit of a free-text "title author" search — which is how a
    translation is found, since Open Library files it under the original title and
    author (Ὀδύσσεια / Ὅμηρος). Box sets and study guides are dropped; the most-
    shelved candidate wins (the canonical work, not a stray edition)."""
    if title in OVERRIDES:
        d = _by_key(OVERRIDES[title])
        return _pack(d) if d else None
    docs = _search({"title": title, "author": author}) + _search({"title": title})
    toks = {t for t in norm(author).split() if len(t) > 1}
    cands = [d for d in docs if _title_ok(title, d.get("title", ""))
             and toks & set(norm(" ".join(d.get("author_name") or [])).split())]
    top = _search({"q": f"{title} {author}"})[:1]
    cands += [d for d in top]
    cands = [d for d in cands if not _is_collection(d)]
    if not cands:
        return None
    return _pack(max(cands, key=lambda d: d.get("readinglog_count") or 0))


def _pack(d):
    return {"ol_key": d.get("key"), "ol_title": d.get("title"),
            "readinglog_count": d.get("readinglog_count") or 0,
            "ratings_count": d.get("ratings_count") or 0,
            "ratings_average": d.get("ratings_average"),
            "edition_count": d.get("edition_count") or 0}


def main():
    books, _gw, _gcw = db_loader.load_from_db()
    out = {}
    for _, b in books.iterrows():
        t = b["Book"]
        out[t] = lookup(t, b["Author"])
        time.sleep(1.0)
    with open(OUT, "w") as f:
        json.dump(out, f, indent=1, sort_keys=True)
    found = sum(v is not None for v in out.values())
    print(f"{found}/{len(out)} matched → {OUT}")


if __name__ == "__main__":
    main()
