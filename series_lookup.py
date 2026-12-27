"""
series_lookup.py — Predict's "find me this series", around research_predict's search
====================================================================================
The Goodreads search itself (research_predict._generate_series_candidates) finds series
well. What went wrong was around it (2026-12-27, "having trouble finding series that
exist"), and each of these ended in "Couldn't find Goodreads entries":

  * The reader HAS the series. Read and saved books were dropped inside the search, so a
    series already on To-Read came back empty. Here the search is given nothing to avoid,
    and the reader's own books are taken out afterwards, with a note that says so.
  * The series shares its name with a book ("Red Rising", "The Poppy War"). The router
    calls that a single book even when the reader chose "A series". `as_series` settles it.
  * The answer was cut off or timed out (a very long series). It gets more room, and an
    empty or failed search falls back to the model's own list, labelled as such.

"The first 3 books of X" and "books 4-6 of X" are honoured too: the search lists the whole
series and never saw the count. Candidate generation only: nothing here scores or ranks.
research_predict.py is a backtest-hash input, so this wraps it instead of editing it.
`discover` is the whole flow, shared by the fiction and nonfiction routes (nonfiction had no
series search at all: "The Liberation Trilogy" was brainstormed as eight loose books).
"""
from __future__ import annotations

import re
import unicodedata

import anthropic
from fastapi import HTTPException

import discover_fallback

SEARCH_MAX_TOKENS = 8000       # 18 Dresden Files books used 2,700 of the default 3,000
MEMORY_MAX = 45                # Discworld is 41
MEMORY_MAX_TOKENS = 4000
MEMORY_S = 50.0                # kept back from the request deadline for the memory list
MEMORY_NOTE = (
    "The Goodreads search didn't return a usable list, so this one comes from the model's "
    "own memory — check the titles and series order before saving.")


class _Client:
    """An Anthropic client whose first reply can be replayed, and whose replies are kept."""

    def __init__(self, client, replay=None, **override):
        self._client, self._replay, self._override = client, replay, override
        self.reply = None
        self.messages = self

    def create(self, **kw):
        if self._replay is not None:
            self.reply, self._replay = self._replay, None
        else:
            self.reply = self._client.messages.create(**{**kw, **self._override})
        return self.reply


def route(rp, request, genres, client, as_series=False):
    """(series, client): the series asked for as {name, author, scope}, or None, and the
    client to hand the ordinary generator, which won't pay to classify a second time."""
    kept = _Client(client)
    cls = rp._classify_request(request, kept, rp.DISCOVER_MODEL, genre_list=", ".join(sorted(genres)))
    if cls["is_series"]:
        return {"name": cls["series_name"], "author": cls["author"], "scope": cls["scope"]}, client
    if as_series and cls["is_single_book"]:
        return {"name": cls["title"], "author": cls["author"], "scope": "main", "from_book": True}, client
    return None, (_Client(client, replay=kept.reply) if kept.reply is not None else client)


def search(rp, request, series, genres, client):
    """The whole series from Goodreads, the reader's own books included. Empty when the
    search failed or timed out, so the caller can fall back."""
    name = series["name"]
    if series.get("from_book"):
        name += " (the series with this name, or the series this book belongs to)"
    # No SDK retry: a search that ran out of time once will again, and memory is quicker.
    roomy = _Client(client.with_options(max_retries=0), max_tokens=SEARCH_MAX_TOKENS)
    try:
        return rp._generate_series_candidates(
            request, name, series["author"], series["scope"], set(genres),
            ", ".join(sorted(genres)), set(), roomy, rp.DISCOVER_MODEL)
    except (anthropic.APIConnectionError, anthropic.InternalServerError):
        return {"candidates": [], "note": "", "sources": []}


def from_memory(series, genres, client, model):
    """The series from one plain model call, for when the search gave nothing."""
    by = f' by {series["author"]}' if series["author"] else ""
    result = discover_fallback.generate_from_memory(
        f'All the main-sequence books of the SERIES "{series["name"]}"{by}', genres, (),
        client=client, model=model, limit=MEMORY_MAX, max_tokens=MEMORY_MAX_TOKENS)
    result["note"] = MEMORY_NOTE if result["candidates"] else ""
    return result


def _key(title):
    """A title without case, accents, punctuation, spaces or a leading article, so
    "Lightbringer" and "Light Bringer" are one book."""
    t = unicodedata.normalize("NFKD", str(title or "").lower())
    t = "".join(c for c in t if not unicodedata.combining(c)).replace("'", "").replace("’", "")
    return re.sub(r"^(the|a|an) ", "", " ".join(re.sub(r"[\W_]+", " ", t).split())).replace(" ", "")


def _keys(title):
    """Every way a catalogue might write this title: "Mistborn: The Final Empire" is also
    "The Final Empire", and a long subtitle may be missing. A short one is never dropped:
    "Thrawn: Treason" is not "Thrawn"."""
    t = re.sub(r"\s*\([^)]*#[^)]*\)\s*$", "", str(title or ""))     # "(Red Rising, #1)"
    keys = {_key(t)}
    before, colon, after = t.partition(":")
    if colon and len(after.split()) >= 2:
        keys.add(_key(after))
    if colon and len(after.split()) >= 4:
        keys.add(_key(before))
    return keys - {""}


_N = r"(\d{1,2}|" + "|".join(w for w in discover_fallback._NUMBER_WORDS if w != "zero") + r")"
_FIRST = re.compile(r"\bfirst\s+" + _N + r"\b", re.IGNORECASE)
_RANGE = re.compile(r"\bbooks?\s+(\d{1,2})\s*(?:-|–|to|through|and)\s*(\d{1,2})\b", re.IGNORECASE)


def asked_for(request, books):
    """The part of the series the request names ("first 3 books", "books 4-6"), else all."""
    m = _RANGE.search(request)
    if m:
        lo, hi = sorted((int(m.group(1)), int(m.group(2))))
        picked = [b for b in books if b["series_number"] is not None and lo <= b["series_number"] <= hi]
        return picked or books
    m = _FIRST.search(request)
    if m:
        raw = m.group(1).lower()
        n = int(raw) if raw.isdigit() else discover_fallback._NUMBER_WORDS[raw]
        # Count from book 1: a prequel numbered 0 isn't one of "the first three".
        main = [b for b in books if b["series_number"] is None or b["series_number"] >= 1]
        return (main or books)[:n] if n else books
    return books


def finish(request, series, result, have):
    """Keep what was asked for, take out books the reader has, and say so."""
    books = asked_for(request, result["candidates"])
    owned = {_key(t) for t in have} - {""}
    variants = set().union(*(_keys(t) for t in have)) if have else set()
    new = [b for b in books if not (_keys(b["title"]) & owned or _key(b["title"]) in variants)]
    left_out = len(books) - len(new)
    name = next((b["series"] for b in books if b.get("series")), None) or series["name"]
    if not books:
        note = (f"Couldn't find a series called “{series['name']}”. Check the spelling, or add "
                f"the author's name.")
    elif not new:
        note = (f"You already have {name}: " + (f"all {left_out} books found are" if left_out > 1
                else "the one book found is") + " on your To-Read list or already read.")
    else:
        note = result.get("note", "")
        if left_out:
            note = (f"Left out {left_out} book{'s' if left_out > 1 else ''} you've already read or saved."
                    + (f" {note}" if note else ""))
    return {**result, "candidates": new, "note": note}


def discover(core, client, request, genres, have, ordinary, as_series=False, memory_s=MEMORY_S):
    """(result, is_series) for a Discover request. A series is searched for, falling back to
    memory; anything else goes to `ordinary(client)`, whose result and errors pass through.
    `have` is the titles the reader has read or saved."""
    wanted = {}          # filled in by the worker, so a timeout still knows it was a series

    def run():
        series, llm = route(core._rp, request, genres, core._discover_client(client), as_series)
        if series is None:
            return ordinary(llm)
        wanted.update(series)
        return search(core._rp, request, series, genres, llm)

    try:
        result = core._with_discover_deadline(
            run, deadline_s=max(1.0, core._DISCOVER_DEADLINE_S - memory_s))
    except HTTPException as e:
        if e.status_code != 504 or not wanted:
            raise
        result = {"candidates": []}
    if not wanted:
        return result, False
    if not result["candidates"]:
        result = core._with_discover_deadline(
            from_memory, wanted, genres,
            client.with_options(timeout=max(5.0, memory_s - 2), max_retries=0),
            core._rp.DISCOVER_MODEL, deadline_s=memory_s)
    return finish(request, wanted, result, have), True
