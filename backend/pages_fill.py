"""Fill in page counts from Open Library, in the background, per reader.

POST /api/pages/fill starts (at most) one run per reader in this process: it
walks every library and To-Read book never looked up, asks Open Library
(pages_lookup), and stores each answer through db_write — "nothing found" too,
so a miss isn't asked again. A network failure ends the run without recording
anything for that book, so the next run retries it. Paced well under Open
Library's limits. Display data only: nothing here touches the engine.
"""
from __future__ import annotations

import threading
import time

import db_write
import pages_lookup

PAUSE_S = 0.6
_running: set = set()
_lock = threading.Lock()


def _run(user_id: str) -> None:
    try:
        for kind, title, author in db_write.books_missing_pages(user_id=user_id):
            try:
                pages = pages_lookup.lookup_pages(title, author)
            except Exception as e:                   # network trouble: stop, retry next run
                print(f"  ! page lookup stopped at '{title}': {e}")
                return
            db_write.record_looked_up_pages(kind, title, pages, user_id=user_id)
            time.sleep(PAUSE_S)
    finally:
        with _lock:
            _running.discard(user_id)


def start_fill(user_id: str) -> dict:
    """Start a background fill for this reader unless one is running here.
    Returns {"missing": n, "running": bool}."""
    missing = len(db_write.books_missing_pages(user_id=user_id))
    if not missing:
        return {"missing": 0, "running": False}
    with _lock:
        if user_id not in _running:
            _running.add(user_id)
            threading.Thread(target=_run, args=(user_id,), daemon=True, name=f"pages-fill").start()
    return {"missing": missing, "running": True}
