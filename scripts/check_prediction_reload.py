"""Offline regression for a first save before the first To-Read visit."""
from pathlib import Path
import os
import sqlite3
import tempfile
from unittest.mock import patch

from benchmark_predict import ROOT, prepare


def check():
    from backend.main import core
    from backend.routers import to_read
    import db_backend
    import db_write

    uid = db_backend.DEFAULT_USER_ID
    title = "Prediction reload fixture"
    scores = dict.fromkeys(db_write.FICTION_COMPONENTS, 6.5)
    req = to_read.SaveRecommendationRequest(
        title=title, author="Fixture", genre="Gothic Fiction", words=80000, scores=scores)
    with patch.object(core, "submit_metadata", return_value=None), patch.object(
            core, "_ground_executor", None):
        assert to_read.save_recommendation(req, uid, {})["ok"]
    core._cold_folded.clear()
    rows = to_read.get_read_queue(False, uid, {})["recommendations"]
    row, = [r for r in rows if r["title"] == title]
    assert round(row["wa"], 2) == 6.5, row["wa"]
    with sqlite3.connect("books.db") as db:
        db.row_factory = sqlite3.Row
        stored = db.execute("SELECT * FROM recommendations WHERE title=?", (title,)).fetchone()
        assert all(stored[k] == v for k, v in scores.items())


if __name__ == "__main__":
    os.environ.pop("ANTHROPIC_API_KEY", None)
    with tempfile.TemporaryDirectory() as tmp:
        try:
            prepare(Path(tmp))
            check()
        finally:
            os.chdir(ROOT)
