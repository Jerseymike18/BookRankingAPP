"""Offline personal Predict replay. See docs/prediction-baseline.md."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import shutil
import sqlite3
import sys
import tempfile
import threading
import time
import uuid
from unittest.mock import Mock

import uvicorn
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
TITLE = "Mothtown"
CACHE = Path("llm_scores_richer.json")


def prepare(folder):
    # Some modules bind paths at import time, others use cwd.
    for pattern in ("*.py", "*.json", "books.db", "backend", "calibration", "migrations"):
        for src in ROOT.glob(pattern):
            if src.is_dir():
                shutil.copytree(src, folder / src.name)
            else:
                shutil.copyfile(src, folder / src.name)
    os.environ["DB_BACKEND"] = "sqlite"
    os.chdir(folder)
    sys.path.insert(0, str(folder))


class ReviewReplay:
    """Time queue and worker separately, using identical review evidence."""
    def __init__(self, entry):
        from backend import core
        self.pool = ThreadPoolExecutor(max_workers=1)
        self.result = {}
        core._repred.hybrid._shared_web = lambda: object()
        core._repred._raw_scores_for = lambda *a, **kw: (
            entry["scores"].copy(), entry["conf"], "fixture")
        original = core._repred.ground_saved_rec

        def capture(*args, **kwargs):
            outcome = original(*args, **kwargs)
            self.result["outcome"] = outcome
            return outcome

        core._repred.ground_saved_rec = capture

    def submit(self, worker, *args):
        queued = time.perf_counter()

        def run():
            start = time.perf_counter()
            self.result["wait_ms"] = round(1000 * (start - queued), 2)
            worker(*args)
            self.result["work_ms"] = round(1000 * (time.perf_counter() - start), 2)

        self.future = self.pool.submit(run)
        return self.future


def serve(events, entry):
    from backend.main import app
    from backend import core
    import db_write

    rp = core._rp
    core._ground_executor = None
    client = Mock()
    client.with_options.return_value = client
    client.messages.create.side_effect = RuntimeError("offline")
    rp.get_client = lambda: client
    rp.generate_candidates = lambda *a, **kw: {"candidates": [
        dict(title=TITLE, author="Caroline Hardaker", genre=entry["genre"], requested=True)
    ]}
    rp.research_rich_plus = lambda *a, **kw: tuple(
        entry[k] for k in ("scores", "conf", "blurb", "keywords", "genre", "words"))
    rp.estimate_word_count = lambda *a, **kw: entry["words"]

    def instrument(module, name):
        original = getattr(module, name)

        def timed(*args, **kwargs):
            if name == "correct_and_predict" and args[0] != TITLE:
                return original(*args, **kwargs)
            start = time.perf_counter()
            event = {"stage": name}
            try:
                result = original(*args, **kwargs)
                if name == "db_cache_get":
                    event["hit"] = result is not None
                return result
            except Exception as exc:
                event["error"] = type(exc).__name__
                raise
            finally:
                event["ms"] = round((time.perf_counter() - start) * 1000, 2)
                events.append(event)

        setattr(module, name, timed)

    for name in ("generate_candidates", "load_cache", "save_cache", "db_cache_get",
                 "research_rich_plus", "estimate_word_count", "build_corr_models",
                 "research_book", "correct_and_predict", "generate_rich_blurb"):
        instrument(rp, name)
    for name in ("_get_engine", "_lookup_series_meta", "_corr_statics"):
        instrument(core, name)
    instrument(db_write, "add_recommendation")
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=8000, log_level="info" if os.getenv("LEDGER_TIMING") == "1" else "error", access_log=False))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    while not server.started:
        if not thread.is_alive():
            raise RuntimeError("Local backend failed to start")
        time.sleep(.05)
    return server, thread


# Observe the actual card, including its count-up animation. Do not count a
# network response or an intermediate animation frame as the displayed WA.
WATCH = """
() => {
  const start = window.submitted = performance.now();
  const trace = window.trace = {calls: []};
  const elapsed = () => Math.round(performance.now() - start);
  const original = window.fetch;
  window.fetch = async (...args) => {
    const path = new URL(args[0].url || args[0], location.href).pathname;
    if (!['/api/discover/candidates','/api/predict/research','/api/recommendations'].includes(path))
      return original(...args);
    const call = {path, start: elapsed()};
    trace.calls.push(call);
    try {
      const response = await original(...args);
      call.status = response.status;
      response.clone().json().then(data => {
        call.end = elapsed();
        if (!response.ok) trace.error = response.status;
        else if (path.endsWith('/research')) window.result = data;
        else if (path.endsWith('/recommendations') && data.ok) trace.saved = elapsed();
      }).catch(() => trace.error = 'json');
      return response;
    } catch (e) {
      trace.error = e.name;
      throw e;
    }
  };
  function observe() {
    const node = document.querySelector('.predict-reveal-score');
    if (window.result && node?.innerText.trim() === window.result.wa.toFixed(2)
        && node.checkVisibility({opacityProperty:true}) && !document.hidden) {
      trace.visible = elapsed();
    } else requestAnimationFrame(observe);
  }
  requestAnimationFrame(observe);
}
"""


def replay(browser, events, case, number, expected):
    page = browser.new_page()
    page.set_default_timeout(25000)
    page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(
        ("http://localhost:3000/", "http://localhost:8000/")) else route.abort())
    if os.getenv("LEDGER_TIMING") == "1":
        page.add_init_script("sessionStorage.setItem('ledger.timing', '1')")
    page.goto("http://localhost:3000/predict")
    box = page.locator('[placeholder*="recommend 5"]')
    box.fill(TITLE + " by Caroline Hardaker" if case == "selected" else TITLE)
    events.clear()
    trace = dict(run=uuid.uuid4().hex, candidate=1, case=case,
                 first_prediction=number == 0, review="disabled", stages=events)
    try:
        box.evaluate("box => box.addEventListener('keydown', " + WATCH + ", {once:true})")
        box.press("Control+Enter")
        page.wait_for_function("trace.error || (trace.saved && trace.visible)")
        assert not page.evaluate("trace.error")
        if case == "review":
            from backend import core
            worker = core._ground_executor
            worker.future.result(timeout=10)
            trace["review"] = worker.result
            page.get_by_text("review score 6.47 on To-Read", exact=False).first.wait_for()
            trace["review_visible"] = page.evaluate("Math.round(performance.now() - window.submitted)")
            trace["still_refining"] = page.get_by_text("reader reviews are refining").is_visible()
            assert worker.result["outcome"]["new_wa"] == expected["wa"]
            assert "skipped" not in worker.result["outcome"]
        stages = [event["stage"] for event in events]
        if case == "selected":
            assert "generate_candidates" not in stages
        assert ("estimate_word_count" in stages) == (case == "missing_words")
        assert ("research_rich_plus" in stages) == (case == "miss")
        assert any(e.get("hit") for e in events) == (case == "database")
        if os.getenv("LEDGER_TIMING") == "1":
            page.wait_for_function("performance.getEntriesByName('ledger.score.visible').length")
            marks = page.evaluate("""performance.getEntriesByType('mark')
                .filter(m => m.name.startsWith('ledger.')).map(m => ({name:m.name,...m.detail}))""")
            assert {m["name"] for m in marks} >= {
                "ledger.discover.ok", "ledger.score.ok", "ledger.save.ok", "ledger.score.visible"}
            trace["run"], = {m["run"] for m in marks}
            trace["marks"] = marks
        result = page.evaluate("window.result")
        assert result["from_cache"] == (case != "miss")
        score = {k: result.get(k) for k in ("components", "wa", "rank", "wa_low", "wa_high")}
        if expected is not None:
            assert score == expected, "prediction changed"
        with sqlite3.connect("books.db") as db:
            db.row_factory = sqlite3.Row
            rows = db.execute("SELECT * FROM recommendations WHERE title=?", (TITLE,)).fetchall()
            assert len(rows) == 1
            trace["row"] = rows[0]["id"]
            for category in score["components"].values():
                for key, value in category.items():
                    if value is not None:
                        stored = rows[0][key]
                        # Worker writes unrounded components, API sends two decimals.
                        assert (round(stored, 2) if case == "review" else stored) == value, key
            db.execute("DELETE FROM recommendations WHERE id=?", (trace["row"],))
        trace["wa"] = score["wa"]
        return score
    except Exception as exc:
        trace["failure"] = type(exc).__name__
        raise
    finally:
        trace.update(page.evaluate("window.trace || {}"))
        print(json.dumps(trace), file=sys.__stdout__, flush=True)
        page.close()


def main():
    # Keep application logging out of the JSONL stream.
    os.environ.pop("ANTHROPIC_API_KEY", None)
    sys.stdout = sys.stderr
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        prepare(Path(tmp))
        cache = json.loads(CACHE.read_text())
        entry = cache[TITLE]
        events = []
        server, thread = serve(events, entry)
        try:
            browser = p.chromium.launch(executable_path=shutil.which("chromium"))
            expected = None
            selected = int(os.getenv("LEDGER_SELECTED_RUNS", "0"))
            cases = ["file"] * 6 + ["miss", "database", "missing_words", "review"]
            if selected:
                # Attribute the known fixture as a newly researched book would be.
                # No provider or rate-limit state is shared with a live backend.
                from backend import core
                core._RL_LLM = dict(core._RL_LLM, max_calls=3 * (selected + 1))
                cache[TITLE] = dict(entry, author="Caroline Hardaker")
                CACHE.write_text(json.dumps(cache))
                cases = ["selected"] * (selected + 1)
            for i, case in enumerate(cases):
                import research_predict as rp
                fixture = cache.copy()
                if case in ("miss", "missing_words"):
                    rp.db_cache_get(rp.CACHE, TITLE)
                    with sqlite3.connect("books.db") as db:
                        db.execute("DELETE FROM research_cache WHERE cache_name=? AND title_key=?",
                                   (rp.CACHE, rp.rl.normalize_title(TITLE)))
                if case in ("miss", "database"):
                    fixture.pop(TITLE)
                if case == "missing_words":
                    fixture[TITLE] = dict(entry, words=None)
                if case == "review":
                    from backend import core
                    core._ground_executor = ReviewReplay(entry)
                if case not in ("file", "selected"):
                    CACHE.write_text(json.dumps(fixture, indent=2))
                expected = replay(browser, events, case, i, expected)
            if not selected:
                core._ground_executor.pool.shutdown()
            browser.close()
        finally:
            server.should_exit = True
            thread.join()
            os.chdir(ROOT)


if __name__ == "__main__":
    main()
