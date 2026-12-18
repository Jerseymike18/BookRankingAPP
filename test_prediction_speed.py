"""Regression checks for work selection, cache merging and delayed writes."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import Mock, patch

import db_write
import research_predict as rp
import nonfiction_research as nf


class SpeedTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.path = self.root / "cache.json"
        self.entry = {"author": "A", "scores": {"Plot": 6}, "words": 12000}
        self.path.write_text(json.dumps({"Book": self.entry}))

    def test_review_worker_exit(self):
        import os
        import subprocess
        import sys
        from backend import review_status as jobs

        path = self.root / "status.sqlite"
        child = """
from backend import review_status as jobs
from pathlib import Path
import sys
jobs._path = lambda: Path(sys.argv[1])
assert jobs.record(("a", "pending"), {"status": "queued"})
assert jobs.record(("a", "done"), {"status": "updated", "wa": 6.35})
print("ready", flush=True)
input()
"""
        with patch.object(jobs, "_path", return_value=path):
            with subprocess.Popen([sys.executable, "-c", child, str(path)],
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as proc:
                try:
                    self.assertEqual(proc.stdout.readline().strip(), "ready")
                    self.assertEqual(jobs.lookup(("a", "pending"))["status"], "queued")
                    self.assertEqual(jobs.lookup(("b", "done"))["status"], "unknown")
                finally:
                    proc.communicate("\n", timeout=10)
            if os.name == "posix":
                self.assertEqual(jobs.lookup(("a", "pending"))["status"], "unavailable")
            self.assertEqual(jobs.lookup(("a", "done")), {"status": "updated", "wa": 6.35})
            with patch.object(jobs.time, "time", return_value=1e12):
                self.assertEqual(jobs.lookup(("a", "done"))["status"], "unknown")

    def test_hit_without_client_or_replace(self):
        client = Mock(side_effect=AssertionError("unexpected client"))
        cache = rp.load_cache(self.path)
        before = self.path.stat()
        for _ in range(10):
            self.assertTrue(rp.research_book("Book", "A", "Mystery", None, cache,
                                              client_factory=client)[-1])
            rp.save_cache(cache, self.path)
        self.assertEqual(before.st_ino, self.path.stat().st_ino)
        self.assertEqual(before.st_mtime_ns, self.path.stat().st_mtime_ns)
        client.assert_not_called()
        with patch.object(rp, "get_client", side_effect=AssertionError):
            self.assertTrue(nf.research_nonfiction_book("Book", "A", cache=cache)[-1])

    def test_refresh_and_backfill(self):
        self.entry.pop("words")
        self.path.write_text(json.dumps({"Book": self.entry}))
        cache = rp.load_cache(self.path)
        with patch.object(rp, "db_cache_get", return_value={"words": 12500}):
            rp.research_book("Book", "A", "Mystery", None, cache)
        rp.save_cache(cache, self.path)
        self.assertEqual(rp.load_cache(self.path)["Book"]["words"], 12500)
        fresh = ({"Plot": 8}, "medium", "", "", "Mystery", 10000)
        with patch.object(rp, "research_rich_plus", return_value=fresh), patch.object(rp, "db_cache_put") as put:
            rp.research_book("Book", "A", "Mystery", object(), cache, force=True)
            rp.save_cache(cache, self.path)
            put.assert_called_once()
        self.assertEqual(rp.load_cache(self.path)["Book"]["scores"], fresh[0])

    def test_stale_snapshots_merge(self):
        copies = [rp.load_cache(self.path) for _ in range(8)]
        for i, cache in enumerate(copies):
            cache[str(i)] = self.entry
        copies[0]["Book"]["scores"]["Plot"] = 9
        with ThreadPoolExecutor(4) as pool:
            list(pool.map(lambda c: rp.save_cache(c, self.path), copies))
        saved = rp.load_cache(self.path)
        self.assertEqual(len(saved), 9)
        self.assertEqual(saved["Book"]["scores"]["Plot"], 9)

    @patch.object(rp, "db_cache_get", return_value=None)
    def test_resolution(self, _get):
        rows = [("Book", "A", "Mystery"), ("Book", "B", "Fantasy")]
        self.assertRaises(rp.AuthorConflict, rp.local_work, "Book", rows, {})
        self.assertEqual(rp.local_work("Book by B", rows, {})["author"], "B")
        with self.assertRaises(rp.AuthorConflict):
            rp.local_work("Book by B", rows, {"Book": {"scores": {}}})
        with self.assertRaises(rp.AuthorConflict):
            rp.local_work("Book by B", rows, {"Book": {"author": "A"}})
        self.assertTrue(rp.local_work("Book by B", rows, {"Book": {"author": "B"}})["cached"])
        self.assertIsNone(rp.local_work("books like Book", rows, {}))
        with self.assertRaises(rp.AuthorConflict):
            rp.research_book("Book", "B", None, None, rp.load_cache(self.path))

    def test_single_does_not_propose(self):
        client = Mock()
        with patch.object(rp, "_classify_request", return_value={
                "is_series": False, "is_single_book": True, "title": "Book", "author": "B"}):
            result = rp.generate_candidates("Book by B", ["Mystery"], [], [], n=None,
                                            client=client, library=[("Book", "A", "Mystery")])
        self.assertEqual([c["author"] for c in result["candidates"]], ["B"])
        client.messages.create.assert_not_called()

    def test_distinct_durable_works(self):
        from compare_researchers import WebGroundedResearcher, LIVE
        from repredict_on_add import _raw_scores_for

        title = "Same Title"
        a = dict(self.entry, scores=dict.fromkeys(LIVE, 6))
        b = dict(self.entry, author="B", words=22000, scores=dict.fromkeys(LIVE, 8))
        with (patch.object(db_write, "DB", str(self.root / "works.db")),
              patch.object(db_write, "_research_cache_ensured", False),
              patch.dict("os.environ", DB_BACKEND="sqlite")):
            for name in (rp.CACHE, nf.NF_CACHE, "test-web"):
                rp.db_cache_put(name, title, a)
                rp.db_cache_put(name, " same   TITLE ", b)
                self.assertEqual(rp.db_cache_get(name, title), a)
            file = {title: a}
            for cache in (file, {}):
                result = rp.research_book(title, "b", None, None, cache)
                self.assertEqual((result[0], result[5], result[6]), (b["scores"], 22000, True))
                self.assertEqual(rp.research_book(title, "A", None, None, cache)[0], a["scores"])
            self.assertEqual(nf.research_nonfiction_book(title, "B", cache=file)[0], b["scores"])
            web = WebGroundedResearcher(cache_path="test-web")
            web.cache = file
            self.assertEqual(web.research(title, "B", None)[0], b["scores"])
            self.assertEqual(_raw_scores_for(title, "B", None, file, None, True, False)[0], b["scores"])
            fresh = (dict.fromkeys(LIVE, 9), "high", "", "", "Mystery", 30000)
            with patch.object(rp, "research_rich_plus", return_value=fresh):
                rp.research_book(title, "B", None, None, file, force=True)
            self.assertEqual(rp.research_book(title, "B", None, None, {})[0], fresh[0])
            self.assertEqual(rp.db_cache_get(rp.CACHE, title), a)
            self.assertEqual(file[title], a)
            with self.assertRaises(rp.AuthorConflict):
                rp.research_book(title, "C", None, None, file)

    def test_queue_append(self):
        import sqlite3
        path = self.root / "queue.db"
        with sqlite3.connect(path) as db:
            for prefix in ("", "nonfiction_"):
                db.execute(f"CREATE TABLE {prefix}read_queue (user_id TEXT, title TEXT, position INTEGER)")
                db.execute(f"CREATE TABLE {prefix}recommendations (user_id TEXT, title TEXT)")
                db.executemany(f"INSERT INTO {prefix}recommendations VALUES (?,?)",
                               [("one", "A"), ("one", "B"), ("two", "C")])
        with (patch.object(db_write, "DB", str(path)),
              patch.object(db_write, "_backup_once"),
              patch.dict("os.environ", DB_BACKEND="sqlite")):
            for nf in (False, True):
                save = db_write.update_nonfiction_queue if nf else db_write.update_queue
                save(["First", "Second"], user_id="one")
                with self.assertRaises(db_write.ValidationError):
                    db_write.append_to_queue("C", nf, "one")
                with ThreadPoolExecutor(max_workers=4) as pool:
                    positions = list(pool.map(lambda t: db_write.append_to_queue(t, nf, "one"),
                                              ["A", "B", "A", "B"]))
                self.assertEqual(positions[:2], positions[2:])
                self.assertEqual(sorted(positions[:2]), [3, 4])
                self.assertEqual(db_write.append_to_queue("C", nf, "two"), 1)
                table = "nonfiction_read_queue" if nf else "read_queue"
                with sqlite3.connect(path) as db:
                    titles = [r[0] for r in db.execute(
                        f"SELECT title FROM {table} WHERE user_id='one' ORDER BY position")]
                self.assertEqual(titles[:2], ["First", "Second"])
                self.assertCountEqual(titles[2:], ["A", "B"])

    def test_retry_and_late_undo(self):
        path = self.root / "books.db"
        shutil.copyfile(Path(__file__).with_name("books.db"), path)
        with (patch.object(db_write, "DB", str(path)),
              patch.object(db_write, "_app_state_ensured", False),
              patch.object(db_write, "_backup_once"),
              patch.dict("os.environ", DB_BACKEND="sqlite")):
            for add, remove, components in (
                (db_write.add_recommendation, db_write.delete_recommendation, db_write.FICTION_COMPONENTS),
                (db_write.add_nonfiction_recommendation, db_write.delete_nonfiction_recommendation,
                 db_write.NONFICTION_COMPONENTS),
            ):
                title = "Retry fixture"
                def insert(token):
                    receipt = []
                    ok = add(title=title, author="A", genre="Mystery",
                             scores=dict.fromkeys(components, 7), allow_new_genre=True,
                             receipt=receipt, save_id=token)
                    return ok, len(receipt)

                with ThreadPoolExecutor(max_workers=3) as pool:
                    results = list(pool.map(insert, ["first"] * 3))
                self.assertEqual(sorted(results), [(True, 0), (True, 0), (True, 1)])
                self.assertEqual(insert("other"), (False, 0))
                self.assertTrue(remove(title, save_id="first"))
                self.assertTrue(remove(title, save_id="first"))
                self.assertEqual(insert("first"), (False, 0))
                self.assertEqual(insert("replacement"), (True, 1))
                self.assertFalse(remove(title, save_id="first"))
                self.assertEqual(insert("replacement"), (True, 0))
                self.assertTrue(remove(title, save_id="replacement"))

    def test_late_enrichment(self):
        path = self.root / "books.db"
        shutil.copyfile(Path(__file__).with_name("books.db"), path)
        title = "Speed test fixture"
        with (patch.object(db_write, "DB", str(path)),
              patch.object(db_write, "_backup_once"),
              patch.dict("os.environ", DB_BACKEND="sqlite")):
            def insert():
                receipt = []
                self.assertTrue(db_write.add_recommendation(
                    title, "Mystery", "A", dict.fromkeys(db_write.FICTION_COMPONENTS, 7),
                    allow_new_genre=True, receipt=receipt))
                return receipt[0]

            old = insert()
            self.assertTrue(old.apply({"blurb": "enriched"}))
            db_write.set_recommendation_meta(title, blurb="reader edit")
            self.assertFalse(old.apply({"blurb": "late"}))
            db_write.delete_recommendation(title)
            self.assertFalse(old.apply({"blurb": "gone"}))
            second = insert()
            db_write.delete_recommendation(title)
            latest = insert()
            self.assertFalse(second.apply({"series": "obsolete"}))
            db_write.update_recommendation_scores(title, dict.fromkeys(db_write.FICTION_COMPONENTS, 8))
            self.assertFalse(latest.apply({"Plot": 6}))


if __name__ == "__main__":
    unittest.main()
