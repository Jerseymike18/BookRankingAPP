"""
research_predict.py
===================
App-facing glue for the VALIDATED unfamiliar-book research path on the Predict
page. It WIRES TOGETHER the reference implementation in reresearch_and_measure.py
— it does NOT change the prediction math or the DB schema.

The validated method (leave-one-out vs your real component scores, component MAE
0.837 vs the old thin-prompt 1.05) has two parts that STACK:

  1. A RICHER research prompt with detailed component definitions + anchors
     (reresearch_and_measure.rich_prompt / RICH_DEFS / ANCHORS). Returns 14
     fine-grained component scores (decimals, not .0/.5) plus a confidence flag.
  2. An AUTHOR+GENRE hierarchical correction mapping the LLM's scores onto your
     scale (reresearch_and_measure.correct_book, method "author_genre"): genre
     regression where the data supports it with a deviation fallback when thin,
     blended with an author-level deviation, K_GENRE=6 / K_AUTHOR=0.5 shrinkage
     (+ a 0.5 genre slope-lift that de-compresses the fitted regression).

The CORRECTED components are what get displayed and stored. The WA is rolled up
from the corrected components via the SAME category-average math db_loader uses
for your rated books, so a researched book is internally consistent with them.

Operations the website needs:
  research_book(...)       one cached richer-prompt API call -> 14 scores + conf.
  correct_and_predict(...) apply the author+genre correction, roll up to a WA,
                           and report how well-grounded the correction was.
  list_series(...)         one API call -> the books of a named series in order.

CACHING: uses llm_scores_richer.json — the richer-prompt cache that already holds
your rated books (the LLM side of the correction training data). A book is never
re-researched; books you predict are added to it.
"""

import prediction_trace as timing
import os
import re
import json
import tempfile
import threading

import numpy as np
import pandas as pd

import anthropic
import db_loader
import research_layer as rl
import reresearch_and_measure as rm

CACHE = rm.RICH_CACHE        # "llm_scores_richer.json"
LIVE = rm.LIVE               # canonical 14 components, reference order
DISCOVER_MODEL = "claude-sonnet-4-6"  # candidate generation only; research uses rm.MODEL (Opus)
DISCOVER_MAX = 15            # runaway guard when the candidate count is LLM-inferred

WELL_SAMPLED_GENRE = 5       # genre below this is flagged as lower-reliability grounding
BLEND = 0.2                  # correlation-smoothing weight (validated winning variant)
COLD_START_MIN_POOL = 25     # min word-counted books before the cold-start term is fit
# Anthropic client retry budget (default is 2). The client auto-retries 429/529 and
# 5xx with exponential backoff, honoring Retry-After; a higher budget absorbs the
# extra rate-limit pressure from concurrent grounded refines (see the frontend's
# REFINE_CONCURRENCY) so a transient 429 retries through instead of failing.
LLM_MAX_RETRIES = 4


# ---------------------------------------------------------------------------
# Richer-prompt cache (shared with reresearch_and_measure.py)
# ---------------------------------------------------------------------------
class ResearchCache(dict):
    """Keep the read snapshot so a stale writer only merges its own changes."""

    def __init__(self, entries):
        super().__init__(entries)
        self.original = self.snapshot()

    def snapshot(self):
        return {k: {**v, "scores": v["scores"].copy()}
                if isinstance(v, dict) and isinstance(v.get("scores"), dict)
                else v.copy() if isinstance(v, dict) else v for k, v in self.items()}


def _read_entries(path):
    try:
        with open(path) as f:
            return json.load(f)
    except FileNotFoundError:
        return {}


@timing.timed
def load_cache(path=CACHE):
    return ResearchCache(_read_entries(path))


_CACHE_LOCK = threading.Lock()


@timing.timed
def save_cache(cache, path=CACHE):
    """Merge changed titles under a process and thread lock before atomic replace."""
    import fcntl
    original = getattr(cache, "original", {})
    if cache == original:
        return
    d = os.path.dirname(os.path.abspath(path))
    # Lock a stable inode, since the cache file itself is replaced.
    with _CACHE_LOCK, open(os.path.join(d, ".research-cache.lock"), "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        merged = _read_entries(path)
        dirty = False
        for key, value in cache.items():
            if value == original.get(key) or value == merged.get(key):
                continue
            # Parallel research can finish for two authors of the same title.
            # Keep the file alias stable. The other author has a durable entry.
            if author_mismatch(rl.cache_lookup(merged, key), value.get("author")):
                continue
            prior = original.get(key)
            # A late word estimate must never replace a concurrent refresh.
            if (prior and prior.get("words") is None and value.get("words") is not None
                    and dict(prior, words=value["words"]) == value and key in merged):
                if merged[key].get("words") is not None:
                    continue
                value = dict(merged[key], words=value["words"])
            merged[key] = value
            dirty = True
        if not dirty:
            return
        fd, tmp = tempfile.mkstemp(dir=d, prefix=".cache-", suffix=".tmp")
        try:
            with os.fdopen(fd, "w") as f:
                json.dump(merged, f, indent=2)
            os.replace(tmp, path)
            if isinstance(cache, ResearchCache):
                cache.original = cache.snapshot()
        finally:
            if os.path.exists(tmp):
                os.remove(tmp)


def get_client(key_path="apikey.txt"):
    """Anthropic client for the richer-prompt researcher (raises if key missing)."""
    return anthropic.Anthropic(api_key=rl.load_key(key_path), max_retries=LLM_MAX_RETRIES, **timing.client_options())


# ---------------------------------------------------------------------------
# Durable research cache (DB-backed; see db_write.research_cache)
# ---------------------------------------------------------------------------
# The title-keyed JSON caches are the warm SEED, but their runtime writes are
# EPHEMERAL on Railway (container FS, lost per deploy). These best-effort wrappers
# persist runtime research to the global research_cache table and read it back on a
# file-cache MISS, so a book researched once survives redeploys/instances without a
# repeat ~38-110s web_search. Best-effort BY DESIGN: any DB error is swallowed (the
# prediction still succeeds from the in-memory/file cache). The key is normalized
# (matches rl.cache_lookup) so case/whitespace variants share one durable row.
def db_cache_get(cache_name, title):
    """Durable-store lookup for a title; None on miss or any DB error."""
    try:
        import db_write
        return db_write.get_research_cache(cache_name, rl.normalize_title(title))
    except Exception:
        return None


def db_cache_put(cache_name, title, entry):
    """Persist one research entry to the durable store; silent on any DB error."""
    try:
        import db_write
        db_write.put_research_cache(cache_name, rl.normalize_title(title), entry)
    except Exception:
        pass


def _normalize_keywords(raw):
    """Coerce a model's keyword output into the EXACT comma-separated, lowercase
    string format the existing 447 entries use (so the Read Queue keyword filter,
    which does a case-insensitive substring match, keeps working). Accepts either
    a list or an already-joined string."""
    if raw is None:
        return ""
    if isinstance(raw, (list, tuple)):
        parts = [str(t) for t in raw]
    else:
        parts = str(raw).split(",")
    tags = [t.strip().lower() for t in parts if t and t.strip()]
    return ", ".join(tags)


# Appended to the validated richer prompt so the SAME single API call that scores
# the 14 components (+ confidence) also returns a blurb and keywords. The format
# instructions mirror the existing 447 entries so generated rows sit naturally
# alongside them.
_BLURB_KW_INSTRUCTIONS = """

ALSO include these two keys in the SAME JSON object:
  "blurb": one to two sentences capturing what makes THIS book distinctive — its
    hook, tone, and what kind of reader it suits. Concise and specific, not
    generic marketing copy. Example: "The series opener that defined modern
    grimdark political fantasy — seven POVs and a willingness to kill anyone."
  "keywords": a comma-separated string of about 7-10 lowercase descriptive tags
    mixing genre, tone, structure, and vibe. Examples:
    "epic fantasy, political, multi-POV, grimdark, scheming, medieval, morally-grey"
    "heist, dark humor, sharp prose, road journey, roguish, secondary world, voice-driven"
"""


def _coerce_words(raw):
    """Coerce the model's word-count estimate into a positive int (or None).
    Tolerates '150,000', '150000', '150k', '~150000' and plain numbers."""
    if raw is None:
        return None
    if isinstance(raw, (int, float)):
        return int(raw) if raw > 0 else None
    s = str(raw).strip().lower().replace(",", "").replace("~", "")
    mult = 1
    if s.endswith("k"):
        mult, s = 1000, s[:-1]
    m = re.search(r"\d+(\.\d+)?", s)
    if not m:
        return None
    val = float(m.group()) * mult
    return int(val) if val > 0 else None


@timing.timed
def research_rich_plus(client, title, author, genre, allowed_genres=None):
    """One richer-prompt API call that returns the 14 components, a confidence
    flag, a blurb, keywords, and (Part D) a genre + estimated word count.
    Returns (scores, conf, blurb, keywords, det_genre, words).

    Reuses the validated rich prompt (reresearch_and_measure.rich_prompt) — the
    component scoring is unchanged. When `genre` is None and `allowed_genres` is
    given, the SAME call also picks the book's genre from that list (so the genre
    always matches your schema, never a variant); when a genre is supplied, it is
    used as-is and only the word-count estimate is requested. The word count is
    always an ESTIMATE (the caller shows it as an editable field)."""
    detect_genre = genre is None
    base_genre = genre if genre else "to be determined by you"
    prompt = rm.rich_prompt(title, author, base_genre) + _BLURB_KW_INSTRUCTIONS

    extra = ""
    if detect_genre and allowed_genres:
        glist = ", ".join(sorted(allowed_genres))
        extra += ('\n  "genre": the single best-fitting genre for THIS book, '
                  'chosen EXACTLY from this list (copy the spelling exactly — '
                  'never invent or alter a variant):\n    ' + glist)
    extra += ('\n  "words": your best ESTIMATE of the book\'s total word count as '
              'a single integer (e.g. 150000). This is only an estimate; the user '
              'can edit it.')
    prompt += extra

    msg = client.messages.create(
        model=rm.MODEL, max_tokens=800,
        messages=[{"role": "user", "content": prompt}])
    text = msg.content[0].text.strip()
    data = rl._extract_json(text)
    conf = data.pop("confidence", "unknown")
    blurb = (data.pop("blurb", "") or "").strip()
    keywords = _normalize_keywords(data.pop("keywords", ""))
    det_genre = (str(data.pop("genre", "") or "").strip() or None)
    # Guard the schema constraint: only accept a detected genre that is actually
    # in your list; otherwise leave it None so the caller can fall back.
    if det_genre and allowed_genres and det_genre not in set(allowed_genres):
        det_genre = None
    words = _coerce_words(data.pop("words", None))
    scores = {c: float(data[c]) for c in LIVE if c in data}
    return scores, conf, blurb, keywords, det_genre, words


@timing.timed
def estimate_word_count(client, title, author, genre=None, model=rm.MODEL):
    """Small standalone call estimating ONLY a book's total word count. Used to
    lazily backfill cache entries written before research_rich_plus began returning
    'words' (old batch-reference rows store just scores/conf), so a cache-served book
    still gets a word count for the cold-start word-count term. Best-effort: returns
    a positive int, or None on any failure / unparseable result so the caller
    degrades to no word count (the cold-start term stays off for that book, as before)."""
    gpart = f" (genre: {genre})" if genre else ""
    prompt = (f'Estimate the total word count of the book "{title}" by {author}{gpart}. '
              f'Respond with ONLY a JSON object, no prose:\n'
              f'{{"words": <your best integer estimate of the total word count, e.g. 150000>}}')
    try:
        msg = client.messages.create(
            model=model, max_tokens=100,
            messages=[{"role": "user", "content": prompt}])
        return _coerce_words(rl._extract_json(msg.content[0].text.strip()).get("words"))
    except Exception:
        return None


class AuthorConflict(ValueError):
    """A title-only cache cannot represent a second known work safely."""


def author_mismatch(entry, author):
    return bool(entry and entry.get("author") and author and
                rl.normalize_title(entry["author"]) != rl.normalize_title(author))


def work_entry(cache_name, title, author, entry, *, durable=False):
    """Resolve an attributed collision without warming the wrong title alias."""
    if not author_mismatch(entry, author):
        return entry
    alternate = db_cache_get(rl.author_cache_name(cache_name, author), title)
    if alternate and alternate.get("author") and not author_mismatch(alternate, author):
        return alternate
    # The file and the first durable writer need not be the same process.
    primary = None if durable else db_cache_get(cache_name, title)
    if primary and primary.get("author") and not author_mismatch(primary, author):
        return primary
    check_author(entry, author)


def lookup_work(cache, cache_name, title, author):
    """Return a matching entry and its source. Never warm a conflicting file alias."""
    entry = rl.cache_lookup(cache, title)
    if entry is not None:
        match = work_entry(cache_name, title, author, entry)
        return match, "file" if match is entry else "database"
    primary = db_cache_get(cache_name, title)
    match = work_entry(cache_name, title, author, primary, durable=True)
    if match is not None and match is primary:
        cache[title] = match
    return match, "database"


def check_author(entry, author):
    if author_mismatch(entry, author):
        raise AuthorConflict("Cached title belongs to another author. Please include the full title or subtitle.")


def _entry_words(entry, title, author, genre, client, client_factory=None):
    """Return a cache entry's word count, lazily backfilling it when a pre-'words'
    entry is served (old rows carry only scores/conf, so `words` is absent → None,
    which silently disables the cold-start word-count term for that book). Order:
    (1) the entry's own words; (2) else a prior backfill from the durable store — the
    committed file cache reloads pre-'words' rows as None on every deploy, so without
    this the estimate would re-run each deploy; (3) else estimate once and persist it
    (file, via the caller's save_cache mutating `entry`; and durable, so it survives
    redeploys). Returns None (unchanged behavior) when there is no durable count, no
    client, or the estimate fails — the cold-start term simply stays off for that book."""
    w = entry.get("words")
    if w is not None:
        return w
    dur = db_cache_get(CACHE, title)                    # cheap read; only when words missing
    dur = work_entry(CACHE, title, author, dur)
    if dur is not None and dur.get("words") is not None:
        timing.emit("words_database")
        entry["words"] = dur["words"]
        return dur["words"]
    if client is None and client_factory:
        try:
            client = client_factory()
        except FileNotFoundError:
            return None
    if client is None:
        return None
    w = estimate_word_count(client, title, author, entry.get("genre") or genre)
    if w is not None:
        entry["words"] = w
        db_cache_put(CACHE, title, entry)              # persist so it's estimated once, ever
    return w


@timing.timed
def research_book(title, author, genre, client, cache, allowed_genres=None,
                  force=False, client_factory=None):
    """Return (scores, conf, blurb, keywords, det_genre, words, from_cache). On a
    miss, researches with the RICHER prompt (extended to also yield a blurb,
    keywords, a schema-valid genre, and an estimated word count in the same call)
    and adds it to `cache` in place so the book is never re-researched. Cache
    entries written by the batch reference script may predate the blurb/keywords/
    genre/words fields, so those default to empty/None.

    `force=True` is the explicit no-cache refresh: skip BOTH cache layers (file
    + durable), re-research, and overwrite this one entry in both. This is a
    targeted replace, never a purge — the standing rule that cache entries are
    never auto-invalidated (e.g. on a model switch) is untouched; only a caller
    explicitly asking for a fresh look pays for one."""
    e, source = lookup_work(cache, CACHE, title, author)
    if not force and e is not None:
        timing.emit("cache", source=source)
        return (e["scores"], e.get("conf", "?"),
                e.get("blurb", ""), e.get("keywords", ""),
                e.get("genre") or genre,
                _entry_words(e, title, author, genre, client, client_factory), True)
    timing.emit("cache", source="forced" if force else "miss")
    if client is None and client_factory:
        client = client_factory()
    scores, conf, blurb, keywords, det_genre, words = research_rich_plus(
        client, title, author, genre, allowed_genres)
    entry = {"author": author, "scores": scores, "conf": conf, "blurb": blurb, "keywords": keywords,
             "genre": det_genre or genre, "words": words}
    if e is None or rl.cache_lookup(cache, title) is e:
        cache[title] = entry
    db_cache_put(CACHE, title, entry)
    return scores, conf, blurb, keywords, det_genre or genre, words, False


@timing.timed
def generate_blurb_keywords(title, author, genre, client, model=rm.MODEL):
    """Small standalone call that produces ONLY a blurb + keywords, for
    recommendations added without going through research. Returns (blurb,
    keywords); for obscure books the model may return a thin/empty result —
    that's acceptable, the caller handles it gracefully."""
    prompt = f'''Write a blurb and keywords for the book "{title}" by {author} (genre: {genre}).

"blurb": one to two sentences capturing what makes THIS book distinctive — its
hook, tone, and what kind of reader it suits. Concise and specific, not generic
marketing copy. Example: "The series opener that defined modern grimdark
political fantasy — seven POVs and a willingness to kill anyone."
"keywords": a comma-separated string of about 7-10 lowercase descriptive tags
mixing genre, tone, structure, and vibe. Example:
"epic fantasy, political, multi-POV, grimdark, scheming, medieval, morally-grey"

If this book is obscure and you are uncertain, give your best brief guess rather
than refusing. Respond with ONLY a JSON object — no prose, no markdown:
{{"blurb": "...", "keywords": "..."}}'''
    msg = client.messages.create(
        model=model, max_tokens=400,
        messages=[{"role": "user", "content": prompt}])
    text = msg.content[0].text.strip()
    data = rl._extract_json(text)
    blurb = (data.get("blurb", "") or "").strip()
    keywords = _normalize_keywords(data.get("keywords", ""))
    return blurb, keywords


# Closest shelf analog — MEASURED, not chosen by the model. The analog is the
# rated book whose 14 stored component scores sit nearest the predicted ones:
# mean absolute difference over the components BOTH books have scored (a stored
# 0 = "not scored", e.g. masked worldbuilding, so it is skipped rather than
# compared). Presentation only — it reads stored scores and computes no WA.
ANALOG_MIN_SHARED = 8   # need at least this many co-scored components to compare


def closest_shelf_analogs(pred_scores, books_df, k=2, exclude_title=None,
                          genre=None):
    """Return up to `k` nearest rated books as dicts {title, author, genre,
    distance, shared, higher, lower}: `distance` is the mean |Δ| over co-scored
    components, `higher`/`lower` the two components where the predicted book
    sits most above / below that analog (to ground the blurb's "though" clause).

    Same genre first (owner's choice, 2026-11-12): when `genre` is given, rated
    books in that genre fill the slots in distance order before any other genre
    is considered, so a book is compared with its own kind; other genres only
    fill slots the genre can't. Returns [] when nothing comparable exists."""
    comps = [c for c in LIVE
             if (pred_scores.get(c) or 0) > 0 and c in books_df.columns]
    ex = (exclude_title or "").strip().lower()
    out = []
    for _, r in books_df.iterrows():
        if ex and str(r["Book"]).strip().lower() == ex:
            continue
        diffs = {}
        for c in comps:
            v = r[c]
            if v is None or v != v or float(v) <= 0:   # None / NaN / not scored
                continue
            diffs[c] = float(pred_scores[c]) - float(v)
        if len(diffs) < ANALOG_MIN_SHARED:
            continue
        dist = sum(abs(d) for d in diffs.values()) / len(diffs)
        ranked = sorted(diffs.items(), key=lambda t: t[1])
        out.append({"title": str(r["Book"]), "author": str(r["Author"]),
                    "genre": str(r["Genre"]), "distance": dist,
                    "shared": len(diffs),
                    "higher": [c for c, d in reversed(ranked[-2:]) if d > 0],
                    "lower": [c for c, d in ranked[:2] if d < 0]})
    g = (genre or "").strip()
    out.sort(key=lambda a: (bool(g) and a["genre"] != g, a["distance"], a["title"]))
    return out[:k]


# The house blurb structure, shown to the model verbatim as the reference example
# (owner-chosen 2026-11-12; the "Core Drivers" clause was dropped the same day —
# it named the same two components for every book in a genre).
HOUSE_BLURB_EXAMPLE = (
    "Cuttlefish's mega-serial fuses Lovecraftian cosmic horror with a Victorian-era "
    "setting and one of the most lauded magic systems in modern fantasy — the "
    "Sequence/Pathway ladder — driving a mystery-laced Plot and famously-earned "
    "Ending. Closest shelf analog is The Picture of "
    "Dorian Gray crossed with Erikson-tier worldbuilding density, though LotM's "
    "strength is structural ingenuity rather than literary depth. Confidence caveat: "
    "Prose is the highest-risk component — this is translated Chinese web fiction, "
    "and the Gothic aesthetic carries structural weight that may limit the overall "
    "appeal regardless of how brilliant the plotting is."
)


@timing.timed
def generate_rich_blurb(client, title, author, genre, corrected_scores, wa, ci,
                        n_genre, n_author, read_books, model=rm.MODEL,
                        analogs=None):
    """Produce a rich, opinionated recommendation blurb in the calibrated house
    style, used for predicted books that will be saved to recommendations.

    The house style (3 sentences, plain prose — no markdown), per
    HOUSE_BLURB_EXAMPLE:
      1. "<Author>'s <form> fuses <A> with <B> ... driving <C> and <D>." —
         positioning + hook: what the book is and what it delivers best.
      2. "Closest shelf analog is <Book> crossed with <Book / shelf quality>,
         though <title>'s strength is <X> rather than <Y>." — when `analogs`
         (closest_shelf_analogs) is given, Book A and Book B ARE those measured
         nearest books; otherwise the model picks from read_books.
      3. "Confidence caveat: <Component> is the highest-risk component — <why>."

    read_books is a list of (title, author, genre) tuples — the reader's rated
    library, the ONLY allowed source for analogs. corrected_scores is the 14
    predicted components; wa/ci frame the confidence. Never raises — returns ""
    on failure so the caller can fall back to the plain research blurb."""
    # "Depth"/"Depth2" are ambiguous to a model (and "Depth2" leaks into prose);
    # name them by category everywhere the prompt shows a component.
    _label = {"Depth": "Character Depth", "Depth2": "Worldbuilding Depth"}
    score_lines = "\n".join(f"  {_label.get(c, c)}: {corrected_scores[c]:.1f}"
                            for c in LIVE if c in corrected_scores)
    # Compact library list for analog selection (title — author, genre).
    lib_lines = "\n".join(f"  {t} — {a} ({g})" for (t, a, g) in read_books)
    half = (ci[1] - wa) if ci and ci[1] is not None else 0.5
    s1_rule = '''1. "<Author>'s <form, e.g. mega-serial / debut / series closer / doorstopper>
   fuses <element> with <element> ... driving <what this book does best> and
   <its second strength>." Name what the book IS, its signature hook, and the two
   things it most distinctively delivers — specific to THIS book, not generic
   praise for its genre.'''

    if analogs:
        def _fmt(a):
            hi = ", ".join(_label.get(c, c) for c in a["higher"]) or "nothing notable"
            lo = ", ".join(_label.get(c, c) for c in a["lower"]) or "nothing notable"
            return (f'"{a["title"]}" by {a["author"]} ({a["genre"]}) — the predicted '
                    f'book scores higher on {hi}; lower on {lo}')
        lines = [f"  Book A (closest): {_fmt(analogs[0])}"]
        if len(analogs) > 1:
            lines.append(f"  Book B (second closest): {_fmt(analogs[1])}")
        analog_block = ("MEASURED CLOSEST SHELF ANALOGS — the rated books whose component "
                        "scores are nearest this prediction. You MUST use exactly these in "
                        "sentence 2 (Book A first, then Book B), and ground the \"though\" "
                        "clause in the score differences listed:\n" + "\n".join(lines))
        analog_rule = ('Book A and Book B are the measured analogs given above — use those '
                       'exact titles, in that order; do not substitute other books.')
    else:
        analog_block = ""
        analog_rule = ("Book A (and Book B or the author named) MUST come from the "
                       "reader's library above.")

    prompt = f'''You write calibrated, opinionated book-recommendation blurbs for ONE reader,
in a precise house style. Write the blurb for a predicted (not-yet-read) book.

BOOK: "{title}" by {author} (genre: {genre})

PREDICTED COMPONENT SCORES (0-10, this reader's calibrated taste model):
{score_lines}

Predicted Weighted Average: {wa:.2f}  (≈80% interval ±{half:.2f})
Grounding: {n_author} book(s) by this author and {n_genre} in this genre are
already in the reader's library, so confidence is {"high" if (n_author + n_genre) >= 4 else "modest"}.

{analog_block}

THE READER'S RATED LIBRARY (the ONLY books you may cite as analogs — never
invent titles or cite books not on this list):
{lib_lines}

Write ONE blurb of exactly three sentences, plain prose (no markdown, no line
breaks), matching the structure, voice and length of this reference blurb:

"{HOUSE_BLURB_EXAMPLE}"

The three sentences:
{s1_rule}
2. "Closest shelf analog is <Book A> crossed with <Book B, or a shelf author's
   signature quality such as 'Erikson-tier worldbuilding density'>, though
   <title or short form>'s strength is <X> rather than <Y>." {analog_rule}
3. "Confidence caveat: <Component> is the highest-risk component — <one
   specific, content-based reason>." Pick the single component you are least
   certain about; use the component's exact name.

COMPONENT NAMES: whenever the blurb refers to one of the reader's 14 scored
components, write its exact capitalized name so it reads as a reference to that
component: Plot, Entertainment, Action, Ending, Character Depth, Emotional
Impact, Motivations, Prose, Voice, Insights, Thought-Provokingness,
Worldbuilding Depth, Integration, Originality (e.g. "a mystery-laced Plot",
"thin Worldbuilding Depth", "rather than Action"). Prefer naming the component
itself over a synonym ("Character Depth", not "psychological depth") when that is
what you mean. Leave ordinary words lowercase when they are not about a component.

Describe the book QUALITATIVELY: state NO numbers from the model — no weighted
average, no component scores, no ranges, no numeric rank, and no position in the
reader's library ("Nth of M", "ranks 41st", "out of 129"). Those are shown as live,
always-current fields elsewhere; a number frozen into the blurb goes stale as the
library grows and must never reflect another reader's library.

Respond with ONLY a JSON object — no prose, no markdown:
{{"blurb": "..."}}'''
    try:
        msg = client.messages.create(
            model=model, max_tokens=600,
            messages=[{"role": "user", "content": prompt}])
        data = rl._extract_json(msg.content[0].text.strip())
        return (data.get("blurb", "") or "").strip()
    except Exception:
        return ""


# ---------------------------------------------------------------------------
# Worldbuilding mask — a genre with no worldbuilding gets no worldbuilding score
# ---------------------------------------------------------------------------
# Worldbuilding is optional (CLAUDE.md's scoring model): a genre whose
# Worldbuilding CATEGORY weight is 0 has no worldbuilding to score, and the rated
# library says so — every read book in Classical Drama / Classical Epic / Gothic
# Fiction / Literary Fiction / Russian Literature (and the other WB-zero genres)
# stores 0.0 in all three WB components. The LLM, however, scores all 14
# components for every book, so the research path used to emit a confident
# Depth2/Integration/Originality for a Literary Fiction novel that has none —
# displayed on the Predict card and PERSISTED to `recommendations`, where it
# later showed up as a ~8-point "miss" against an actual of 0.
#
# So the same mask genre_affinity.py applies on the READ side is applied here on
# the PREDICT side. Two deliberate differences from that one:
#
#   * It masks to the 0.0 "no worldbuilding" SENTINEL, not to None.  0.0 is the
#     convention the `books` table already stores and that db_write accepts, so a
#     prediction and its eventual actual agree exactly (delta 0 instead of ~8).
#     genre_affinity uses None because it is building a z-profile of actuals,
#     where "no data" and "scored zero" must stay distinguishable. Here NULL
#     already means something else in `recommendations`: a book saved with no
#     prediction at all (a series bulk-add).
#   * It keys off the EFFECTIVE per-tenant weights handed to the predictor, so a
#     reader who gives Literary Fiction a worldbuilding weight on /weights gets
#     worldbuilding predicted for it. The mask follows the reader's schema, not a
#     hardcoded genre list.
#
# WA IS BYTE-IDENTICAL. The mask fires only when the genre's Worldbuilding
# category weight is 0, and the WA roll-up multiplies that whole category by that
# weight — so the masked components contribute 0 to WA either way, whatever their
# values were. Nothing about the correction math changes: the mask is applied to
# its OUTPUT, after the correction and the 0-10 clamp, so the correlation
# smoothing and the author+genre ladder still see the full 14-vector they were
# calibrated on. (Masking before them would change the other 11 components, and
# with them the WA.)
WB_COMPONENTS = ("Depth2", "Integration", "Originality")


def worldbuilding_applies(genre, gw):
    """True when `genre` carries a non-zero Worldbuilding category weight in the
    effective weights `gw` (per-tenant overrides already overlaid). An unknown
    genre, a missing key, or a non-numeric weight all mean "no worldbuilding" —
    the same fail-closed reading the WA roll-up gives them."""
    try:
        return float((gw.get(genre) or {}).get("Worldbuilding") or 0.0) > 0.0
    except (TypeError, ValueError, AttributeError):
        return False


def mask_worldbuilding(scores, genre, gw):
    """Return `scores` with the three Worldbuilding components set to the 0.0
    "not scored" sentinel when `genre` has no Worldbuilding weight; the input
    dict unchanged otherwise. Never mutates its argument."""
    if worldbuilding_applies(genre, gw):
        return scores
    out = dict(scores)
    for c in WB_COMPONENTS:
        if c in out:
            out[c] = 0.0
    return out


# ---------------------------------------------------------------------------
# WA roll-up from components — identical to db_loader (rated books) and to
# app.load_recommendations (the mood queue), so a researched book's WA is
# computed the same way as everything else.
# ---------------------------------------------------------------------------
def _wa_from_components(scores, genre, gw, gcw):
    wa = 0.0
    for cat in db_loader.CATEGORY_OF_INTEREST:
        wcat = db_loader._weighted_cat_avg(scores, genre, cat, gcw)
        wa += wcat * (gw.get(genre, {}).get(cat, 0) or 0)
    return wa


def _weighted_components(scores, genre, gw, gcw):
    """The components that carry weight in this genre's WA: a category weight > 0
    AND a within-category weight > 0, with a usable value. Only these can move WA."""
    out = []
    for cat in db_loader.CATEGORY_OF_INTEREST:
        if not (gw.get(genre, {}).get(cat, 0) or 0) > 0:
            continue
        for comp, w in (gcw.get(genre, {}).get(cat, {}) or {}).items():
            v = scores.get(comp)
            if (w or 0) > 0 and v is not None and not (isinstance(v, float) and np.isnan(v)):
                out.append(comp)
    return out


def fold_into_components(scores, genre, gw, gcw, target_wa, tol=1e-9):
    """Move a WA-level adjustment INTO the component scores: shift every WA-weighted
    component by one common amount d (each clamped to the 0–10 component domain) so
    the components roll up to `target_wa`. Returns a new dict; components that carry
    no weight (a masked worldbuilding category) are left exactly as they were.

    A common shift keeps the book's shape — its strongest and weakest components stay
    where they were relative to each other — because the adjustment it carries (book
    length, favourite authors / genres) is a whole-book signal, not a per-category
    one. When a component hits 0 or 10 the others take up the rest (the roll-up is
    monotone in d, solved by bisection). A target beyond what the clamp allows lands
    on the nearest reachable WA."""
    comps = _weighted_components(scores, genre, gw, gcw)
    if not comps:
        return dict(scores)

    def shifted(d):
        out = dict(scores)
        for c in comps:
            out[c] = min(10.0, max(0.0, float(scores[c]) + d))
        return out

    lo, hi = -10.0, 10.0
    if _wa_from_components(shifted(lo), genre, gw, gcw) >= target_wa:
        return shifted(lo)
    if _wa_from_components(shifted(hi), genre, gw, gcw) <= target_wa:
        return shifted(hi)
    for _ in range(200):
        mid = (lo + hi) / 2.0
        if _wa_from_components(shifted(mid), genre, gw, gcw) < target_wa:
            lo = mid
        else:
            hi = mid
        if hi - lo < tol:
            break
    return shifted((lo + hi) / 2.0)


# ---------------------------------------------------------------------------
# Correlation smoothing — a validated PREPROCESSING step that runs BEFORE the
# author+genre correction. It exploits the strong intercorrelation among your
# component scores: each component is predicted from the LLM scores of the OTHER
# 13 (a regression learned on your rated books), and the raw value is nudged 20%
# toward that implied value. Leave-one-out validated: component MAE 0.837 ->
# ~0.827. Reference implementation: correlation_verify.corr_models / main.
# The models are stable, so they're built ONCE at load (see app.get_corr_models)
# rather than refit per prediction.
# ---------------------------------------------------------------------------
@timing.timed
def build_corr_models(books, cache, pairs=None):
    """Fit your_score_c ~ LLM(other 13 components) on the rated-book pairs.
    Returns {component: (others, coef)}. Reference: correlation_verify.corr_models.
    Trained on ALL rated books (stable), so build once at load.

    `pairs` (optional): a precomputed rm.build_pairs(books, cache) frame for the
    SAME (books, cache) — passed by callers that predict many books per run so the
    pairs table is built once, not per call. Read-only here; identical output."""
    train = rm.build_pairs(books, cache) if pairs is None else pairs
    models = {}
    for c in LIVE:
        others = [o for o in LIVE if o != c]
        X = np.column_stack(
            [np.ones(len(train))] + [train["llm_" + o].values for o in others])
        coef, *_ = np.linalg.lstsq(X, train["you_" + c].values, rcond=None)
        models[c] = (others, coef)
    return models


def smooth_components(scores, models, blend=BLEND):
    """Correlation-smooth raw LLM components: for each component predict its value
    from the OTHER 13 raw LLM scores and blend toward it
    (smoothed = blend*implied + (1-blend)*raw). Returns a new dict; the implied
    value for every component is computed from the ORIGINAL raw vector, exactly as
    the reference (correlation_verify.main). If any component is missing the input
    is returned unchanged (smoothing needs the full vector)."""
    if models is None or not all(o in scores for o in LIVE):
        return dict(scores)
    smoothed = {}
    for c in LIVE:
        others, coef = models[c]
        x = np.array([1.0] + [float(scores[o]) for o in others])
        implied = float(x @ coef)
        smoothed[c] = blend * implied + (1 - blend) * float(scores[c])
    return smoothed


@timing.timed
def correct_and_predict(title, author, genre, scores, conf, resid_sd,
                        books, gw, gcw, cache, blurb="", keywords="",
                        corr_models=None, words=None, series_number=None,
                        cold_term=None, rank_pool=None, pairs=None):
    """
    Apply the validated AUTHOR+GENRE hierarchical correction (reference:
    reresearch_and_measure.correct_book, method "author_genre") to the researched
    components, then roll the CORRECTED components up to a WA.

    Correction training data: your rated books (real component scores from the DB)
    paired with their richer-prompt LLM scores (the cache). The target book is
    appended as a row and corrected by training on all the rated rows — i.e. the
    exact reference logic, applied out-of-sample to this book.

    Returns a display dict; `scores` in it are the corrected components that get
    displayed and stored.

    Pipeline: research -> correlation-smooth (when corr_models given) -> author+
    genre correct -> worldbuilding mask. The smoothing is a validated
    preprocessing step that runs on the raw LLM scores BEFORE the unchanged
    correction below; the mask runs AFTER it, zeroing the three worldbuilding
    components for a genre whose Worldbuilding weight is 0 (see
    mask_worldbuilding). The mask cannot move WA.

    `rank_pool` (optional): the frame the reader-facing RANK, TOTAL, and grounding
    counts (n_author / n_genre) are measured against — the reader's OWN rated
    library. It is DISTINCT from `books` (the correction pool): a multi-tenant
    cold-start reader borrows the seed's calibrated books for the correction VALUE,
    but must never rank against them, or a fresh account sees "rank #2 of <seed
    corpus>". Defaults to `books`, so single-pool callers (walk-forward,
    test_engine) are byte-identical. With rank_pool given, the cold-start GATE keys
    off it too (the reader has rated no book by this author / in this genre), the
    same rule the read-queue display and re-predict paths use; the cold-start
    adjustment is folded into the returned components (fold_into_components).

    `pairs` (optional, latency only): a precomputed rm.build_pairs(books, cache)
    frame for the SAME (books, cache). Callers that predict many books per run
    (the backend request path, repredict_on_add, the cold-term fit) build the
    pairs table once and pass it down instead of paying the O(library) rebuild
    per book. It is never mutated here (the target-row filter and concat below
    both copy), so sharing one frame across calls is byte-identical to rebuilding.
    """
    # NEW (preprocessing): correlation-smooth the raw LLM scores before correction.
    if corr_models is not None:
        scores = smooth_components(scores, corr_models)

    # Training pairs: your rated books (real) x richer-prompt LLM scores (cache).
    df = rm.build_pairs(books, cache) if pairs is None else pairs
    # Never let the target train on itself (e.g. if you research a rated book).
    df = df[df["Book"] != title].reset_index(drop=True)

    # Correction-pool grounding: how many analogs the CORRECTION trained on. This
    # gates the cold-start term below (the correction is author-blind iff its pool
    # holds no same-author book), so it stays on `books` — the (possibly
    # seed-borrowed) correction pool — and prediction VALUES stay unchanged.
    n_genre = int((df["Genre"] == genre).sum())
    n_author = int((df["Author"] == author).sum())

    # Append THIS book as the target row; only its LLM scores are read by the
    # correction (it trains on the rated rows and is applied to this one).
    newrow = {"Book": title, "Genre": genre, "Author": author}
    for c in LIVE:
        newrow["llm_" + c] = float(scores[c]) if c in scores else np.nan
    df2 = pd.concat([df, pd.DataFrame([newrow])], ignore_index=True)

    # EXACT reference correction, full method.
    corrected = rm.correct_book(df2, len(df2) - 1, "author_genre")
    corrected = {c: float(v) for c, v in corrected.items()}
    # Bound each corrected component to the definitional 0–10 component domain.
    # The additive author+genre correction (rm.correct_book, unchanged) can lift an
    # already-high raw score above 10 — e.g. a 9.6 Ending plus a positive correction —
    # or push a low one below 0. A component is a 0–10 score by definition, and
    # db_write validates 0–10, so an out-of-range value both misrepresents the score
    # AND makes the book un-saveable. Clamp the correction's OUTPUT only (the
    # correction math is untouched), before the WA roll-up so WA is a weighted
    # average of valid components.
    corrected = {c: min(10.0, max(0.0, v)) for c, v in corrected.items()}
    # A genre with no worldbuilding gets no worldbuilding score. See the
    # mask_worldbuilding block above: applied to the correction's OUTPUT (so the
    # correction math is untouched) and BEFORE the roll-up (so the displayed
    # vector, the stored row, and the WA are all rolled up from one vector).
    # WA is unchanged by construction — the mask only fires where the WB category
    # weight is 0, which zeroes that category's contribution regardless.
    corrected = mask_worldbuilding(corrected, genre, gw)

    wa = _wa_from_components(corrected, genre, gw, gcw)
    # Cold-start terminus term (default OFF; see experiments/cold_start_wordcount_spec.md).
    # Each component applies only on its own cold slice, where the correction is blind to
    # that dimension: the word-count slope + author prior when there is no same-author
    # analog, the favorite-genre prior when there is no same-genre analog. With
    # cold_term=None (the default for walk-forward / test_engine) this is byte-identical
    # to prior behavior, so the walk-forward baseline and test_engine hold.
    #
    # The adjustment is FOLDED INTO THE COMPONENTS (fold_into_components): every
    # WA-weighted component moves by one common amount so the components roll up to the
    # adjusted WA. A predicted WA is therefore always the roll-up of the predicted
    # components — never a number added on top of them (owner rule, 2026-11-29).
    #
    # The gate counts are the reader's OWN library when rank_pool is given (the rule the
    # read-queue and re-predict paths use), else the correction pool.
    if cold_term is not None:
        if rank_pool is None:
            g_author, g_genre = n_author, n_genre
        else:
            g_author = int((rank_pool["Author"] == author).sum())
            g_genre = int((rank_pool["Genre"] == genre).sum())
        if g_author == 0 or g_genre == 0 or cold_term.get("own_level"):
            target = apply_cold_start_term(wa, words, series_number, author, genre,
                                           g_author, g_genre, cold_term)
            if abs(target - wa) > 1e-12:
                corrected = fold_into_components(corrected, genre, gw, gcw, target)
                wa = _wa_from_components(corrected, genre, gw, gcw)
    half = 1.645 * resid_sd
    ci = (wa - half, wa + half)

    # Reader-facing rank / total / grounding are scoped to `rank_pool` — the reader's
    # OWN rated library — NOT the correction pool. For a multi-tenant cold-start
    # reader the correction borrows the seed's calibrated books, but their predicted
    # rank and "N books by this author" must reflect only what THEY have read.
    # rank_pool defaults to `books`, so single-pool callers stay byte-identical.
    if rank_pool is None:
        rank_frame = books
        disp_n_genre, disp_n_author = n_genre, n_author
    else:
        rank_frame = rank_pool
        disp_n_genre = int((rank_frame["Genre"] == genre).sum())
        disp_n_author = int((rank_frame["Author"] == author).sum())
    rank = int((rank_frame["WA"] > wa).sum() + 1)
    total = int(len(rank_frame))
    return {
        "title": title, "author": author, "genre": genre,
        "scores": corrected, "wa": wa, "ci": ci, "rank": rank,
        "total": total, "n_genre": disp_n_genre, "n_author": disp_n_author,
        "conf": conf, "blurb": blurb, "keywords": keywords,
    }


# ---------------------------------------------------------------------------
# Word-count cold-start terminus term (default OFF; opt-in via correct_and_predict's
# cold_term=). Reference + validation: experiments/cold_start_wordcount_spec.md and
# experiments/validate_cold_term.py. This is an ADDITIVE post-step on the cold slice
# (n_author == 0); it never touches the read-only core (predict_engine / db_loader /
# views / reresearch_and_measure.correct_book).
# ---------------------------------------------------------------------------
def _cold_features(words, series_number, use_series):
    """Raw (uncentered) feature vector for the cold-start term, or None when the word
    count is missing/invalid (term off for that book). Features: log10(words); and,
    when use_series, [series_number|0, in_series flag] (a standalone book -> 0, 0).
    series_number is caller-supplied metadata (db_loader's frame does not carry it and
    is read-only), so this stays decoupled from any DB read."""
    try:
        w = float(words)
    except (TypeError, ValueError):
        return None
    if not w or w <= 0 or (isinstance(w, float) and np.isnan(w)):
        return None
    feats = [np.log10(w)]
    if use_series:
        try:
            snv = float(series_number)
            in_s = 0.0 if np.isnan(snv) else 1.0
        except (TypeError, ValueError):
            snv, in_s = 0.0, 0.0
        feats += [snv if in_s else 0.0, in_s]
    return feats


def normalize_author(name):
    """Loose author-name key for matching a stated favorite against a book's author
    ('J.R.R. Tolkien' == 'jrr tolkien')."""
    return " ".join(str(name).lower().replace(".", " ").split()) if name else ""


def normalize_genre(name):
    """Loose genre key for matching a stated favorite genre against a book's genre
    (case/space-insensitive). Parentheses are KEPT so 'Science Fiction (Hard)' and
    '(Soft)' stay distinct."""
    return " ".join(str(name).lower().split()) if name else ""


def apply_cold_start_term(wa, words, series_number, author, genre,
                          n_author, n_genre, coefs):
    """Return wa adjusted by the cold-start term, or wa unchanged when the term is off
    (coefs is None). The term carries independent, additive components, each applied only
    on its OWN cold slice — the dimension the author+genre correction is blind to there:

      * a word-count slope (fitted, or a new user's stated preference) — AUTHOR slice;
      * an author prior — {"map": {normalized_author: weight}, "base": offset} — a new
        reader's favorite authors (weight 1.0) and their analogs (discounted); a positive
        offset when the book's author is on the list — AUTHOR slice (n_author == 0);
      * a genre prior — {"map": {normalized_genre: weight}, "base": offset} — the reader's
        per-genre taste offset, applied on the GENRE slice (n_genre == 0), independent of
        the author gate. Two sources fill this slot (see backend _build_genre_prior): the
        stated favorite genres (weight 1.0, positive base), or — once they've imported a
        Goodreads export — shrunken offsets derived from their own star ratings. The latter
        are SIGNED: a genre the reader rates below their own average yields a NEGATIVE
        offset and correctly lowers the prediction. Do not assume adj >= 0 here.

      * an own level — {"offset": WA, "n": books} — how far a reader with a small library
        scores above or below the borrowed calibration, from the few books they have rated
        (own_level). It is about the reader, not the book, so it applies to EVERY book; it
        is absent once their own library calibrates predictions.

    The word-count and author components fade per-author (the moment n_author > 0); the
    genre component fades per-genre (n_genre > 0). The adjusted WA is clamped to [0, 10]."""
    if coefs is None:
        return wa
    adj = float((coefs.get("own_level") or {}).get("offset", 0.0))
    # Word-count slope + author prior — the AUTHOR cold slice, where the correction has no
    # same-author analog to learn book length / this author's taste from.
    if n_author == 0:
        if coefs.get("slopes"):                     # word-count component
            f = _cold_features(words, series_number, coefs.get("use_series", False))
            if f is not None:
                # Never extrapolate past the books the slope was fitted on: a feature
                # outside the fitted range (a 1.4M-word web novel against a library
                # that tops out at 520k) is held at the nearest edge. A term without
                # a recorded range (a new user's stated preference) is unbounded.
                if coefs.get("x_min") is not None and coefs.get("x_max") is not None:
                    f = list(np.clip(np.array(f, dtype=float),
                                     np.array(coefs["x_min"], dtype=float),
                                     np.array(coefs["x_max"], dtype=float)))
                fc = np.array(f) - np.array(coefs["mu"])
                adj += coefs.get("intercept", 0.0) + float(np.dot(coefs["slopes"], fc))
        ap = coefs.get("author_prior")              # author-prior component (new users)
        if ap and author:
            adj += float(ap.get("base", 0.0)) * float(ap.get("map", {}).get(
                normalize_author(author), 0.0))
    # Genre prior — the GENRE cold slice, where the correction has no same-genre analog.
    if n_genre == 0:
        gp = coefs.get("genre_prior")               # genre-prior component (new users)
        if gp and genre:
            adj += float(gp.get("base", 0.0)) * float(gp.get("map", {}).get(
                normalize_genre(genre), 0.0))
    return float(min(max(wa + adj, 0.0), 10.0))


# ── Own level: what a reader's first few ratings say about HOW they score ───────────
# Until a reader has enough books, the correction borrows a larger library, and three to
# five ratings are lost in it (they moved a prediction by 0.00–0.05). What a handful of
# ratings CAN show is whether this reader scores above or below that calibration. Measured
# on simulated readers (docs/engineering-notes.md, "Own level"): after five mixed picks the
# average miss falls from 0.88 to 0.75.
OWN_LEVEL_K = 4.0        # shrinkage: n ratings carry n/(n+K) of their mean residual
OWN_LEVEL_CAP = 1.5      # a few extreme ratings can never swing a prediction further


def own_level(own_books, pool, gw, gcw, cache, corr_models=None, pairs=None,
              remap=lambda s: s):
    """{"offset", "n"}: the shrunken mean of (actual WA − the WA the BORROWED pool alone
    predicts) over a small library's rated books, or None when no rated book has a cached
    research vector. `pool` must not hold the reader's own books' ratings; a title in both
    is left out of its own training by correct_and_predict. `remap` is the reader's rating
    scale, applied to raw scores exactly as the served path does. No API call."""
    residuals = []
    for _, b in own_books.iterrows():
        entry = cache.get(b["Book"])
        scores = entry.get("scores") if isinstance(entry, dict) else None
        if not isinstance(scores, dict) or any(scores.get(c) is None for c in LIVE):
            continue
        raw = remap({c: float(scores[c]) for c in LIVE})
        res = correct_and_predict(b["Book"], b["Author"], b["Genre"], raw, "?", 0.0,
                                  pool, gw, gcw, cache, corr_models=corr_models, pairs=pairs)
        residuals.append(float(b["WA"]) - res["wa"])
    if not residuals:
        return None
    n = len(residuals)
    offset = sum(residuals) / (n + OWN_LEVEL_K)
    return {"offset": max(-OWN_LEVEL_CAP, min(OWN_LEVEL_CAP, offset)), "n": n}


def remove_own_level(own_books, offset):
    """The reader's ratings with their level taken out, for training beside a borrowed
    library: the correction then learns what is particular to an author or genre, and the
    level is added once, at the end. Stored 0 (not scored) stays 0."""
    out = own_books.copy()
    for c in LIVE:
        v = out[c].astype(float)
        out[c] = v.where(~(v > 0), (v - offset).clip(0.1, 10.0))
    return out


def fit_cold_start_term(books, cache, gw, gcw, corr_models=None,
                        min_pool=COLD_START_MIN_POOL, series_map=None):
    """Fit the cold-start term on a pool: OLS of the correction's leave-one-out residual
    (actual_WA - honest_WA) on the centered features from `_cold_features`. When
    `series_map` ({title: series_number}) is given, series features are included.

    correct_and_predict excludes the target row internally, so each per-book call is a
    genuine LOO prediction. Fit on ALL word-counted pool books (applied only on the cold
    slice by the caller). Returns {"intercept","slopes","mu","use_series","n"} or None
    when fewer than `min_pool` usable books (term stays OFF)."""
    use_series = series_map is not None
    # One pairs build for the whole LOO loop (latency only): every per-book
    # correct_and_predict call below filters its own target row out of this same
    # frame, exactly as it would from a per-call rebuild.
    pairs = rm.build_pairs(books, cache)
    X, y = [], []
    for _, b in books.iterrows():
        title = b["Book"]
        entry = cache.get(title)
        scores = entry.get("scores") if isinstance(entry, dict) else None
        if not isinstance(scores, dict) or any(c not in scores for c in LIVE):
            continue
        f = _cold_features(b.get("Words"),
                           (series_map or {}).get(title), use_series)
        if f is None:
            continue
        res = correct_and_predict(title, b["Author"], b["Genre"], dict(scores),
                                  entry.get("conf", "?"), 0.0, books, gw, gcw, cache,
                                  corr_models=corr_models,   # cold_term omitted -> off
                                  pairs=pairs)
        X.append(f)
        y.append(float(b["WA"]) - res["wa"])
    if len(X) < min_pool:
        return None
    X, y = np.array(X, dtype=float), np.array(y, dtype=float)
    mu = X.mean(axis=0)
    A = np.column_stack([np.ones(len(X)), X - mu])
    coef, *_ = np.linalg.lstsq(A, y, rcond=None)
    return {"intercept": float(coef[0]), "slopes": [float(c) for c in coef[1:]],
            "mu": [float(m) for m in mu], "use_series": use_series, "n": len(X),
            # The fitted range, so apply_cold_start_term never extrapolates past it.
            "x_min": [float(v) for v in X.min(axis=0)],
            "x_max": [float(v) for v in X.max(axis=0)]}


def find_author_analogs(favorites, client, per=3, model=DISCOVER_MODEL):
    """Widen a new reader's favorite-author list to stylistically-similar authors, so the
    cold-start author prior covers more unread books (analogs get a discounted offset).
    One cheap LLM call → {favorite: [analog names]}. Best-effort: returns {} on any
    failure so the caller simply falls back to the stated favorites alone."""
    favs = [str(a).strip() for a in (favorites or []) if str(a).strip()][:8]
    if not favs:
        return {}
    prompt = f'''For each author below, list up to {per} DIFFERENT, widely-recognized
authors whose books are stylistically similar — a reader who loves the first would likely
enjoy them. Do NOT repeat any of the input authors.

AUTHORS: {"; ".join(favs)}

Respond with ONLY a JSON object mapping each input author to an array of similar author
names (no prose, no markdown):
{{"Author One": ["Similar A", "Similar B"]}}'''
    try:
        msg = client.messages.create(
            model=model, max_tokens=600,
            messages=[{"role": "user", "content": prompt}])
        data = rl._extract_json(msg.content[0].text.strip())
    except Exception:
        return {}
    out = {}
    for fav in favs:
        sims = data.get(fav) if isinstance(data, dict) else None
        out[fav] = ([str(s).strip() for s in sims if str(s).strip()][:per]
                    if isinstance(sims, list) else [])
    return out


# ---------------------------------------------------------------------------
# Prediction-mechanism metadata (READ-ONLY) — reconstruct, for one prediction,
# the dimensions delta_log now records so residuals can later be grouped by HOW
# a prediction was made, not just by which book. Called by backend._maybe_log_delta
# when a forecast book is finally rated, so the metadata lands on the delta_log
# row alongside predicted-vs-actual.
#
# Faithfulness: every value comes from the SAME persisted inputs and reference
# functions the prediction itself used — build_pairs / correct_book (the exact
# author_genre correction) / _wa_from_components / the engine's resid_sd. No
# engine math is reimplemented and nothing is written. The correction split is
# read straight off correct_book's own ladder: 'raw' (post-smoothing baseline),
# 'genre_reg' (adds the genre layer), 'author_genre' (adds the author layer) —
# so corr_genre + corr_author == corr_wa by construction.
#
# Every field degrades to absent on missing inputs (e.g. a hand-scored book with
# no cached raw LLM scores gets genre/author/words/analog counts/CI but no
# correction split or conf), so partial metadata still logs rather than nothing.
#
# NOTE ON TIMING: this runs when the book is READ, re-deriving against the
# current library. correct_and_predict excludes the target row from its training
# pool (df[df.Book != title]); we replicate that, so counts/corrections match the
# prediction closely. Any residual drift is only from books added between predict
# and read — negligible for resid_sd (global, stable) and small for the n counts.
# ---------------------------------------------------------------------------
def build_prediction_meta(title, author, genre, words, pred_wa, resid_sd,
                          books, gw, gcw, cache, corr_models=None):
    """Return a dict of delta_log mechanism-metadata columns for this prediction.
    Keys map 1:1 to db_write.DELTA_META_COLUMNS; any that cannot be derived are
    omitted. Never raises for a single-field failure — best-effort per field."""
    meta = {"pred_genre": genre, "pred_author": author}
    try:
        meta["pred_words"] = int(words) if words not in (None, "") else None
    except (TypeError, ValueError):
        pass

    # Confidence/CI at prediction time. The half-width is the engine's own
    # 1.645 * resid_sd (identical to correct_and_predict); the centre is pred_wa.
    try:
        half = 1.645 * float(resid_sd)
        meta["ci_low"] = round(float(pred_wa) - half, 4)
        meta["ci_high"] = round(float(pred_wa) + half, 4)
        meta["ci_width"] = round(2 * half, 4)
    except (TypeError, ValueError):
        pass

    entry = cache.get(title) if isinstance(cache, dict) else None
    raw = entry.get("scores") if isinstance(entry, dict) else None
    if isinstance(entry, dict) and entry.get("conf"):
        meta["conf"] = entry["conf"]

    # Grounding counts = analog blend weights (author layer n/(n+K_AUTHOR), genre
    # layer n/(n+K_GENRE)). Same training pool as correct_and_predict, target row
    # excluded. analog_src names the tightest pool that actually fired.
    df = None
    try:
        df = rm.build_pairs(books, cache)
        df = df[df["Book"] != title].reset_index(drop=True)
        n_genre = int((df["Genre"] == genre).sum())
        n_author = int((df["Author"] == author).sum())
        meta["n_genre"] = n_genre
        meta["n_author"] = n_author
        meta["analog_src"] = ("author" if n_author > 0
                              else "genre" if n_genre > 0 else "global")
    except Exception:
        df = None

    # Correction split, read off correct_book's ladder on THIS book's cached raw
    # LLM scores (smoothed first when corr_models given, exactly as production).
    try:
        if df is not None and isinstance(raw, dict) and all(c in raw for c in LIVE):
            smoothed = smooth_components(raw, corr_models) if corr_models else dict(raw)
            newrow = {"Book": title, "Genre": genre, "Author": author}
            for c in LIVE:
                newrow["llm_" + c] = float(smoothed[c])
            df2 = pd.concat([df, pd.DataFrame([newrow])], ignore_index=True)
            i = len(df2) - 1
            base_wa = _wa_from_components(rm.correct_book(df2, i, "raw"), genre, gw, gcw)
            gen_wa  = _wa_from_components(rm.correct_book(df2, i, "genre_reg"), genre, gw, gcw)
            full_wa = _wa_from_components(rm.correct_book(df2, i, "author_genre"), genre, gw, gcw)
            meta["corr_genre"] = round(gen_wa - base_wa, 4)
            meta["corr_author"] = round(full_wa - gen_wa, 4)
            meta["corr_wa"] = round(full_wa - base_wa, 4)
            # DeltaTracker per-component correction is a manual Excel P-step and
            # is NOT wired into this coded path (see residual_bias_diagnostic.py),
            # so it is left NULL here rather than fabricated.
            meta["corr_dtracker"] = None
            meta["corr_method"] = ("corr_smooth+author_genre" if corr_models
                                   else "author_genre")
    except Exception:
        pass

    return meta


# ---------------------------------------------------------------------------
# Discover: idea-generation step. One API call asks the LLM to PROPOSE candidate
# books for a free-text request, aimed at your taste and avoiding what you've
# read. It returns candidates ONLY (no scores, no opinions) — your engine scores
# them downstream via research_book + correct_and_predict, exactly like the
# single-book Predict flow. Genres are constrained to your schema, mirroring the
# auto-genre feature.
# ---------------------------------------------------------------------------
# ---------------------------------------------------------------------------
# Goodreads-grounded series enumeration (Discover)
# ---------------------------------------------------------------------------
# Sonnet 4.6 (DISCOVER_MODEL) supports the dynamic-filtering web_search tool.
# We DO NOT fetch goodreads.com directly (blocked by the allowlist + anti-
# scraping). Instead we run the model's server-side web_search restricted to
# goodreads.com and have it EXTRACT "Title (Series, #N)" data from the returned
# Goodreads result snippets. Titles/ordinals come from search results, never
# from model memory.
WEB_SEARCH_TOOL = {
    "type": "web_search_20260209",
    "name": "web_search",
    "max_uses": 5,
    "allowed_domains": ["goodreads.com"],
}


def _coerce_series_number(raw):
    """Parse a Goodreads ordinal ('1', '0.5', 2) -> int/float, else None."""
    if raw is None:
        return None
    try:
        f = float(raw)
    except (TypeError, ValueError):
        return None
    return int(f) if f.is_integer() else f


@timing.timed
def local_work(request, rows, cache, cache_name=CACHE):
    """Only exact shelf or author-attributed cache hits qualify for offline routing."""
    query = rl.normalize_title(request)
    matches = {}
    authors = {}
    for title, author, genre in rows:
        if not title or not author:
            continue
        t, a = rl.normalize_title(title), rl.normalize_title(author)
        authors.setdefault(t, set()).add(a)
        if query in (t, f"{t} by {a}"):
            matches.setdefault((t, a), (title, author, genre))
    if len(matches) > 1:
        raise AuthorConflict("Several books match. Specify the title by author.")
    if not matches:
        return None
    title, author, genre = next(iter(matches.values()))
    entry = rl.cache_lookup(cache, title)
    known = authors[rl.normalize_title(title)]
    if len(known) > 1 and entry is not None and not entry.get("author"):
        raise AuthorConflict("This cached title has multiple authors and no attribution. Use a distinct title or subtitle.")
    entry = work_entry(cache_name, title, author, entry)
    return dict(title=title, author=author, genre=genre, requested=True,
                series=None, series_number=None, cached=entry is not None)


@timing.timed
def _classify_request(request, client, model, genre_list=None):
    """Route a free-text Discover request into ONE intent and extract its fields.

    Three mutually-exclusive categories:
      - SERIES enumeration    -> is_series=True      (series_name/author/scope set)
      - SINGLE specific book  -> is_single_book=True (title/author[/genre] set)
      - mood/theme/genre      -> both False (the normal generator handles it)

    Returns {"is_series": bool, "is_single_book": bool, "series_name": str,
    "title": str, "author": str, "genre": str, "scope": "main"|"all"}. ``author``
    is the named series author for SERIES; for SINGLE it is the book's ACTUAL
    author, filled from the model's own knowledge (not only when the request names
    one), so the injected candidate shows an author like every other. ``genre``
    is the model's best-fit genre for a SINGLE book, populated only when a
    ``genre_list`` is supplied (fiction) — else "". On any parse/LLM failure
    everything is False, so the caller falls through to the mood/theme generator —
    the safe default. One cheap classifier call (shared by the fiction and
    nonfiction Discover flows)."""
    genre_instr, genre_field = "", ""
    if genre_list:
        genre_instr = ("; and genre — the single best-fit genre for that book, "
                       f"copied EXACTLY from this list: {genre_list}")
        genre_field = ', "genre": "..."'
    prompt = f'''You are routing a book request into EXACTLY ONE category and extracting its fields.

Categories:
- SERIES  — asks to ENUMERATE the books of ONE specific named series (optionally by a named author): "all books in The Stormlight Archive", "main books of The Bound and the Broken by Ryan Cahill", "Wheel of Time in order".
- SINGLE  — names ONE specific book to predict/evaluate: "predict Dune by Frank Herbert", "where would The Hobbit land", "The Republic of Thieves by Scott Lynch".
- OTHER   — a MOOD, THEME, GENRE, or general recommendation: "3 cozy mysteries", "uplifting sci-fi". NOTE: "something like Dune" is OTHER, not SINGLE — it asks for books RESEMBLING one, not that one book itself.

Extract:
- SERIES -> series_name; author if one is named (else ""); scope: "main" = main-sequence novels only, "all" = every entry including novellas / .5 shorts. Default scope "main" unless it clearly asks for everything ("all books", "including novellas", "complete").
- SINGLE -> title (the book's exact title); author — the book's ACTUAL author, which you MUST provide from your own knowledge even when the request doesn't name one (leave "" only if you genuinely don't know it){genre_instr}.
- OTHER  -> nothing.

REQUEST: {request}

Respond with ONLY a JSON object — no prose, no markdown:
{{"category": "series", "series_name": "...", "title": "...", "author": "..."{genre_field}, "scope": "main"}}'''
    try:
        msg = client.messages.create(
            model=model, max_tokens=400,
            messages=[{"role": "user", "content": prompt}])
        data = rl._extract_json(msg.content[0].text.strip())
    except Exception:
        return {"is_series": False, "is_single_book": False, "series_name": "",
                "title": "", "author": "", "genre": "", "scope": "main"}
    category = str(data.get("category", "") or "").strip().lower()
    series_name = str(data.get("series_name", "") or "").strip()
    title = str(data.get("title", "") or "").strip()
    scope = str(data.get("scope", "main")).strip().lower()
    return {
        "is_series": category == "series" and bool(series_name),
        "is_single_book": category == "single" and bool(title),
        "series_name": series_name,
        "title": title,
        "author": str(data.get("author", "") or "").strip(),
        "genre": str(data.get("genre", "") or "").strip(),
        "scope": scope if scope in ("main", "all") else "main",
    }


def _fuzzy_library_match(title, library, cutoff=0.86):
    """Resolve `title` to a rated-library entry, tolerating spelling variance.

    `library` is an iterable of (title, author, genre) — extra/short tuples are
    tolerated. Returns the matched (title, author, genre) with the CANONICAL
    library spelling/metadata, or None when nothing is close enough. Match order:
      1. exact normalized title (case/whitespace-insensitive);
      2. subtitle/series prefix — one title is the other plus a ",", ":" or " ("
         marker ("The Hobbit" ~ "The Hobbit, or There and Back Again";
         "The Way of Kings" ~ "The Way of Kings (The Stormlight Archive, #1)");
      3. closest ``difflib`` ratio at/above `cutoff` (typos / minor variance).
    Deliberately NO bare-substring matching, so "Dune" never resolves to "Dune
    Messiah". Stdlib only — no new dependency."""
    import difflib
    norm = lambda s: " ".join(str(s or "").strip().lower().split())
    target = norm(title)
    if not target:
        return None
    entries = []
    for item in library or ():
        t = item[0] if len(item) > 0 else ""
        a = item[1] if len(item) > 1 else ""
        g = item[2] if len(item) > 2 else None
        tn = norm(t)
        if tn:
            entries.append((t, a, g, tn))
    # 1) exact normalized title
    for t, a, g, tn in entries:
        if tn == target:
            return (t, a, g)
    # 2) subtitle/series prefix (guarded so "Dune" != "Dune Messiah")
    def _prefix_hit(short, long_):
        if len(short) < 4 or not long_.startswith(short):
            return False
        rest = long_[len(short):]
        return rest[:1] in (",", ":") or rest[:2] == " ("
    for t, a, g, tn in entries:
        if _prefix_hit(target, tn) or _prefix_hit(tn, target):
            return (t, a, g)
    # 3) difflib ratio (typos / minor variance)
    by_norm = {tn: (t, a, g) for t, a, g, tn in entries}
    m = difflib.get_close_matches(target, list(by_norm), n=1, cutoff=cutoff)
    return by_norm[m[0]] if m else None


def _web_search_json(prompt, client, model, max_continuations=4):
    """Run a goodreads-restricted web_search turn; return (data, source_urls).

    Handles the server-tool `pause_turn` loop and collects the Goodreads result
    URLs (provenance). `data` is the parsed final JSON, or {} if unreadable."""
    messages = [{"role": "user", "content": prompt}]
    sources, resp = [], None
    for _ in range(max_continuations):
        resp = client.messages.create(
            model=model, max_tokens=3000, tools=[WEB_SEARCH_TOOL],
            messages=messages)
        for block in resp.content:
            # web_search_tool_result.content is a LIST of results on success,
            # or a single error object on failure — only harvest URLs from lists.
            if getattr(block, "type", None) == "web_search_tool_result":
                results = getattr(block, "content", None)
                if isinstance(results, list):
                    for r in results:
                        url = getattr(r, "url", None)
                        if url:
                            sources.append(url)
        if resp.stop_reason == "pause_turn":
            messages.append({"role": "assistant", "content": resp.content})
            continue
        break
    text = "".join(getattr(b, "text", "") for b in (resp.content if resp else [])
                   if getattr(b, "type", None) == "text")
    try:
        data = rl._extract_json(text)
    except Exception:
        data = {}
    # De-dup source URLs, preserve order.
    seen_u, uniq = set(), []
    for u in sources:
        if u not in seen_u:
            seen_u.add(u)
            uniq.append(u)
    return data, uniq


def _generate_series_candidates(request, series_name, author, scope, allowed_set,
                                genre_list, avoid_titles, client, model):
    """Goodreads-grounded series enumeration -> {candidates, note, sources}.

    Each candidate carries series + series_number (from the Goodreads
    "(Series, #N)" pattern) and a kind label. Scope "main" drops novellas
    (.5 entries); "all" keeps them, labeled. Already-read/saved titles are
    dropped as a backstop AFTER extraction."""
    by_author = f' by {author}' if author else ""
    prompt = f'''You are compiling the books of a single series for a reader, grounded ONLY in Goodreads data.

SERIES: {series_name}{by_author}
SCOPE: {scope}  ("main" = main-sequence novels only; "all" = every entry including novellas / short stories)

Use the web_search tool (it is restricted to goodreads.com) to find the Goodreads series page and its book list. Goodreads lists each entry as "Title (Series Name, #N)" — the #N is the canonical series ordinal; novellas and shorts use fractional numbers like #0.5, #1.5, #2.5.

Extract EVERY entry you can find IN THE GOODREADS RESULTS. Do NOT invent titles or ordinals: if a book — or its number — is not present in the Goodreads results, omit it rather than guessing.

For each entry provide:
- "title": the book title
- "author": the author
- "series": the canonical Goodreads series name
- "series_number": the numeric ordinal from the "(Series, #N)" pattern (e.g. 1, 0.5, 2.5)
- "kind": "novel" for whole-number entries, "novella" or "short" for fractional (.5/.6) entries
- "genre": the single best-fitting genre chosen EXACTLY from this list (copy the spelling exactly): {genre_list}

After searching, respond with ONLY a JSON object — no prose, no markdown:
{{"books": [{{"title": "...", "author": "...", "series": "...", "series_number": 1, "kind": "novel", "genre": "..."}}],
  "complete": true,
  "note": "short caveat if the Goodreads results were incomplete, else empty"}}'''

    data, sources = _web_search_json(prompt, client, model)

    kept, seen = [], set()
    for b in data.get("books", []):
        title = str(b.get("title", "") or "").strip()
        if not title:
            continue
        key = title.lower()
        if key in avoid_titles or key in seen:
            continue          # backstop: never re-suggest read/saved titles
        num = _coerce_series_number(b.get("series_number"))
        kind = str(b.get("kind", "") or "").strip().lower()
        fractional = (num is not None) and (not float(num).is_integer())
        is_novella = kind in ("novella", "short") or fractional
        if scope == "main" and is_novella:
            continue          # main scope -> drop novellas / .5 entries
        seen.add(key)
        genre = str(b.get("genre", "") or "").strip() or None
        if genre and genre not in allowed_set:
            genre = None
        series = str(b.get("series", "") or "").strip() or series_name or None
        kept.append({
            "title": title,
            "author": str(b.get("author", "") or "").strip() or author,
            "genre": genre,
            "series": series,
            "series_number": num,
            "kind": kind or ("novella" if is_novella else "novel"),
        })

    # Reading order: by ordinal, unknown ordinals last.
    kept.sort(key=lambda c: (c["series_number"] is None,
                             c["series_number"] if c["series_number"] is not None else 0))

    note = str(data.get("note", "") or "").strip()
    if not kept and not note:
        note = (f"Couldn't find Goodreads entries for \"{series_name}\" — "
                f"try naming the author too.")
    elif not data.get("complete", True) and not note:
        note = "Goodreads results may be incomplete for this series."
    return {"candidates": kept, "note": note, "sources": sources}


@timing.timed
def generate_candidates(request, allowed_genres, read_books, tbr_books=(), n=None,
                        client=None, model=DISCOVER_MODEL, key_path="apikey.txt",
                        library=None):
    """Return a list of {"title","author","genre"} candidate books for `request`.

    - `n`: how many candidates to return. When None (the default), the model
      infers the count from the REQUEST wording — an explicit number ("the 5
      main books of X", "3 cozy mysteries") is honoured, a single named book
      yields one candidate, and a vague mood request yields a sensible handful.
      An internal cap of ``DISCOVER_MAX`` bounds runaway responses. Pass an
      integer to force an exact target (with a single short top-up retry).

    - `allowed_genres`: your genre list; each candidate's genre is chosen EXACTLY
      from it (a genre outside the list is set to None so the scoring step can
      auto-detect, exactly as single-book research does).
    - `read_books`: iterable of (title, author) you've already rated.
    - `tbr_books`: iterable of (title, author) already on your to-read list (the
      recommendations table), so Discover won't re-suggest something you've
      already saved (which would also fail to save as a duplicate).

    Both lists are sent to the model so it avoids the EXACT titles, and any
    returned candidate whose title matches either list is filtered out as a
    backstop. The exclusion is per-title only: if the reader is partway through a
    series, the model is explicitly invited to suggest the OTHER entries.

    This GENERATES ideas only — it does not score or rank. Returns a dict
    ``{"candidates": [...], "note": "...", "sources": [...]}``. Each candidate
    carries ``series`` and ``series_number`` (both nullable). For single-series
    enumeration requests these come from Goodreads search results (see
    ``_generate_series_candidates``) and ``sources`` lists the Goodreads URLs
    used; for mood/theme requests they are None and ``sources`` is empty.
    ``note`` is empty on a full result and carries a short, machine-readable
    caveat when fewer books than expected could be found."""
    if client is None:
        client = anthropic.Anthropic(api_key=rl.load_key(key_path))
    allowed = list(allowed_genres)
    allowed_set = set(allowed)
    genre_list = ", ".join(sorted(allowed))
    read_pairs = list(read_books)
    tbr_pairs = list(tbr_books)
    # Backstop: never re-suggest the EXACT titles already read or saved.
    avoid_titles = {str(t).strip().lower() for t, _ in read_pairs}
    avoid_titles |= {str(t).strip().lower() for t, _ in tbr_pairs}

    # Route single-series enumerations through the Goodreads-grounded path so
    # titles/ordinals come from search results, not model memory. Mood/theme/
    # genre requests fall through to the normal generator (no web search).
    cls = _classify_request(request, client, model, genre_list=genre_list)
    if cls["is_series"] and cls["series_name"]:
        return _generate_series_candidates(
            request, cls["series_name"], cls["author"], cls["scope"],
            allowed_set, genre_list, avoid_titles, client, model)

    # Softened avoidance: exclude ONLY the specific titles listed — do NOT steer
    # the model away from related books. This is what lets series continuations
    # surface when the reader is mid-way through a series.
    avoid_sections = (
        "The reader has ALREADY read the exact titles below. Do NOT suggest any "
        "of these specific titles. This is a per-title exclusion ONLY — if the "
        "reader is partway through a series, you SHOULD still suggest the OTHER "
        "books in that series (and adjacent books by the same author) that are "
        "NOT on this list:\n"
        + "\n".join(f"- {t} ({a})" for t, a in read_pairs))
    if tbr_pairs:
        avoid_sections += (
            "\n\nThe reader has also ALREADY saved these exact titles to their "
            "to-read list — do not repeat these specific titles either (other "
            "books in the same series or by the same author remain fair game):\n"
            + "\n".join(f"- {t} ({a})" for t, a in tbr_pairs))

    def _filter(raw_candidates, seen):
        """Drop already-read/saved titles, in-batch dups, and bad genres."""
        kept = []
        for c in raw_candidates:
            title = str(c.get("title", "") or "").strip()
            author = str(c.get("author", "") or "").strip()
            if not title:
                continue
            key = title.lower()
            if key in avoid_titles or key in seen:
                continue          # backstop: never re-suggest read/saved books
            seen.add(key)
            genre = str(c.get("genre", "") or "").strip() or None
            if genre and genre not in allowed_set:
                genre = None      # outside your schema -> auto-detect at scoring
            # Non-series mood/theme requests carry no series metadata.
            kept.append({"title": title, "author": author, "genre": genre,
                         "series": None, "series_number": None})
        return kept

    def _ask(want, extra_exclude=()):
        extra = ""
        if extra_exclude:
            extra = (
                "\n\nYou have ALREADY proposed the titles below in a previous "
                "round — return DIFFERENT books this time, do not repeat any of "
                "these:\n" + "\n".join(f"- {t}" for t in extra_exclude))
        if want is None:
            count_instr = (
                "Decide HOW MANY books to return FROM THE REQUEST itself: if it "
                "states or implies a specific number (e.g. \"the 5 main books of "
                "X\" -> 5, \"3 cozy mysteries\" -> 3), return exactly that many; "
                "if it names a single specific book to predict, return just that "
                "one book; otherwise return a sensible handful (about 5-8). "
                f"Never return more than {DISCOVER_MAX} books.")
        else:
            count_instr = f"Suggest up to {want} books that fit the REQUEST."
        prompt = f'''You are proposing candidate books for a reader with specific, consistent taste. They will run your suggestions through THEIR OWN scoring engine, so propose CANDIDATES only — no reviews, ratings, or opinions.

REQUEST: {request}

Choose each book's genre EXACTLY from this list (copy the spelling exactly — never invent or alter a variant):
{genre_list}

{avoid_sections}{extra}

Aim for fresh suggestions matched to the request and their taste. {count_instr} For each give its title, author, and best-fitting genre from the list above.

Respond with ONLY a JSON object — no prose, no markdown:
{{"candidates": [{{"title": "...", "author": "...", "genre": "..."}}]}}'''
        msg = client.messages.create(
            model=model, max_tokens=1200,
            messages=[{"role": "user", "content": prompt}])
        data = rl._extract_json(msg.content[0].text.strip())
        return data.get("candidates", [])

    seen = set()

    # Guaranteed single-book injection. If the request NAMES one specific book,
    # make it a first-class candidate up front so it can never be missing from
    # what gets scored/ranked — even if the model wouldn't surface it, or it is
    # already read/saved. Deduped by the SAME lowercased-title key the pipeline
    # uses (seeding `seen` first, so a model duplicate collapses into this entry,
    # which wins). Deliberately NOT subject to `avoid_titles`: explicitly asking
    # to predict a book you've already read is a valid override.
    #   • Carries the book's author + best-fit genre (metadata for the list).
    #   • `requested=True` lets the UI pin it to the TOP of the candidate list.
    #   • FUZZY FALLBACK: the title is resolved against your rated library, so a
    #     slightly-off spelling ("the hobbit" -> "The Hobbit, or There and Back
    #     Again") still lands on the real book and inherits its canonical author +
    #     genre. No library hit -> the classifier's title/author/genre stand
    #     (genre None -> the scoring step auto-detects, as for any candidate).
    forced = []
    if cls.get("is_single_book") and cls.get("title"):
        ft = cls["title"]
        fa = cls.get("author", "") or ""
        fg = cls.get("genre") or None
        if fg and fg not in allowed_set:
            fg = None
        lib_hit = _fuzzy_library_match(ft, library) if library else None
        if lib_hit and (not fa or not lib_hit[1] or
                        rl.normalize_title(fa) == rl.normalize_title(lib_hit[1])):
            ft = lib_hit[0] or ft                       # canonical library title
            fa = (lib_hit[1] or "").strip() or fa       # canonical author
            fg = (lib_hit[2] or "").strip() or fg       # canonical genre
        seen.add(ft.lower())
        forced.append({"title": ft, "author": fa, "genre": fg,
                       "series": None, "series_number": None, "requested": True})

    # A classifier-confirmed individual work needs no list of alternatives.
    if forced and n in (None, 1) and forced[0]["author"]:
        return {"candidates": forced, "note": "", "sources": []}

    # Inferred-count path: trust the model's read of the request; just guard
    # against a runaway list. No top-up retry — there's no fixed target to hit.
    if n is None:
        out = forced + _filter(_ask(None), seen)
        return {"candidates": out[:DISCOVER_MAX], "note": "", "sources": []}

    out = forced + _filter(_ask(n), seen)

    # Single top-up retry: if the first pass came back materially short (often
    # because the request overlaps the library and survivors got filtered), ask
    # once more for DIFFERENT titles, passing what we already have. Capped at one
    # extra call to bound cost/latency.
    if len(out) < n:
        more = _ask(n - len(out), extra_exclude=[c["title"] for c in out])
        out.extend(_filter(more, seen))

    note = ""
    if len(out) < n:
        note = (f"Only {len(out)} found — the model may not know more titles "
                f"matching this request.")
    return {"candidates": out[:n], "note": note, "sources": []}


# ---------------------------------------------------------------------------
# Series listing: one API call, gated behind UI confirmation before research.
# ---------------------------------------------------------------------------
def list_series(series_name, allowed_genres, model=rl.MODEL, key_path="apikey.txt"):
    """
    Return (books, complete, note) where books is a list of
    {"title","author","genre"} in reading order, each genre chosen from
    `allowed_genres`, and `complete` flags the model's own certainty.
    """
    client = anthropic.Anthropic(api_key=rl.load_key(key_path))
    genre_list = ", ".join(sorted(allowed_genres))
    prompt = f'''List the books in the book series "{series_name}" in reading order.
For each book give its title, the author, and the single best-fitting genre chosen
EXACTLY from this list (copy the spelling exactly):
{genre_list}

If you are not fully certain the list is complete or correct, reflect that.
Respond with ONLY a JSON object — no prose, no markdown:
{{"books": [{{"title": "...", "author": "...", "genre": "..."}}],
  "complete": true,
  "note": "short caveat if uncertain, else empty"}}'''
    msg = client.messages.create(
        model=model, max_tokens=1200,
        messages=[{"role": "user", "content": prompt}])
    text = msg.content[0].text.strip()
    data = rl._extract_json(text)
    return (data.get("books", []),
            bool(data.get("complete", False)),
            data.get("note", ""))
