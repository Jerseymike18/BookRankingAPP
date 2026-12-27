"""
test_series_lookup.py — Predict finds a series that exists, and says what it left out
====================================================================================
Regression gate for 2026-12-27: a series the reader already had, one named after its first
book, and one too long to list all came back as "Couldn't find Goodreads entries".
No network: every AI reply here is a fake.
"""
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import anthropic
import httpx
from fastapi.testclient import TestClient

import backend.core as core
import backend.main as bm
import backend.routers.predict as r_predict
import series_lookup as sl

passed = failed = 0


def check(name, cond, detail=""):
    global passed, failed
    passed, failed = passed + bool(cond), failed + (not cond)
    print(f"  [{'PASS' if cond else 'FAIL'}] {name}" + ("" if cond else f"  {detail}"))


class Block:
    type = "text"

    def __init__(self, text):
        self.text = text


class Fake:
    """Answers the router, the Goodreads search and the memory call by what each asks for."""

    def __init__(self, category="series", name="The Zzyqx Cycle", found=(), memory=(), slow=False):
        self.route = {"category": category, "series_name": name if category == "series" else "",
                      "title": name if category == "single" else "", "author": "Test Author",
                      "genre": "Epic Fantasy", "scope": "main"}
        self.found, self.memory, self.slow, self.calls = found, memory, slow, []
        self.messages = self

    def with_options(self, **kw):
        return self

    def create(self, **kw):
        prompt = kw["messages"][0]["content"]
        if "routing a book request" in prompt:
            kind, data = "route", self.route
        elif "tools" in kw:
            kind, data = "search", {"books": self.found, "complete": True, "note": ""}
        elif "Answer from your own knowledge" in prompt:
            kind, data = "memory", {"candidates": self.memory}
        else:
            kind, data = "other", {"candidates": [{"title": "Some Mood Pick", "author": "X", "genre": "Epic Fantasy"}]}
        self.calls.append((kind, kw))
        if kind == "search" and self.slow:
            raise anthropic.APITimeoutError(request=httpx.Request("POST", "https://api.anthropic.com"))
        return type("Msg", (), {"content": [Block(json.dumps(data))], "stop_reason": "end_turn"})()

    def kinds(self):
        return [k for k, _ in self.calls]


def book(n, title):
    return {"title": title, "author": "Test Author", "series": "The Zzyqx Cycle",
            "series_number": n, "kind": "novel", "genre": "Epic Fantasy"}


FOUR = [book(i, t) for i, t in enumerate(
    ["Zzyqx Rising", "Zzyqx Falling", "Zzyqx Burning", "Zzyqx Ending"], 1)]
GENRES = ["Epic Fantasy", "Cozy"]


def run(fake, request="The Zzyqx Cycle", have=(), **kw):
    ordinary = []
    result, is_series = sl.discover(
        core, fake, request, GENRES, list(have),
        lambda llm: ordinary.append(llm) or {"candidates": [], "note": "ordinary", "sources": []}, **kw)
    return [b["title"] for b in result["candidates"]], result["note"], is_series, ordinary


# 1. the reader already has it
titles, note, is_series, _ = run(Fake(found=FOUR), have=[b["title"] for b in FOUR])
check("a series fully on the shelves says so", titles == [] and is_series
      and "You already have The Zzyqx Cycle" in note and "all 4" in note and "Couldn't" not in note, note)
titles, note, *_ = run(Fake(found=FOUR), have=["zzyqx rising"])
check("books the reader has are left out and counted", titles == [b["title"] for b in FOUR[1:]]
      and note.startswith("Left out 1 book you've"), note)

# 2. a series named after a book
f = Fake(category="single", name="Zzyqx Rising", found=FOUR)
check("'A series' + a book's name searches for the series", len(run(f, as_series=True)[0]) == 4)
f = Fake(category="single", name="Zzyqx Rising", found=FOUR)
_, _, is_series, ordinary = run(f)
check("without it, the ordinary single-book route runs", not is_series and len(ordinary) == 1)
again = core._rp._classify_request("x", ordinary[0], "m")
check("the ordinary route reuses the router's answer", again["is_single_book"] and f.kinds() == ["route"])
_, _, is_series, ordinary = run(Fake(category="other"), "3 cozy mysteries", as_series=True)
check("a mood request stays a mood request", not is_series and len(ordinary) == 1)

# 3. the search failed, found nothing, or was cut off
for label, kw in (("nothing", {}), ("a timeout", {"slow": True})):
    f = Fake(memory=FOUR, **kw)
    titles, note, *_ = run(f)
    check(f"{label} from the search falls back to memory, labelled", len(titles) == 4
          and note == sl.MEMORY_NOTE and f.kinds() == ["route", "search", "memory"], f"{f.kinds()} {note}")
check("the memory list can hold a long series", len(run(Fake(memory=[
    book(i, f"Zzyqx {i}") for i in range(1, 42)]))[0]) == 41)
f = Fake(found=FOUR)
run(f)
check("the search has room for a long answer", f.calls[1][1]["max_tokens"] == sl.SEARCH_MAX_TOKENS)
_, note, *_ = run(Fake())
check("nothing anywhere -> says it couldn't find it", "Couldn't find a series called" in note, note)

# 4. only the part that was asked for
prequel = [book(0, "Zzyqx Before")] + FOUR
for request, want in (("The first 2 books of The Zzyqx Cycle", FOUR[:2]), ("first three Zzyqx", FOUR[:3]),
                      ("books 2-3 of Zzyqx", FOUR[1:3]), ("Zzyqx books 3 and 4", FOUR[2:]),
                      ("The Zzyqx Cycle", prequel), ("The First Zzyqx", prequel)):
    got = run(Fake(found=prequel), request)[0]
    check(f"'{request}'", got == [b["title"] for b in want], str(got))

# 5. the same book, spelled differently
for mine, theirs, same in (
        ("Lightbringer", "Light Bringer", True), ("The Final Empire", "Mistborn: The Final Empire", True),
        ("Mistborn: The Final Empire", "The Final Empire", True), ("Dune: Messiah", "Dune Messiah", True),
        ("An Army at Dawn", "An Army at Dawn: The War in North Africa, 1942-1943", True),
        ("Red Rising", "Red Rising (Red Rising, #1)", True), ("Thrawn", "Thrawn: Treason", False),
        ("Magician: Apprentice", "Magician: Master", False), ("Dune", "Dune Messiah", False)):
    check(f"{mine!r} {'is' if same else 'is not'} {theirs!r}",
          (run(Fake(found=[book(1, theirs)]), have=[mine])[0] == []) == same)

# 6. through both routes
orig = (core._rp.get_client, core._DISCOVER_DEADLINE_S, r_predict._DISCOVER_FALLBACK_S, sl.route)
try:
    with TestClient(bm.app) as tc:
        for path in ("/api/discover/candidates", "/api/nonfiction/discover/candidates"):
            core._rp.get_client = lambda *a, **k: Fake(category="single", name="Zzyqx Rising", found=FOUR)
            r = tc.post(path, json={"request": "Zzyqx Rising", "series": True}).json()
            check(f"{path} returns the series", len(r.get("candidates", [])) == 4
                  and [c["series_number"] for c in r["candidates"]] == [1, 2, 3, 4], str(r)[:200])
        check("nonfiction candidates keep their genre", {c["genre"] for c in r["candidates"]} == {"Nonfiction"})

        fake = Fake(memory=FOUR)
        core._rp.get_client = lambda *a, **k: fake
        search = core._rp._generate_series_candidates
        core._rp._generate_series_candidates = lambda *a, **k: time.sleep(4)
        core._DISCOVER_DEADLINE_S, r_predict._DISCOVER_FALLBACK_S = 2.0, 1.0
        try:
            r = tc.post("/api/discover/candidates", json={"request": "The Zzyqx Cycle"}).json()
        finally:
            core._rp._generate_series_candidates = search
        check("a hung search still lists the series", len(r.get("candidates", [])) == 4
              and r["note"] == sl.MEMORY_NOTE, str(r)[:200])
finally:
    core._rp.get_client, core._DISCOVER_DEADLINE_S, r_predict._DISCOVER_FALLBACK_S, sl.route = orig

print(f"\n{passed}/{passed + failed} passed")
sys.exit(1 if failed else 0)
