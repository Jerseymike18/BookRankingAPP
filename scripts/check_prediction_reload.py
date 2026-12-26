"""Offline regression for a first save before the first To-Read visit."""
from pathlib import Path
import asyncio
import json
import os
import sqlite3
import tempfile
from unittest.mock import patch

from benchmark_predict import CACHE, ROOT, prepare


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
    rows = to_read.get_read_queue(blurbs=False, user_id=uid, user_md={})["recommendations"]
    row, = [r for r in rows if r["title"] == title]
    assert round(row["wa"], 2) == 6.5, row["wa"]
    with sqlite3.connect("books.db") as db:
        db.row_factory = sqlite3.Row
        stored = db.execute("SELECT * FROM recommendations WHERE title=?", (title,)).fetchone()
        assert all(stored[k] == v for k, v in scores.items())


    # The shelf and cache identify two different works with the same title.
    from fastapi.testclient import TestClient
    from backend.main import app

    with patch.object(core._rp, "load_cache", return_value={title: {"author": "Other"}}):
        client = TestClient(app)
        for query in (title, title + " by Fixture"):
            response = client.post("/api/discover/candidates", json={"request": query})
            assert response.status_code == 409, response.status_code
        response = client.post("/api/discover/candidates", json={"request": title + " by Other"})
        assert response.json()["candidates"][0]["author"] == "Other"

    from backend.routers import books
    from fastapi import BackgroundTasks

    peer = "Prediction peer fixture"
    cache = json.loads(CACHE.read_text())
    for name in (title, peer):
        cache[name] = dict(scores=scores, author=req.author, conf="medium", words=req.words)
    CACHE.write_text(json.dumps(cache))
    db_write.add_recommendation(peer, req.genre, req.author, scores, words=req.words, user_id=uid)
    tasks = BackgroundTasks()
    finished = books.AddBookRequest(title=title, genre=req.genre, author=req.author,
                                    scores=dict.fromkeys(scores, 8.0), words=req.words)
    with patch.object(core._rp, "get_client", side_effect=RuntimeError("offline")), patch.object(
            core._hybrid, "_shared_web", return_value=None):
        response = books.add_book(finished, tasks, uid, {})
        asyncio.run(tasks())
    report = to_read._read_repredict_report(response["repredict"]["token"], uid)
    assert any(r["title"] == peer and r["reason"] == "author" for r in report["affected"])
    with sqlite3.connect("books.db") as db:
        pred, actual = db.execute("SELECT pred_wa, act_wa FROM delta_log WHERE title=?", (title,)).fetchone()
        assert round(pred, 2) == 6.5 and round(actual, 2) == 8.0
        assert db.execute("SELECT Plot FROM recommendations WHERE title=?", (peer,)).fetchone()[0] != 6.5


if __name__ == "__main__":
    os.environ.pop("ANTHROPIC_API_KEY", None)
    with tempfile.TemporaryDirectory() as tmp:
        try:
            prepare(Path(tmp))
            check()
        finally:
            os.chdir(ROOT)
