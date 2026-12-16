# Phase 1 · Personal Predict timing

Offline replay at `88d6718` using the committed SQLite library and research for
Mothtown by Caroline Hardaker. Run from a clean checkout with a local frontend
(no hosted settings), Python 3.12, Node 24 and Chromium. Leave port 8000 free.
Install requirements plus Playwright in a virtual environment. Use system
Chromium or run `playwright install chromium`.

```sh
(cd frontend && npm ci && npm run dev -- -H localhost)
# In a second terminal at repository root
python scripts/benchmark_predict.py > trace.jsonl
```

The script runs in a separate process and copies backend code, data and caches
to a temporary directory before importing the app. It replaces candidate
generation, new research and word estimation with fixed responses. Series
and blurb calls encounter an offline client. No provider timings are implied.
The final case runs the real review worker with the same raw scores as evidence.
Each run uses a fresh page in the same browser and backend process. Startup
warms the engine and schedules a background fit. The first submission therefore
measures a first prediction after page load, excluding process boot and navigation.

Times are milliseconds from Ctrl+Enter. Each line groups one candidate with its
run ID. Calls are ordered attempts, including HTTP status or fetch errors.
Response end uses a cloned JSON body, so the app can start its next request
before the observer finishes parsing. Saved requires an OK response and a
separate SQLite connection verifying the row and components. Visible samples
the first animation frame with the final two-decimal value in a rendered card.
This is a DOM approximation, not a pixel measurement. Backend spans may nest
or overlap with startup work. Do not sum them. A null review visibility time
means the card has no identifiable final review event.

## Results

Ten completed submissions, zero failures. Each cell gives median / slowest
for repeats or the single observation otherwise. All predicted 6.4695 and
matched the first response's components, rank and interval.

| Scenario | n | Visible score (ms) | Confirmed save (ms) |
| --- | ---: | ---: | ---: |
| First file hit | 1 | 2151 | 2118 |
| Repeat file hit | 5 | 201 / 251 | 178 / 220 |
| Miss with fixture | 1 | 198 | 199 |
| Database only | 1 | 236 | 201 |
| Missing words with fixture | 1 | 212 | 187 |
| File hit with review | 1 | 238 | 212 |

On the first run, discovery occupied about 1,800 ms even with candidate
generation stubbed. Startup activity overlapped it. This does not isolate
a cause. Repeat medians were 39 ms for discovery, 69 ms for research and
75 ms for save. The SQLite write took a median 3 ms. Every repeat rewrote
the cache (median 15 ms) and rebuilt correction models. Save confirmation
usually preceded the end of the score animation.

The worker waited 0.63 ms and ran for 44.66 ms. With identical inputs it
reported a change from 6.4693 to 6.4695. The API rounds components to two
decimals before the browser saves them, while the worker uses more precision.
Both display as 6.47. The card still said reviews were refining after completion.
A changed database value alone cannot establish a visible improvement.

## Verification after adding tracing

All ten traced replays retained 6.4695. Thirty server requests matched the
ten browser run IDs, with the expected file, database and miss paths. The
extended offline checks passed for both shelves, Stop, concurrent scoring,
series and forced refresh. These checks ran alongside other tests, so their
times are unsuitable for comparing speed to the original baseline.

Remaining measurements are ordinary provider latency, final review visibility
and enough production-build samples to assess the p95 targets.

## Opt-in timing in the personal app

The results above are the original baseline. The new browser timer watches
the score badge on the card header, including collapsed results. The original
animation timer is still reported separately by the single-title script.
Both measure rendered DOM, including cards below the fold. Neither confirms
that the reader actually saw a card.

For an ordinary local session start the usual backend with `LEDGER_TIMING=1`
and info logging. In the Predict tab's developer console run
`sessionStorage.setItem("ledger.timing", "1")`. Only use this on a trusted
local instance. A normal prediction can incur provider charges. Timing itself
makes no extra research requests. To inspect the current page's marks use

```js
console.table(performance.getEntriesByType("mark")
  .filter(m => m.name.startsWith("ledger."))
  .map(m => ({stage: m.name, ...m.detail})))
```

Remove the tab setting with `sessionStorage.removeItem("ledger.timing")`.
Reload to clear the page's performance entries. Unset the server flag and
restart to disable server tracing. The new timing events omit request bodies,
titles, authors and account IDs. Normal application logs may still contain
personal information. Keep raw logs local.

- Match the browser run UUID and candidate number to server lines prefixed
  `ledger `. Zero denotes a run-level or standalone operation. Each HTTP call
  gets a separate server request ID. The first traced request flag does not
  imply a cold engine.
- Browser times start when the action is accepted. Compare `score.visible`
  and `save.ok` independently. Use the earliest badge for time to first score.
  A cancelled browser call can still complete on the server.
- Server `offset_ms` is relative to receipt of that request. Stage `ms` is
  duration. Provider attempts and response headers cover clients built by
  `research_predict.get_client`. A header timing excludes body processing.
  Separate provider clients, including review research, can lack these events.
- A worker's `review_finished` is backend evidence only. The existing card
  does not receive a final background outcome. Leave visible refinement time
  missing until the status work delivers a correlated update.

With the same local frontend as above, run these sequentially on a free
backend port. Each script starts and shuts down its own disposable backend.

```sh
LEDGER_TIMING=1 python scripts/benchmark_predict.py > traced.jsonl
python scripts/check_prediction_flows.py
python test_prediction_trace.py
```

The second script tests Stop during discovery, nonfiction, five concurrent
mood candidates, a two-book series and a forced refresh. It substitutes the
provider outputs, including the series list, and stubs the secondary saved
refresh. It exercises real score and save APIs and verifies row counts.
The third script checks malformed IDs, concurrent worker isolation, error
privacy and simulated retry headers.
