# Phase 1 prediction speed

Compared with timing commit 65f8f75 on the personal SQLite ledger. Python 3.12, Node 24, Next development server with Webpack, Chromium and Playwright. Each live group used disposable copies of the library and research files. No production writes. Models, prompts, correction formulas, personalized weights and interval calculation were retained.

## Live Anthropic measurements

Each row is one observation in seconds from submission. The browser measured the component's visible score mark and the successful save response. We also reopened the disposable databases to check inserted rows. Save can precede display because the browser renders asynchronously.

| Scenario | Visible before | Saved before | Visible after | Saved after | Calls before → after | Estimated USD before → after |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| The Tainted Cup, uncached | 7.821 | 13.358 | 7.086 | 7.086 | 5 → 4 | 0.096 → 0.058 |
| The Wager, nonfiction | 4.262 | 7.131 | 2.802 | 2.768 | 4 → 3 | 0.017 → 0.016 |
| Mothtown, legacy hit | — | — | 1.164 | 1.146 | 3 | 0.041 |
| Speaker For The Dead, missing words | — | — | 1.351 | 1.334 | 3 | 0.040 |
| Celestial Kingdom duology, first book | — | — | 55.056 | 55.040 | 8 total | 0.473 total |

The two controlled comparisons capped discovery at one work, disabled background reviews and included optional metadata calls in cost. The uncached fiction display changed from 7.95 to 7.99 between independent model samples. This does not establish a change in accuracy. Nonfiction displayed 8.13 both times. The updated cached run also capped discovery and disabled reviews. Its legacy entry had no author field, so it still used a 1.04 s classifier. The incomplete hit spent 0.95 s estimating length. The series spent 48.60 s searching, with both books saved by 55.32 s. The timed series run preceded the final change to skip an extra series lookup for an already numbered candidate.

The initial unrestricted Mothtown run launched eight candidates. The first visible score took 5.469 s, first save 10.313 s. The harness closed the page after the first save, leaving four confirmed inserts and an incomplete batch. Its 18 observed calls cost about $0.549 combined. The server reported one review completion at 157.17 s including a 146.78 s web call. The stored score went from 6.4693 (rounded components) to 6.3588. See the later live refinement check below.

[Provider calls](prediction-provider-calls.csv) lists 57 HTTP responses including three later refinement calls, all 200, no observed SDK retries. Call grouping uses model, token counts and timing where background calls overlapped. Include two initial browser origin failures and an interrupted series search followed by a successful rerun. Estimated cost **$2.01** including the later refinement check. Assumed per million input/output tokens USD 3/15 for Sonnet 4.6 and 5/25 for Opus 4.8 plus $0.01 per web search. These are planning rates, not a billing statement. The conservative 15/75 calculation including searches is corrected below.

## Offline acceptance checks

Use the setup in [prediction-baseline.md](prediction-baseline.md) with a matching localhost frontend origin. Run the two browser commands sequentially with port 8000 free.

```sh
LEDGER_SELECTED_RUNS=100 python scripts/benchmark_predict.py > /tmp/selected.jsonl
LEDGER_TIMING=1 python scripts/benchmark_predict.py > /tmp/replay.jsonl
python scripts/check_prediction_flows.py
python -m unittest test_prediction_speed test_prediction_trace
```

The selected-work test adds the known author to the disposable Mothtown fixture, submits title and author, and asserts no candidate generation. The offline test server alone increases its rate limit for the loop. After one first request (556 ms visible, 542 ms saved), 100 warm runs had zero failures. The final rendered score took median 113.5 ms, p95 150 ms, maximum 292 ms. Save confirmation took median 95 ms, p95 122 ms, maximum 283 ms. Maximum additional wait after display was 1 ms. These meet both warm targets. Do not generalize to title-only entries or hosted service latency.

The separate ten-case replay checked equal components, rank, WA and interval across cases and checked the stored components. All returned 6.4695. Final run under concurrent test load had a five-hit median of 219 ms visible and 209 ms saved. The original handoff recorded 201/178 ms, so this small mixed replay does not establish a warm speedup. The review outcome appeared at 1595 ms with fixed evidence. Stop checked visible progress within one second. Other browser checks exercised nonfiction, five candidates, a series and forced refresh.

## Behavior and limits

- A snapshot tracks changed entries. Local file writers merge changes under a lock and atomically replace only a changed cache. Unchanged hits preserve the modification time used by correction models. New research carries author metadata. Known conflicting authors are rejected. Older title-only entries cannot independently prove authorship.
- Exact local matches can avoid discovery. A provider-classified single book with an author can skip the list proposer. Keep series, mood and list discovery. The single-sample results suggest measuring discovery separately from the initial research call and treating series lookup as a separate budget. More samples are needed for an uncached service target.
- Saves commit before enrichment. Two metadata workers with 32 outstanding slots per process fill optional fields. The existing review pool waits for the metadata result to preserve series numbering. Late writes check the original tenant, ID and field values atomically. The single-process SQLite path additionally guards against ID reuse. Jobs run in process. Workers on one host share up to 512 status records for 15 minutes in temporary SQLite storage. Worker loss can interrupt jobs. Container replacement or eviction can remove status. The card reports the saved review score separately from the initial prediction.
- Cold process time can include the first fitted word-count term. The earlier isolated profile saw 2.40 s inside that wait on a 2.61 s request. Existing startup already schedules the fit. No math or fit policy changed. Production Postgres and long-run accuracy were not tested.

## Refinement verification

One live Mothtown run with a known author and disposable SQLite data saved at 136 ms and displayed 6.47 at 155 ms. Metadata finished at 7.21 s. The review completed at 122.43 s and Chromium showed 6.50 at 125.80 s. The first To-Read visit initially returned 6.1104 because the legacy migration applied the preference adjustment again. After moving the migration snapshot before insertion, replaying the captured review components on a fresh copy returned 6.4974. No second paid run was required. A first save can incur one-time migration work.

Run `python scripts/check_prediction_reload.py` for the first-save regression and `python -m unittest test_prediction_speed` for process exit, tenant isolation, expiration and stale writes.

## Reader improvements · 21b follow-up

Three uncached fiction requests to the actual FastAPI research route via TestClient in a temporary SQLite copy. Each request used a known title and author, force=true, no grounded upgrade, the existing Opus 4.8 prompt, 800 output token limit and zero retries. All returned HTTP 200 with from_cache=false. These are total endpoint seconds, excluding discovery, browser rendering, saving and background reviews. Other local tests were running concurrently.

| Book | Seconds | Input tokens | Output tokens |
| --- | ---: | ---: | ---: |
| The Tainted Cup | 13.989 | 1693 | 353 |
| Mothtown | 5.232 | 1688 | 322 |
| Piranesi | 5.190 | 1687 | 325 |

The median was 5.232 s. The first request included application warm-up. Provisional engineering targets for a known book with uncached research are a warm-process median below 6 s and a first request below 15 s. Retain the separate one-second save target. Use a larger idle-host sample before setting a percentile guarantee. Do not infer a change in model speed from these different workloads.

Spend reconciliation used the original 57 recorded calls ($2.00655 at the stated rates, $7.35513 under the conservative 15/75 assumption, correcting the earlier under-$7 estimate). The three additional requests used 5,068 input and 1,000 output tokens, about $0.05034 at 5/25. Cumulative estimate $2.05689 or $7.50615 at 15/75, within the $10 ceiling. These are usage estimates only.
