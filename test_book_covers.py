"""
test_book_covers.py — offline gate for the cover resolver (book_covers.py)
=========================================================================
No network: every upstream lookup is a fake. Checks key normalization, the
hit/miss/unreachable caching rules, the per-call fetch cap, and that the shared
store is only touched when `shared=True` (local SQLite must never write app_state).
"""
import book_covers as bc

passed = failed = 0


def check(name, cond):
    global passed, failed
    if cond:
        passed += 1
        print(f"[PASS] {name}")
    else:
        failed += 1
        print(f"[FAIL] {name}")


# 1. key normalization
check("key ignores case/accents/punctuation",
      bc.cover_key("The Name of the Wind!", "Patrick  Rothfuss")
      == bc.cover_key("the name of the wind", "patrick rothfuss"))
check("key folds accents", bc.cover_key("Café", "") == bc.cover_key("cafe", ""))

# 2. hit cached, miss cached, unreachable not cached
bc._reset_for_tests()
calls = []
answers = {"A": "https://x/a.jpg", "B": bc._MISS, "C": None}


def fake(t, a):
    calls.append(t)
    return answers[t]


r = bc.resolve_many([("A", "x"), ("B", "x"), ("C", "x")], fetch=fake)
check("hit returns url", r["covers"][bc.cover_key("A", "x")] == "https://x/a.jpg")
check("miss returns None", r["covers"][bc.cover_key("B", "x")] is None)
check("unreachable returns None", r["covers"][bc.cover_key("C", "x")] is None)
calls.clear()
bc.resolve_many([("A", "x"), ("B", "x"), ("C", "x")], fetch=fake)
check("only the unreachable book is re-fetched", calls == ["C"])

# 3. duplicates collapse, fetch cap → pending
bc._reset_for_tests()
calls.clear()
books = [(f"T{i}", "a") for i in range(10)] + [("T0", "a")]
r = bc.resolve_many(books, max_fetch=4, fetch=lambda t, a: (calls.append(t), "u")[1])
check("fetch cap respected", len(calls) == 4)
check("rest reported pending", len(r["pending"]) == 6)

# 4. shared store only when shared=True
bc._reset_for_tests()
puts, loads = [], []
store_put = lambda k, v, ttl_s=None: puts.append((k, v, ttl_s))
store_load = lambda p: (loads.append(p), {})[1]
bc.resolve_many([("A", "x")], shared=False, store_put=store_put, store_load=store_load,
                fetch=fake)
check("local mode never touches the store", not puts and not loads)

bc._reset_for_tests()
bc.resolve_many([("A", "x"), ("B", "x"), ("C", "x")], shared=True,
                store_put=store_put, store_load=store_load, fetch=fake)
check("shared mode warms once", loads == ["cover:"])
check("hit stored permanently", ("cover:" + bc.cover_key("A", "x"), "https://x/a.jpg", None) in puts)
check("miss stored with expiry", any(k.endswith(bc.cover_key("B", "x")) and v == bc._MISS and t
                                     for k, v, t in puts))
check("unreachable never stored", not any(k.endswith(bc.cover_key("C", "x")) for k, _, _ in puts))

# 5. warm loads shared rows into the local cache
bc._reset_for_tests()
calls.clear()
r = bc.resolve_many([("Z", "q")], shared=True, store_put=store_put,
                    store_load=lambda p: {"cover:" + bc.cover_key("Z", "q"): "https://z"},
                    fetch=fake)
check("warmed row served without fetching", not calls and
      r["covers"][bc.cover_key("Z", "q")] == "https://z")

# 6. browser reports: strict URL shape, first writer wins, misses never overwrite
bc._reset_for_tests()
puts.clear()
good = "https://covers.openlibrary.org/b/id/123-M.jpg"
n = bc.record_reported([("R", "x", good, 2), ("Evil", "x", "https://evil.example/x.jpg", 2),
                        ("Js", "x", "javascript:alert(1)", 2)],
                       shared=True, store_put=store_put, store_load=lambda p: {})
check("only the Open Library URL is stored", n == 1 and len(puts) == 1)
n = bc.record_reported([("R", "x", "https://covers.openlibrary.org/b/id/999-M.jpg", 2)],
                       shared=True, store_put=store_put, store_load=lambda p: {})
check("a known cover is never replaced", n == 0 and
      bc.resolve_many([("R", "x")], max_fetch=0)["covers"][bc.cover_key("R", "x")] == good)
n = bc.record_reported([("R", "x", "", bc.SEARCH_VERSION)], store_load=None)
check("a miss never overwrites a hit", n == 0)
n = bc.record_reported([("M", "x", "", bc.SEARCH_VERSION)])
check("a miss fills an unknown key", n == 1 and
      bc.resolve_many([("M", "x")], max_fetch=0)["covers"][bc.cover_key("M", "x")] is None)
r = bc.resolve_many([("Unknown", "x")], max_fetch=0, fetch=fake)
check("cache-only mode defers unknowns to the browser",
      r["pending"] == [bc.cover_key("Unknown", "x")] and not r["covers"])

# 7. search versioning: an older search's "no cover" is retried, covers are kept
bc._reset_for_tests()
calls.clear()
old_rows = {"cover:" + bc.cover_key("Old", "x"): "",            # v1 miss
            "cover:" + bc.cover_key("Hit", "x"): "https://x/h.jpg"}
r = bc.resolve_many([("Old", "x"), ("Hit", "x")], shared=True, max_fetch=0,
                    store_load=lambda p: old_rows)
check("an older-search miss is retried", r["pending"] == [bc.cover_key("Old", "x")])
check("a stored cover survives a version bump",
      r["covers"][bc.cover_key("Hit", "x")] == "https://x/h.jpg")
n = bc.record_reported([("Stale", "x", "", 1)])
check("a stale browser's miss is not stored", n == 0)
n = bc.record_reported([("Stale", "x", "https://covers.openlibrary.org/b/id/5-M.jpg", 1)])
check("a stale browser's hit is still stored", n == 1)

# 8. search v3: Apple artwork URLs are accepted in exactly one shape
bc._reset_for_tests()
apple = ("https://is1-ssl.mzstatic.com/image/thumb/Publication211/v4/ff/5b/6c/"
         "ff5b6cfe-afd2-c7f5-fced-7f0ca7ae33ff/9780765399953.jpg/400x600bb.jpg")
n = bc.record_reported([("A1", "x", apple, bc.SEARCH_VERSION),
                        ("A2", "x", apple.replace("400x600bb", "100x100bb"), bc.SEARCH_VERSION),
                        ("A3", "x", "https://is1-ssl.mzstatic.com.evil.example/x/400x600bb.jpg", bc.SEARCH_VERSION)])
check("Apple 400x600 artwork is stored, other shapes are not", n == 1)
check("apple_artwork resizes the 100px URL",
      bc.apple_artwork(apple.replace("400x600bb", "100x100bb")) == apple)
check("same_title ignores subtitle and (Unabridged)",
      bc.same_title("The Way of Edan: The Edan Trilogy, Book One (Unabridged)", "The Way of Edan"))
check("same_title rejects a different book", not bc.same_title("Dream A Carnal Dream", "A Succession of Bad Days"))
check("a v2 miss is retried under v3", not bc._is_current("none:v2"))

print(f"\n{passed}/{passed + failed} passed")
raise SystemExit(1 if failed else 0)
