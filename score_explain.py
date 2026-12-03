"""Why this score — a plain decomposition of a saved recommendation's predicted WA.

Presentation only. Nothing here predicts or changes a number: it takes the WA the
read-queue already serves (the engine's roll-up of the stored components) and the
reader's rated library, and says where that WA sits against what the reader
usually gives books in the same genre.

WA is linear in the weighted category averages for a fixed genre:
    WA = sum_c  w_g[c] * cat[c]
so against the reader's genre average (the mean of the same quantities over their
rated books in that genre)
    WA - avg_WA_g = sum_c  w_g[c] * (cat[c] - avg_cat_g[c])
and each term is one category's pull. The terms add up exactly to the gap, so the
explanation can't drift from the served number. Anything the served WA carries
beyond its plain roll-up (the pre-fold cold-start adjustment, see
backend/main._cold_adjust_rec_wa) is reported as its own `adjust` term.
"""

import math

CATEGORIES = ["Story", "Character", "Aesthetics", "Theme", "Worldbuilding"]


def _finite(x):
    try:
        x = float(x)
    except (TypeError, ValueError):
        return None
    return x if math.isfinite(x) else None


def _mean(vals):
    vals = [v for v in (_finite(x) for x in vals) if v is not None]
    return sum(vals) / len(vals) if vals else None


def library_baselines(books):
    """Per-genre and per-author summaries of the reader's rated library.

    `books` is the engine's DataFrame (db_loader.load_from_db): columns Genre,
    Author, WA and W<category>. Returns (by_genre, by_author):
      by_genre[genre]  = {"n", "avg_wa", "cats": {category: mean W<category>}}
      by_author[author] = {"n", "avg_wa"}
    """
    by_genre, by_author = {}, {}
    if books is None or len(books) == 0:
        return by_genre, by_author
    for genre, g in books.groupby("Genre"):
        by_genre[str(genre)] = {
            "n": int(len(g)),
            "avg_wa": _mean(g["WA"]),
            "cats": {c: _mean(g["W" + c]) for c in CATEGORIES if "W" + c in g},
        }
    for author, a in books.groupby("Author"):
        by_author[str(author).strip()] = {"n": int(len(a)), "avg_wa": _mean(a["WA"])}
    return by_genre, by_author


def explain(category_avgs, weights, wa_plain, wa_served, genre, author, by_genre, by_author):
    """The `why` block for one recommendation (all rounded for display).

    category_avgs: the rec's weighted category averages (as served).
    weights:       the reader's effective genre weights for this genre {category: w}.
    wa_plain:      sum_c w[c] * category_avgs[c]  (the roll-up, as computed by the caller).
    wa_served:     the WA the read-queue serves (may carry a pre-fold adjustment).
    """
    g = by_genre.get(genre)
    a = by_author.get((author or "").strip())
    out = {
        "genre_n": g["n"] if g else 0,
        "genre_avg_wa": round(g["avg_wa"], 3) if g and g["avg_wa"] is not None else None,
        "author_n": a["n"] if a else 0,
        "author_avg_wa": round(a["avg_wa"], 3) if a and a["avg_wa"] is not None else None,
        "parts": None,
        # Per category: this book's predicted average vs the reader's usual for
        # the genre — the two numbers behind each pull, for the explanation.
        "cats": None,
        "adjust": None,
    }
    if g and g["avg_wa"] is not None:
        parts, cats = {}, {}
        for c in CATEGORIES:
            w = _finite((weights or {}).get(c)) or 0.0
            mine, base = _finite(category_avgs.get(c)), _finite(g["cats"].get(c))
            if w == 0.0 or mine is None or base is None:
                continue
            parts[c] = round(w * (mine - base), 3)
            cats[c] = {"this": round(mine, 2), "usual": round(base, 2)}
        out["parts"] = parts
        out["cats"] = cats
    adj = (_finite(wa_served) or 0.0) - (_finite(wa_plain) or 0.0)
    if abs(adj) >= 0.005:
        out["adjust"] = round(adj, 3)
    return out
