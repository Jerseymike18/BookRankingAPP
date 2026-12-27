"""
discover_fallback.py — Discover candidates from model memory, no web search
==========================================================================
Discover routes a request that names a series through a Goodreads-grounded
web_search (research_predict._generate_series_candidates) so titles and ordinals
come from search results rather than memory. That search can be slow: on
2026-11-28 "Legend of the Galactic Heroes" ran for 10+ minutes. When it misses the
request deadline, backend/main.py calls `generate_from_memory` instead, so the
reader still gets a list — clearly labelled as coming from memory.

One plain model call (no tools). Same output shape as generate_candidates:
{"candidates": [...], "note": str, "sources": []}, with each candidate's genre
chosen from the reader's list (anything else -> None, auto-detected at scoring)
and already-read/saved titles dropped as a backstop. Candidate generation only:
it never scores or ranks anything.

`requested_count` / `top_up` cover a second failure: a mood request ("3 soft
scifi books") whose suggestions were ALL already read or saved. The generator
drops those, and with an inferred count it makes no second attempt, so a reader
with a big to-read list could get nothing back (2026-11-29: Le Guin, Ishiguro and
Chambers, all three already on the lists). `top_up` asks once more, naming every
title to skip and asking for less obvious picks.
"""
from __future__ import annotations

import re

from typing import Iterable, Optional

import research_layer as rl

FALLBACK_MAX = 15
FALLBACK_NOTE = (
    "The usual lookup (a Goodreads search) was too slow, so this list comes from "
    "the model's own memory — check the titles and series order before saving.")


def _series_number(raw) -> Optional[float]:
    try:
        f = float(raw)
    except (TypeError, ValueError):
        return None
    return int(f) if f.is_integer() else f


def generate_from_memory(
    request: str,
    allowed_genres: Iterable[str],
    avoid_titles: Iterable[str],
    client,
    model: str,
    limit: int = FALLBACK_MAX,
    max_tokens: int = 1500,
) -> dict:
    """Candidates for `request` from one tool-free model call."""
    allowed = sorted(set(allowed_genres))
    allowed_set = set(allowed)
    avoid = {str(t).strip().lower() for t in avoid_titles if t}
    prompt = f'''A reader asked a book-prediction tool for candidates. Answer from your own knowledge (no searching).

REQUEST: {request}

If the request names a SERIES, list its main-sequence novels in reading order, with each one's number in the series. Use the English title the books are published under in English, and the English series name. Otherwise suggest a sensible handful (about 5-8) of books that fit the request.
Never return more than {limit} books. Only include books you are confident exist.

For each give: title, author, series (or null), series_number (or null), and the single best-fitting genre chosen EXACTLY from this list (copy the spelling exactly): {", ".join(allowed)}

Respond with ONLY a JSON object — no prose, no markdown:
{{"candidates": [{{"title": "...", "author": "...", "series": null, "series_number": null, "genre": "..."}}]}}'''
    msg = client.messages.create(
        model=model, max_tokens=max_tokens,
        messages=[{"role": "user", "content": prompt}])
    try:
        data = rl._extract_json(msg.content[0].text.strip()) or {}
    except Exception:
        data = {}             # unreadable reply -> empty list, note still explains

    kept, seen = [], set()
    for c in data.get("candidates", []) or []:
        title = str(c.get("title", "") or "").strip()
        if not title:
            continue
        key = title.lower()
        if key in avoid or key in seen:
            continue          # never re-suggest read/saved books; no in-batch dups
        seen.add(key)
        genre = str(c.get("genre", "") or "").strip() or None
        if genre and genre not in allowed_set:
            genre = None      # outside the reader's schema -> auto-detect at scoring
        series = str(c.get("series", "") or "").strip() or None
        kept.append({
            "title": title,
            "author": str(c.get("author", "") or "").strip(),
            "genre": genre,
            "series": series,
            "series_number": _series_number(c.get("series_number")) if series else None,
        })
        if len(kept) >= limit:
            break
    if any(c["series_number"] is not None for c in kept):
        kept.sort(key=lambda c: (c["series_number"] is None, c["series_number"] or 0))
    return {"candidates": kept, "note": FALLBACK_NOTE, "sources": []}


_NUMBER_WORDS = {w: i for i, w in enumerate(
    "zero one two three four five six seven eight nine ten eleven twelve".split())}
_COUNT_RE = re.compile(r"\b(\d{1,2}|" + "|".join(_NUMBER_WORDS) + r")\b", re.IGNORECASE)
TOPUP_DEFAULT = 5
TOPUP_NOTE = (
    "The first picks were all books you've already read or saved, so these go "
    "a little deeper.")


def requested_count(request: str) -> Optional[int]:
    """The number of books a request asks for ("3 soft scifi books" -> 3,
    "a few" -> None), capped at FALLBACK_MAX."""
    m = _COUNT_RE.search(request or "")
    if not m:
        return None
    raw = m.group(1).lower()
    n = int(raw) if raw.isdigit() else _NUMBER_WORDS[raw]
    return min(n, FALLBACK_MAX) if n > 0 else None


def top_up(
    request: str,
    allowed_genres: Iterable[str],
    avoid_titles: Iterable[str],
    want: int,
    client,
    model: str,
) -> list:
    """Up to `want` more candidates for a mood/theme request, none of them in
    `avoid_titles` (the reader's read + saved books plus what's already been
    suggested). One tool-free call; filtered like everything else."""
    allowed = sorted(set(allowed_genres))
    allowed_set = set(allowed)
    avoid_list = [str(t).strip() for t in avoid_titles if t and str(t).strip()]
    avoid = {t.lower() for t in avoid_list}
    prompt = f'''A reader asked a book-prediction tool for candidates, and every obvious pick turned out to be a book they have ALREADY read or saved. Suggest {want} DIFFERENT books that fit the request — go past the most famous titles to strong, well-regarded ones they are less likely to have met.

REQUEST: {request}

Do NOT suggest any of these titles (already read, saved, or suggested):
{chr(10).join("- " + t for t in avoid_list)}

Only include books you are confident exist. For each give: title, author, and the single best-fitting genre chosen EXACTLY from this list (copy the spelling exactly): {", ".join(allowed)}

Respond with ONLY a JSON object — no prose, no markdown:
{{"candidates": [{{"title": "...", "author": "...", "genre": "..."}}]}}'''
    msg = client.messages.create(
        model=model, max_tokens=1200,
        messages=[{"role": "user", "content": prompt}])
    try:
        data = rl._extract_json(msg.content[0].text.strip()) or {}
    except Exception:
        data = {}
    kept, seen = [], set()
    for c in data.get("candidates", []) or []:
        title = str(c.get("title", "") or "").strip()
        key = title.lower()
        if not title or key in avoid or key in seen:
            continue
        seen.add(key)
        genre = str(c.get("genre", "") or "").strip() or None
        if genre and genre not in allowed_set:
            genre = None
        kept.append({"title": title, "author": str(c.get("author", "") or "").strip(),
                     "genre": genre, "series": None, "series_number": None})
        if len(kept) >= want:
            break
    return kept
