"""
influence_split.py
==================
How much of a predicted score is the internet, and how much is the reader?

Read-only over the engine. For a sample of the reader's unread predictions it
re-runs the served prediction path one layer at a time and records the WA after
each layer:

    online   the raw research vector (what reader communities say, scored on the
             canonical anchors) rolled up with the reader's weights
    scale    + the reader's rating-scale anchors (score_anchors remap)
    smooth   + correlation smoothing (learned from the reader's own ratings)
    overall  + the reader's overall gap to the research scores
    genre    + the genre layer of the author+genre correction
    author   + the author layer
    final    + the cold-start term (length / priors) = the served prediction

Every stage calls the engine's own functions (research_predict / the reference
correct_book); nothing here recomputes a component, a weight or a WA by hand. The
layer moves telescope exactly: their sum is final − online for every book.

Two summary measures come out of it:

  * the VARIANCE SPLIT — writing final = online + taste, the share of the spread of
    final predictions carried by each part: cov(final, online)/var(final) and
    cov(final, taste)/var(final). The two shares sum to 1.
  * PASS-THROUGH — raise every research component by BUMP and measure how much of
    the resulting online-WA change reaches the served prediction. Reported
    separately for authors the correction knows and authors it doesn't.

Display only. Nothing is written; no LLM call is made (cache-only — a book with no
cached research vector is skipped and counted). Guard: test_influence_split.py.
"""

import numpy as np
import pandas as pd

import research_layer as rl
import research_predict as rp
import reresearch_and_measure as rm

LIVE = rm.LIVE
MAX_BOOKS = 150          # predictions measured (evenly spaced, deterministic)
MAX_PASSTHROUGH = 60     # of those, books given the extra pass-through run
BUMP = 0.5               # research-score nudge for the pass-through measurement
MIN_BOOKS = 10           # below this the split isn't meaningful → None
_NONE = "\x00none"       # a genre/author no training row can carry

LAYERS = [
    ("scale", "online", "scale", "Your rating scale"),
    ("smooth", "scale", "smooth", "How your components move together"),
    ("overall", "smooth", "overall", "Your overall gap to the reviews"),
    ("genre", "overall", "genre", "Genre"),
    ("author", "genre", "author", "Author"),
    ("cold", "author", "final", "Length, new-author and early-rating adjustments"),
]


def research_vector(title, mem_cache, web_cache, grounded):
    """The served research vector for a cached book: the memory scores with the
    grounded components overridden from the web-grounded cache when it holds the
    book (the hybrid sourcing policy). None when the memory cache lacks it."""
    e = rl.cache_lookup(mem_cache, title)
    if not isinstance(e, dict) or not isinstance(e.get("scores"), dict):
        return None
    s = e["scores"]
    if any(c not in s for c in LIVE):
        return None
    out = {c: float(s[c]) for c in LIVE}
    w = rl.cache_lookup(web_cache, title) if web_cache else None
    if isinstance(w, dict) and isinstance(w.get("scores"), dict):
        for c in grounded:
            if c in w["scores"]:
                out[c] = float(w["scores"][c])
    return out


def _sample(items, k):
    """Deterministic, evenly spaced sample of at most k items (sorted by title)."""
    items = sorted(items, key=lambda t: (str(t[0]).lower(), str(t[1]).lower()))
    if len(items) <= k:
        return items
    idx = np.linspace(0, len(items) - 1, k).round().astype(int)
    return [items[i] for i in sorted(set(idx))]


def _roll(scores, genre, gw, gcw):
    """WA of a component dict the way the served path rolls one up: 0–10 clamp,
    worldbuilding mask, then the engine's roll-up."""
    v = {c: min(10.0, max(0.0, float(x))) for c, x in scores.items()}
    return rp._wa_from_components(rp.mask_worldbuilding(v, genre, gw), genre, gw, gcw)


def measure_book(title, author, genre, words, raw, corr_pool, own_books, gw, gcw,
                 cache, corr_models, pairs, cold_term, remap=None):
    """The WA after each layer for one book (see the module docstring)."""
    remap = remap or (lambda s: s)
    scaled = remap(dict(raw))
    smooth = rp.smooth_components(scaled, corr_models)

    df = pairs[pairs["Book"] != title].reset_index(drop=True)
    row = {"Book": title, "Genre": genre, "Author": author}
    row.update({"llm_" + c: float(smooth[c]) for c in LIVE})
    df2 = pd.concat([df, pd.DataFrame([row])], ignore_index=True)
    last = len(df2) - 1

    def corrected(g, a):
        df2.at[last, "Genre"] = g
        df2.at[last, "Author"] = a
        return rm.correct_book(df2, last, "author_genre")

    res = rp.correct_and_predict(title, author, genre, scaled, "?", 0.0, corr_pool,
                                 gw, gcw, cache, corr_models=corr_models, words=words,
                                 cold_term=cold_term, rank_pool=own_books, pairs=pairs)
    return {
        "online": _roll(raw, genre, gw, gcw),
        "scale": _roll(scaled, genre, gw, gcw),
        "smooth": _roll(smooth, genre, gw, gcw),
        "overall": _roll(corrected(_NONE, _NONE), genre, gw, gcw),
        "genre": _roll(corrected(genre, _NONE), genre, gw, gcw),
        "author": _roll(corrected(genre, author), genre, gw, gcw),
        "final": float(res["wa"]),
        "known_author": bool((df["Author"] == author).any()),
    }


def passthrough(title, author, genre, words, raw, base, corr_pool, own_books, gw, gcw,
                cache, corr_models, pairs, cold_term, remap=None, bump=BUMP):
    """Share of a +bump change in every research component (as it moves the online
    WA) that reaches the served prediction. None when the bump can't move the online
    WA (every weighted component already at 10)."""
    remap = remap or (lambda s: s)
    up = {c: min(10.0, raw[c] + bump) for c in LIVE}
    d_online = _roll(up, genre, gw, gcw) - base["online"]
    if d_online < 1e-6:
        return None
    res = rp.correct_and_predict(title, author, genre, remap(dict(up)), "?", 0.0,
                                 corr_pool, gw, gcw, cache, corr_models=corr_models,
                                 words=words, cold_term=cold_term, rank_pool=own_books,
                                 pairs=pairs)
    return (float(res["wa"]) - base["final"]) / d_online


def _r(v, n=3):
    return None if v is None or not np.isfinite(v) else round(float(v), n)


def build_influence_split(targets, corr_pool, own_books, gw, gcw, cache, web_cache,
                          corr_models, pairs, cold_term, grounded, remap=None,
                          max_books=MAX_BOOKS, max_passthrough=MAX_PASSTHROUGH):
    """The payload for /api/influence-split, or None when fewer than MIN_BOOKS
    predictions have a cached research vector.

    `targets`: (title, author, genre, words) for the reader's unread predictions.
    `corr_pool` / `own_books` / `corr_models` / `pairs` / `cold_term`: exactly what
    the served predict path passes to correct_and_predict for this reader.
    `grounded`: the component names the hybrid policy sources from the web.
    `remap`: the reader's anchor remap (identity when None)."""
    usable = []
    for t in targets:
        title, author, genre, words = t
        if not title or genre not in gw:
            continue
        raw = research_vector(title, cache, web_cache, grounded)
        if raw is not None:
            usable.append((title, author or "", genre, words, raw))
    n_cached = len(usable)
    sample = _sample(usable, max_books)
    if len(sample) < MIN_BOOKS:
        return None

    rows = []
    for title, author, genre, words, raw in sample:
        rows.append(measure_book(title, author, genre, words, raw, corr_pool, own_books,
                                 gw, gcw, cache, corr_models, pairs, cold_term, remap))
    pt = {True: [], False: []}
    for i in np.linspace(0, len(sample) - 1, min(max_passthrough, len(sample))).round().astype(int):
        title, author, genre, words, raw = sample[i]
        p = passthrough(title, author, genre, words, raw, rows[i], corr_pool, own_books,
                        gw, gcw, cache, corr_models, pairs, cold_term, remap)
        if p is not None:
            pt[rows[i]["known_author"]].append(p)

    online = np.array([r["online"] for r in rows])
    final = np.array([r["final"] for r in rows])
    taste = final - online
    var = float(np.var(final, ddof=1))
    if var > 1e-12:
        share_online = float(np.cov(final, online)[0, 1]) / var
        share_taste = float(np.cov(final, taste)[0, 1]) / var
    else:
        share_online = share_taste = None

    layers = []
    for key, a, b, label in LAYERS:
        d = np.array([r[b] - r[a] for r in rows])
        layers.append({"key": key, "label": label,
                       "mean": _r(d.mean()), "mean_abs": _r(np.abs(d).mean())})

    known = [r for r in rows if r["known_author"]]

    def _med(xs):
        return _r(float(np.median(xs)), 2) if xs else None

    return {
        "n_measured": len(rows),
        "n_cached": n_cached,
        "n_predictions": len(targets),
        "share_online": _r(share_online),
        "share_taste": _r(share_taste),
        "corr_online_final": _r(float(np.corrcoef(online, final)[0, 1]))
        if np.std(online) > 0 and np.std(final) > 0 else None,
        "sd_online": _r(float(np.std(online, ddof=1))),
        "sd_final": _r(float(np.std(final, ddof=1))),
        "taste_mean": _r(float(taste.mean())),
        "taste_mean_abs": _r(float(np.abs(taste).mean())),
        "layers": layers,
        "n_known_author": len(known),
        "author_layer_known_mean_abs": _r(float(np.mean(
            [abs(r["author"] - r["genre"]) for r in known]))) if known else None,
        "passthrough": {
            "bump": BUMP,
            "known_author": _med(pt[True]), "n_known_author": len(pt[True]),
            "new_author": _med(pt[False]), "n_new_author": len(pt[False]),
        },
    }
