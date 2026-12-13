#!/usr/bin/env python3
"""
gr_filter_interactions.py — keep only the star ratings of the matched library
books from the UCSD Goodreads 2017 interactions (academic use only; never
committed). Reads goodreads_interactions.csv as a STREAM on stdin (never saved):
    curl -sL .../goodreads_interactions.csv | python3 experiments/gr_filter_interactions.py

Writes external/goodreads_ucsd/library_ratings.csv: user_id, title, rating (1–5),
one row per anonymised user × library book (the highest-rated edition if a user
rated several editions of the same work).
"""
import csv
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "external", "goodreads_ucsd")


def main():
    matched = json.load(open(os.path.join(DATA, "matched_books.json")))
    title_of = {}
    for t, v in matched.items():
        for i in (v or {}).get("csv_ids", []):
            title_of[str(i)] = t
    best = {}
    r = csv.reader(sys.stdin)
    next(r)
    for n, (user, book, _is_read, rating, _rev) in enumerate(r):
        t = title_of.get(book)
        if t is not None and rating != "0":
            k = (user, t)
            best[k] = max(best.get(k, 0), int(rating))
        if n % 20_000_000 == 0:
            print(f"  {n:,} interactions scanned, {len(best):,} kept", file=sys.stderr, flush=True)
    with open(os.path.join(DATA, "library_ratings.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["user_id", "title", "rating"])
        for (u, t), s in sorted(best.items(), key=lambda kv: (int(kv[0][0]), kv[0][1])):
            w.writerow([u, t, s])
    print(f"kept {len(best):,} ratings from {len({u for u, _ in best}):,} users", file=sys.stderr)


if __name__ == "__main__":
    main()
