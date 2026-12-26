"""
read_together.py
================
"What should we read?": fiction for TWO readers, from either one's To-Read list.

A pick is a book neither has read, ranked by the LOWER of the two predicted scores
(owner, 2026-12-25: "safe for both"), so nobody is handed a book the other alone would
enjoy. Nothing here predicts: each side is either the score that reader's To-Read list
already serves, or what `score` (the caller's, built on the ordinary predict core)
returns for a book on the other's list only.

A pick can never beat the score already known for it, so the books are walked best-known
first and the walk stops as soon as no later one could make the list. The result is the
same as scoring every book, for a fraction of the work.

Pure: no database, no engine, no network. Guard: test_read_together.py.
"""

import re
import unicodedata

STANDALONE = "standalone"
PICKS = 8
# The most books scored for one answer. A backstop on the request's time: the early stop
# normally ends the walk long before it.
MAX_SCORED = 150


def norm(text):
    """Lower-case letters and digits, no accents or leading article (the frontend's
    normTitle)."""
    t = unicodedata.normalize("NFKD", str(text or "").lower())
    t = "".join(c for c in t if not unicodedata.combining(c))
    t = re.sub(r"[’']", "", t)
    t = re.sub(r"[^a-z0-9]+", " ", t).strip()
    return re.sub(r"^(the|a|an) ", "", t)


def book_key(title, author):
    """The same book across two libraries: title + author's surname (the frontend's
    bookKey)."""
    surname = (norm(author).split() or [""])[-1]
    return f"{norm(title)}|{surname}"


def _volume(value):
    try:
        v = float(value)
    except (TypeError, ValueError):
        return None
    return v if v == v else None


def _series(row):
    s = norm(row.get("series"))
    return "" if s == STANDALONE else s


class Reader:
    """What one reader's side needs: books read, books given up on, To-Read rows."""

    def __init__(self, read, gave_up, to_read):
        """`read` / `to_read`: dicts with title, author, series, series_number (to_read
        also carries the served `wa`). `gave_up`: did-not-finish titles."""
        self.read = {book_key(b["title"], b["author"]) for b in read}
        self.gave_up = {norm(t) for t in gave_up}
        self.furthest = {}
        for b in read:
            s, v = _series(b), _volume(b.get("series_number"))
            if s and v is not None:
                self.furthest[s] = max(v, self.furthest.get(s, v))
        self.to_read = {}
        for r in to_read:
            if r.get("wa") is not None:
                self.to_read.setdefault(book_key(r["title"], r["author"]), r)

    def open_to(self, key, row):
        """Unread, not given up on, and not ahead of where this reader is in its series."""
        if key in self.read or norm(row["title"]) in self.gave_up:
            return False
        series = _series(row)
        if not series:
            return True
        v = _volume(row.get("series_number"))
        # Somewhere in a series, but nobody knows where: could be the last book.
        return v is not None and (v <= 1 or self.furthest.get(series, 0) >= v - 1)


def candidates(mine, theirs):
    """Every book both are open to, best known score first: [(known, key, a, b)] with the
    row on each list (None where it isn't on that list). `known` is the lower of the scores
    already served, which is the most the pick could rank."""
    pool = []
    for key in list(mine.to_read) + [k for k in theirs.to_read if k not in mine.to_read]:
        a, b = mine.to_read.get(key), theirs.to_read.get(key)
        # Either row may hold the series details the other lacks: both must pass.
        if all(who.open_to(key, row) for who in (mine, theirs) for row in (a, b) if row):
            pool.append((min(r["wa"] for r in (a, b) if r), key, a, b))
    return sorted(pool, key=lambda p: (-p[0], p[1]))


def picks(pool, score_mine, score_theirs, limit=PICKS, max_scored=MAX_SCORED):
    """The books to suggest from `candidates`, best first: [{key, row, mine, theirs, on}]
    where `on` says whose list it is on ("both" / "mine" / "theirs"). `score_mine(row)` /
    `score_theirs(row)` return that reader's predicted score for a row from the other's
    list, or None when it can't be worked out (the book is then left out)."""
    out, scored = [], 0
    for known, key, a, b in pool:
        if len(out) >= limit and known <= min(out[-1]["mine"], out[-1]["theirs"]):
            break
        if not (a and b):
            if scored >= max_scored:
                continue
            scored += 1
        m = a["wa"] if a else score_mine(b)
        t = b["wa"] if b else score_theirs(a)
        if m is None or t is None:
            continue
        out.append({"key": key, "row": a or b, "mine": m, "theirs": t,
                    "on": "both" if a and b else "mine" if a else "theirs"})
        # Best worst-case first; between equals, the better average.
        out.sort(key=lambda p: (-min(p["mine"], p["theirs"]), -(p["mine"] + p["theirs"]), p["key"]))
        del out[limit:]
    return out
