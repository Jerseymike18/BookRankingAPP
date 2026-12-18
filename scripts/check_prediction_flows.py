"""Offline browser integration checks. Same environment as benchmark_predict.py."""
import json
import os
import re
from pathlib import Path
import shutil
import sqlite3
import sys
import tempfile
import threading

from playwright.sync_api import expect, sync_playwright
from benchmark_predict import CACHE, ROOT, TITLE, prepare, serve


def check(browser, case, count):
    page = browser.new_page(viewport={"width": 390, "height": 844}) if case == "mood" else browser.new_page()
    page.set_default_timeout(16000)
    page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(
        ("http://localhost:3000/", "http://localhost:8000/")) else r.abort())
    page.add_init_script("sessionStorage.setItem('ledger.timing', '1')")
    page.goto("http://localhost:3000/predict")
    page.locator('[placeholder*="recommend 5"]').wait_for()
    if case == "nonfiction":
        page.locator('button[aria-haspopup="menu"]').filter(has_text="Book Prediction").click()
        page.get_by_role("menuitemradio", name="Nonfiction", exact=False).click()
    box = page.locator('textarea[placeholder^="e.g."]')
    if case == "retry":
        page.route("**/api/recommendations", lambda route: route.abort(), times=1)
    saves = []
    if case == "lost":
        def lose_response(route):
            response = route.fetch()
            saves.append(response.json())
            if len(saves) == 1:
                route.abort()
            else:
                route.fulfill(response=response)
        page.route("**/api/recommendations", lose_response)
    if case == "reload":
        token = "a" * 32

        def queue_review(route):
            response = route.fetch()
            saves.append(response.status)
            route.fulfill(response=response, json={**response.json(), "review_id": token})

        page.route("**/api/recommendations", queue_review)
        page.route("**/api/prediction-reviews/" + token, lambda r: r.fulfill(
            headers={"Access-Control-Allow-Origin": "http://localhost:3000",
                     "Access-Control-Allow-Credentials": "true"},
            json={"status": "updated", "wa": 7.25}))
    held = []
    if case == "mood":
        def delay_first(route):
            if route.request.post_data_json["title"].endswith("fixture 0"):
                held.append(route)
            else:
                route.fallback()
        page.route("**/api/predict/research", delay_first)
    box.fill(case)
    box.press("Control+Enter")

    def wait(stage, n=1):
        page.wait_for_function(f"performance.getEntriesByName('ledger.{stage}').length === {n}")

    try:
        if case == "stop":
            wait("discover.start")
            page.get_by_text("Finding books…", exact=True).first.wait_for(timeout=1000)
            assert page.evaluate("""performance.now() -
                performance.getEntriesByName('ledger.fiction.submit')[0].startTime < 1000""")
            page.get_by_role("button", name="Stop", exact=True).first.click()
            wait("discover.cancelled")
            assert not page.evaluate("performance.getEntriesByName('ledger.save.start').length")
        else:
            if case in ("retry", "lost"):
                page.get_by_role("button", name=re.compile("^Save 1 to")).click()
            if case == "mood":
                wait("save.ok", count - 1)
                held.pop().fallback()
            wait("save.ok", count)
            wait("score.visible", count)
            for stage in ("score.ok", "save.ok", "score.visible"):
                ids = page.evaluate(f"performance.getEntriesByName('ledger.{stage}').map(m=>m.detail.candidate)")
                assert sorted(ids) == list(range(1, count + 1))
            if case == "mood":
                page.get_by_role("button", name="View predictions (5)").click()
                assert page.locator("h2:focus").count() == 1
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            table = "nonfiction_recommendations" if case == "nonfiction" else "recommendations"
            with sqlite3.connect("books.db") as db:
                assert db.execute(f"SELECT count(*) FROM {table} WHERE title LIKE ?",
                                  (case + " fixture %",)).fetchone()[0] == count
            if case == "lost":
                assert len(saves) == 2 and saves[0]["ok"] and saves[1]["replayed"]
                page.route("**/api/recommendations/*", lambda route: route.abort(), times=1)
                page.get_by_role("button", name="Undo", exact=True).first.click()
                page.get_by_text("Removal unconfirmed", exact=False).first.wait_for()
                with sqlite3.connect("books.db") as db:
                    assert db.execute("SELECT count(*) FROM recommendations WHERE title LIKE 'lost fixture %'").fetchone()[0] == 1
            if case in ("retry", "lost"):
                with page.expect_response(lambda r: r.request.method == "DELETE" and r.ok):
                    page.get_by_role("button", name="Undo", exact=True).first.click()
                with sqlite3.connect("books.db") as db:
                    assert not db.execute("SELECT 1 FROM recommendations WHERE title LIKE ?", (case + " fixture %",)).fetchone()
            if case == "reload":
                page.get_by_text("review queued", exact=False).first.wait_for()
                page.reload()
                page.get_by_text("review score 7.25", exact=False).first.wait_for()
                assert saves == [200]
            if case == "series":
                page.locator("[data-flip] .app-row").first.click()
                page.get_by_role("button", name="Re-predict", exact=True).first.click()
                wait("refresh.ok")
                wait("score.visible", count + 1)
        print(case, "passed", file=sys.__stdout__, flush=True)
    finally:
        page.close()


def fill_scores(page):
    # Genre rules can hide fields after hydration. Re-query the remaining inputs.
    blank = page.locator('input[aria-label$=" score"]:placeholder-shown:not([readonly])')
    blank.first.wait_for()
    for _ in range(40):
        if not blank.count():
            return
        blank.first.fill("8")
    raise AssertionError("Score inputs did not settle")


def check_reveal(browser, width):
    """Exercise the confirmation with fixed responses, without adding a real book."""
    page = browser.new_page(viewport={"width": width, "height": 844})
    page.set_default_timeout(12000)
    origin = "http://localhost:3000"
    api = "http://localhost:8000"
    headers = {"Access-Control-Allow-Origin": origin, "Access-Control-Allow-Credentials": "true"}

    def intercept(route):
        req = route.request
        if req.url == api + "/api/books" and req.method == "POST":
            return route.fulfill(headers=headers, json={"ok": True, "standing": {"wa": 8, "rank": 2, "of": 3}})
        if req.url == api + "/api/delta-log":
            return route.fulfill(headers=headers, json={"entries": [{
                "title": "Reveal fixture", "forecast_source": "live", "pred_wa": 7.25, "act_wa": 8,
            }]})
        if req.url.startswith((origin + "/", api + "/")) and req.method == "GET":
            return route.continue_()
        return route.abort()

    page.route("**/*", intercept)
    page.goto(origin + "/add-book")
    page.get_by_placeholder("Book title").fill("Reveal fixture")
    page.get_by_placeholder("Author name").fill("Fixture")
    fill_scores(page)
    page.get_by_text("Add book to ledger", exact=True).click()
    page.get_by_text("Show forecast and rating").click()
    page.get_by_text("Forecast at finish 7.25").wait_for()
    page.get_by_text("Rating on record 8.00").wait_for()
    page.close()
    print("reveal passed", width, flush=True)


def check_reading_journey(browser, width, title):
    """Use the synthetic mood books already saved in this disposable ledger."""
    page = browser.new_page(viewport={"width": width, "height": 844})
    page.set_default_timeout(20000)
    web, api = "http://localhost:3000", "http://localhost:8000"
    page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(
        (web + "/", api + "/")) else r.abort())

    def tap(label):
        page.get_by_text(label, exact=True).filter(visible=True).first.click()

    def queue():
        return page.request.get(api + "/api/queue").json()["titles"]

    try:
        page.goto(web + "/stats")
        tap("Reading")
        page.locator('a[href^="/read-queue"]:visible').first.click()
        query = page.get_by_placeholder("Title, series, author or tag…")
        query.fill(title)
        tap(title)
        tap("Compare with another book")
        page.get_by_role("textbox", name="Search books to compare").fill("mood fixture 4")
        page.locator('[role="dialog"] button.app-row').first.click()
        before = queue()
        page.get_by_role("button", name="Add to Up Next for " + title).click()
        page.get_by_text(f"Up Next #{len(before) + 1}", exact=True).first.wait_for()
        assert queue() == before + [title]
        tap("Back to the book")
        assert query.input_value() == title
        tap("Rank it")
        expect(page.get_by_placeholder("Book title")).to_have_value(title)
        expect(page.get_by_placeholder("Author name")).to_have_value("Fixture")
        fill_scores(page)
        tap("Add book to ledger")
        tap("Show forecast and rating")
        page.get_by_text("Forecast at finish", exact=False).first.wait_for()
        page.get_by_text("Rating on record", exact=False).first.wait_for()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        print("reading journey passed", width, file=sys.__stdout__, flush=True)
    finally:
        page.close()


def main():
    os.environ["LEDGER_TIMING"] = "1"
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        prepare(Path(tmp))
        entry = json.loads(CACHE.read_text())[TITLE]
        server, thread = serve([], entry)
        from backend import core
        release = threading.Event()

        def discover(request, *args, **kw):
            if request == "stop":
                release.wait(10)
            n = {"mood": 5, "retry": 1, "lost": 1, "reload": 1}.get(request, 2)
            return {"sources": ["fixture"] if request == "series" else [],
                    "candidates": [dict(title=f"{request} fixture {i}", author="Fixture",
                                        genre=entry["genre"]) for i in range(n)]}

        core._rp.generate_candidates = discover
        core._nr.discover_nonfiction_candidates = lambda *a, **kw: [
            dict(title="nonfiction fixture 1", author="Fixture", genre="Nonfiction")]
        core._nr.research_nonfiction_components = lambda *a, **kw: (
            dict.fromkeys(core._nr.NONFICTION_COMPONENTS, 7.0), "medium")
        core._hybrid.HYBRID_SOURCING_DEFAULT = False
        core._repred.repredict_one = lambda *a, **kw: {"changed": False}
        try:
            browser = p.chromium.launch(executable_path=shutil.which("chromium"))
            for case, count in [("stop", 0), ("retry", 1), ("lost", 1), ("reload", 1), ("nonfiction", 1), ("mood", 5), ("series", 2)]:
                check(browser, case, count)
                release.set()
            for width in (390, 1366):
                check_reveal(browser, width)
            # Keep the real finish and forecast write, disable external peer research.
            core._repred = None
            for i, width in enumerate((390, 1366)):
                check_reading_journey(browser, width, f"mood fixture {i}")
            browser.close()
        finally:
            release.set()
            server.should_exit = True
            thread.join()
            os.chdir(ROOT)


if __name__ == "__main__":
    main()
