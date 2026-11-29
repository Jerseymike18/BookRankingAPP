"""
test_discover_topup.py — Discover tops up a list whose picks were all filtered (offline)
=====================================================================================
Regression gate for 2026-11-29: "3 soft scifi books" returned nothing, because the
model's three picks (Le Guin, Ishiguro, Chambers) were all already read or saved,
the generator dropped them, and with an inferred count it never asked again.
discover_fallback.requested_count / top_up fill the gap. No network: fake client.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import discover_fallback as df

passed = failed = 0


def check(name, cond, detail=""):
    global passed, failed
    if cond:
        passed += 1
        print(f"  [PASS] {name}")
    else:
        failed += 1
        print(f"  [FAIL] {name}  {detail}")


class _Msg:
    def __init__(self, text):
        self.content = [type("B", (), {"text": text})()]


class FakeClient:
    def __init__(self, reply):
        self.reply, self.prompts = reply, []
        self.messages = self

    def create(self, **kw):
        self.prompts.append(kw["messages"][0]["content"])
        return _Msg(self.reply)


# requested_count
check("digit count", df.requested_count("3 soft scifi books") == 3)
check("word count", df.requested_count("five cozy mysteries") == 5)
check("no count", df.requested_count("something uplifting") is None)
check("capped", df.requested_count("40 thrillers") == df.FALLBACK_MAX)
check("zero is no count", df.requested_count("0 books") is None)

# top_up: filters read/saved + dups, keeps genres honest, stops at `want`
reply = json.dumps({"candidates": [
    {"title": "The Left Hand of Darkness", "author": "Ursula K. Le Guin", "genre": "Science Fiction (Soft)"},
    {"title": "Piranesi", "author": "Susanna Clarke", "genre": "Made Up Genre"},
    {"title": "piranesi", "author": "Susanna Clarke", "genre": "Science Fiction (Soft)"},
    {"title": "The Dispossessed", "author": "Ursula K. Le Guin", "genre": "Science Fiction (Soft)"},
    {"title": "Station Eleven", "author": "Emily St. John Mandel", "genre": "Science Fiction (Soft)"},
]})
client = FakeClient(reply)
out = df.top_up("3 soft scifi books", ["Science Fiction (Soft)"],
                ["The Left Hand of Darkness", "Never Let Me Go"], 2, client, "m")
titles = [c["title"] for c in out]
check("already-read title dropped", "The Left Hand of Darkness" not in titles, str(titles))
check("in-batch duplicate dropped", titles.count("Piranesi") + titles.count("piranesi") == 1, str(titles))
check("stops at want", len(out) == 2, str(titles))
check("unknown genre -> None", out[0]["genre"] is None, str(out[0]))
check("prompt names every title to skip",
      "- The Left Hand of Darkness" in client.prompts[0] and "- Never Let Me Go" in client.prompts[0])
check("prompt asks for the shortfall", "Suggest 2 DIFFERENT books" in client.prompts[0])

# an unreadable reply is an empty top-up, not a crash
check("bad reply -> []", df.top_up("x", [], [], 3, FakeClient("not json"), "m") == [])

print(f"\n{passed} passed, {failed} failed")
sys.exit(1 if failed else 0)
