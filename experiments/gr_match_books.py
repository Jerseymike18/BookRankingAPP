#!/usr/bin/env python3
"""
gr_match_books.py — match the rated library to works in the UCSD Goodreads 2017
dataset (academic use only; never committed — lives in external/, gitignored).

Reads goodreads_books.json.gz as a STREAM on stdin (it is never saved):
    curl -sL .../goodreads_books.json.gz | gzip -dc | python3 experiments/gr_match_books.py

A library book matches a Goodreads edition when its title (series suffix and
subtitle dropped) is a close match AND an author shares a name token. Every
edition of the best-matching work (most ratings) is kept, since ratings are spread
across editions. Writes external/goodreads_ucsd/matched_books.json:
    {our_title: {"work_id", "gr_title", "n_editions", "csv_ids": [...]}} or null.
"""
import csv
import difflib
import gzip
import json
import os
import sys
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.environ.setdefault("DB_BACKEND", "sqlite")
DATA = os.path.join(ROOT, "external", "goodreads_ucsd")


def norm(s):
    return " ".join("".join(ch.lower() if ch.isalnum() else " " for ch in str(s)).split())


def main_title(s):
    return norm(str(s).split("(")[0].split(":")[0])


def main():
    import db_loader
    books, _gw, _gcw = db_loader.load_from_db()
    lib = {b["Book"]: b["Author"] for _, b in books.iterrows()}
    want = {}
    for t in lib:
        want.setdefault(main_title(t), []).append(t)
    keys = list(want)
    first = defaultdict(list)                 # first word → candidate keys (cheap prefilter)
    for k in keys:
        first[k.split()[0] if k else ""].append(k)

    names = {}
    with gzip.open(os.path.join(DATA, "goodreads_book_authors.json.gz"), "rt") as f:
        for line in f:
            a = json.loads(line)
            names[a["author_id"]] = set(t for t in norm(a["name"]).split() if len(t) > 1)

    work_of = {}                              # gr book_id → work_id, for every book
    cands = defaultdict(lambda: defaultdict(int))   # our_title → work_id → ratings
    gr_title = {}
    for n, line in enumerate(sys.stdin):
        d = json.loads(line)
        bid, wid = d.get("book_id"), d.get("work_id")
        if bid and wid:
            work_of[bid] = wid
        mt = main_title(d.get("title_without_series") or d.get("title") or "")
        if not mt:
            continue
        pool = first.get(mt.split()[0], [])
        hit = [k for k in pool if k == mt or difflib.SequenceMatcher(None, k, mt).ratio() >= 0.92]
        if not hit:
            continue
        toks = set()
        for a in d.get("authors") or []:
            toks |= names.get(a.get("author_id"), set())
        for k in hit:
            for ours in want[k]:
                ours_toks = set(t for t in norm(lib[ours]).split() if len(t) > 1)
                if ours_toks & toks:
                    cands[ours][wid] += int(d.get("ratings_count") or 0)
                    gr_title.setdefault(wid, d.get("title"))
        if n % 500000 == 0:
            print(f"  {n:,} books scanned", file=sys.stderr, flush=True)

    by_work = defaultdict(list)
    for bid, wid in work_of.items():
        by_work[wid].append(bid)
    gr_to_csv = {}
    with open(os.path.join(DATA, "book_id_map.csv")) as f:
        for row in csv.DictReader(f):
            gr_to_csv[row["book_id"]] = int(row["book_id_csv"])

    out = {}
    for ours in lib:
        works = cands.get(ours)
        if not works:
            out[ours] = None
            continue
        wid = max(works, key=works.get)
        ids = sorted(gr_to_csv[b] for b in by_work[wid] if b in gr_to_csv)
        out[ours] = {"work_id": wid, "gr_title": gr_title.get(wid), "n_editions": len(ids),
                     "csv_ids": ids}
    with open(os.path.join(DATA, "matched_books.json"), "w") as f:
        json.dump(out, f)
    print(f"matched {sum(v is not None for v in out.values())}/{len(out)} library books",
          file=sys.stderr)


if __name__ == "__main__":
    main()
