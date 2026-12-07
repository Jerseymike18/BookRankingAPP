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


# ---------------------------------------------------------------------------
# How it got there — the model's read, then the tuning to the reader's taste.
# ---------------------------------------------------------------------------
# A saved prediction is made in two moves: the research model scores the book's
# 14 components (its "read"), then the author+genre correction tunes that read to
# the reader, learning from the books where both the reader's own scores and the
# model's exist. These helpers only DESCRIBE that, around numbers the engine
# already produced: the model's read is the raw research vector the predict path
# starts from, the saved score is the stored roll-up, and the tuning is exactly
# the difference between the two, so the steps always add up to the served WA.
#
# A full replay of the correction is deliberately not shown: each prediction was
# made against the library as it stood when it was saved, so re-running it today
# lands somewhere else. The taste gaps below are context for the tuning (what it
# learns from, as of today), not a recomputation of it.

WB_COMPONENTS = ("Depth2", "Integration", "Originality")


def _cat_avg(comp_vals, genre, cat, gcw):
    import db_loader   # lazy: keeps this module importable without the engine
    return db_loader._weighted_cat_avg(comp_vals, genre, cat, gcw)


def model_read(raw_scores, genre, weights, gcw):
    """The research model's read rolled up the way the reader's WA is:
    ({category: weighted category average}, WA). None when the vector is empty."""
    if not raw_scores:
        return None
    cats, wa = {}, 0.0
    for c in CATEGORIES:
        v = _cat_avg(raw_scores, genre, c, gcw)
        w = _finite((weights or {}).get(c)) or 0.0
        if w > 0:
            cats[c] = v
        wa += w * v
    return cats, wa


def taste_gaps(pairs, gcw, components):
    """How the reader's own category scores have run against the model's, on the
    books where both exist (`pairs`: rm.build_pairs rows — Book, Genre, Author,
    you_<comp>, llm_<comp>). Returns (by_genre, by_author), each
    {key: {"n": books, "gaps": {category: mean(yours − model's)}}}.

    Worldbuilding skips rows the reader left unscored there (all three
    components 0), the same rows the correction itself leaves out."""
    by_genre, by_author = {}, {}
    if pairs is None or len(pairs) == 0:
        return by_genre, by_author

    def summarise(frame):
        gaps = {}
        for c in CATEGORIES:
            diffs = []
            for _, r in frame.iterrows():
                you = {k: r["you_" + k] for k in components}
                if c == "Worldbuilding" and all((you.get(k) or 0) == 0 for k in WB_COMPONENTS):
                    continue
                llm = {k: r["llm_" + k] for k in components}
                diffs.append(_cat_avg(you, r["Genre"], c, gcw) - _cat_avg(llm, r["Genre"], c, gcw))
            m = _mean(diffs)
            if m is not None:
                gaps[c] = round(m, 3)
        return {"n": int(len(frame)), "gaps": gaps}

    for genre, g in pairs.groupby("Genre"):
        by_genre[str(genre)] = summarise(g)
    for author, a in pairs.groupby("Author"):
        by_author[str(author).strip()] = summarise(a)
    return by_genre, by_author


def explain_how(raw_scores, category_avgs, weights, gcw, wa_plain, genre, author,
                gaps_genre, gaps_author, borrowed=False):
    """The `how` block: model's read → tuned to the reader → saved score.

    raw_scores:    the research vector the predict path starts from (None when it
                   isn't cached — then there is nothing honest to show).
    category_avgs: the saved prediction's weighted category averages.
    wa_plain:      the saved prediction's WA roll-up (before any pre-fold adjust).
    borrowed:      the correction pool includes the starter library (a reader
                   with too few books of their own)."""
    read = model_read(raw_scores, genre, weights, gcw)
    if read is None:
        return None
    model_cats, model_wa = read
    g = gaps_genre.get(genre) or {"n": 0, "gaps": {}}
    a = gaps_author.get((author or "").strip()) or {"n": 0, "gaps": {}}
    cats = {}
    for c, m in model_cats.items():
        mine = _finite(category_avgs.get(c))
        if mine is None:
            continue
        cats[c] = {
            "model": round(m, 2),
            "tuned": round(mine, 2),
            "genre_gap": g["gaps"].get(c),
            "author_gap": a["gaps"].get(c) if a["n"] else None,
        }
    return {
        "model_wa": round(model_wa, 3),
        "tuning": round((_finite(wa_plain) or 0.0) - model_wa, 3),
        "genre_n": g["n"],
        "author_n": a["n"],
        "borrowed": bool(borrowed),
        "cats": cats,
    }
