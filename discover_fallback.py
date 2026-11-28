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
"""
from __future__ import annotations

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
) -> dict:
    """Candidates for `request` from one tool-free model call."""
    allowed = sorted(set(allowed_genres))
    allowed_set = set(allowed)
    avoid = {str(t).strip().lower() for t in avoid_titles if t}
    prompt = f'''A reader asked a book-prediction tool for candidates. Answer from your own knowledge (no searching).

REQUEST: {request}

If the request names a SERIES, list its main-sequence novels in reading order, with each one's number in the series. Use the English title the books are published under in English, and the English series name. Otherwise suggest a sensible handful (about 5-8) of books that fit the request.
Never return more than {FALLBACK_MAX} books. Only include books you are confident exist.

For each give: title, author, series (or null), series_number (or null), and the single best-fitting genre chosen EXACTLY from this list (copy the spelling exactly): {", ".join(allowed)}

Respond with ONLY a JSON object — no prose, no markdown:
{{"candidates": [{{"title": "...", "author": "...", "series": null, "series_number": null, "genre": "..."}}]}}'''
    msg = client.messages.create(
        model=model, max_tokens=1500,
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
        if len(kept) >= FALLBACK_MAX:
            break
    if any(c["series_number"] is not None for c in kept):
        kept.sort(key=lambda c: (c["series_number"] is None, c["series_number"] or 0))
    return {"candidates": kept, "note": FALLBACK_NOTE, "sources": []}
