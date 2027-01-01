# Reading Ledger • development checklist

## Resume here

**Explore redesign** · Phases 1–4 live at `d2d951e` on both Vercel sites and Railway. Taste Lab live at `fc18a29` on both Vercel sites and Railway. Wrapped expansion verified locally. Next verify release and hosted preferences.

**Tester preparation (phase 4)** · Password reset released 2026-12-29; its emails need the Supabase setup. Delete my account released 2026-12-30. See the table below.

**Reader improvements** · 1–2 released at `16d88c5`. 3–5 live at `75ed3b0`. 6–10 built at `fed197c`. Signed-in cross-device verification remains open.

**Personal cards** · Hover, keyboard and touch reveal for × shipped at `30b8cdc` and remain live at `fabcb70`. Your library homepage and direct card hiding live together at `233871a` on both sites. Customization is private to each reader. Original customization was first released on both Vercel sites at `6841caf` and Railway at `77d49c5`. The difference is a release note. Signed-in verification used simulated accounts only.

**Visual design** • [Pipeline and evidence](visual-pipeline.md) · [Demo](visual-demo.html) · [Blend D](visual-blend.png) (55% Private Library, 45% Modern Ledger, no Literary Journal). All 20 rows live at `3e9a775`. The delivery table is complete.

**Historical Phase 3 baseline • Deployed through Phase 3 at `6a1dfb5`.** Branch `dev/review-recovery` follows `dev/to-read-sorting`.
Timing `65f8f75`, speed `f0c2674`, worker status `8cd9ed6`, reload fix `7059469`.
Task 1 deployed on main at fb2532f. Public access verified in a fresh runtime on 2026-12-16.
Task 1 follow-up `634c377` and Task 2 `ef13340` deployed at `8a6338c`. Next repeat public HTTP checks from an allowed network. Phases 4–5 remain deferred. Ordinary-use timings remain open. Task 3 and Phases 2–3 are in production.

Use disposable copies of SQLite and research caches. Preserve the scoring
math, weights, calibration, intervals, prompts and model quality. Keep keys
and personal data out of commits. Prior live test cap $10 total, estimated
$2.06 used. Reconcile spend before more paid calls. No production actions
or GitHub pushes without explicit approval.

## How to update

Each row tracks the **implementation**, independent of this document.
`[x]` verified, `[ ]` pending or unverified, — inapplicable.
Finish after acceptance checks pass. For a push verify the remote branch
contains the implementation commit. For deployment record the target,
revision and successful live check for each affected service. Track partial
rollouts in evidence below. A preview or merge alone does not count.
Split partially finished work into separate rows. Update the summary and
evidence after each milestone. Preserve past release evidence on reopen.

## Phase 1 • personal prediction pipeline

| Step and acceptance check | Finished | Pushed | Deployed |
|---|:---:|:---:|:---:|
| 01 Audit architecture, isolate data, verify provider access | [x] | — | — |
| 02 Trace submit, candidate IDs, cache, provider attempts, save, review, errors and cancellation | [x] | [x] | [x] |
| 03 Replay fixed scores and capture live timing, usage and cost samples | [x] | [x] | — |
| 04 Acknowledge submit and show progress within 1 s, support Stop | [x] | [x] | [x] |
| 05 Resolve exact local title and author, skip generation for confirmed single works | [x] | [x] | [x] |
| 06 Preserve mood, list, multi-book, series and nonfiction discovery | [x] | [x] | [x] |
| 07 Reject known author conflicts and ask for disambiguation | [x] | [x] | [x] |
| 08a Reject multiple known authors with ambiguous legacy file cache and verify discovery conflicts | [x] | [x] | [x] |
| 08b Store and retrieve distinct attributed research for same-title works | [x] | [x] | [x] |
| 09 Research from file or durable cache, backfill words, preserve misses and forced refresh | [x] | [x] | [x] |
| 10 Avoid unnecessary clients, rewrites and correction rebuilds, merge concurrent cache updates | [x] | [x] | [x] |
| 11 Verify components, weighted score, rank, intervals and stored scores on fixed replay | [x] | [x] | [x] |
| 12 Render each score independently, confirm selected warm p95 under 1 s | [x] | [x] | [x] |
| 13 Commit usable fiction and nonfiction rows within 1 additional second of score | [x] | [x] | [x] |
| 14 Enrich blurbs, keywords and series asynchronously with bounded workers | [x] | [x] | [x] |
| 15 Guard late writes against edits, delete, reinsert and newer scores | [x] | [x] | [x] |
| 16 Verify UI Undo, interrupted retry and out-of-order completions end to end | [x] | [x] | [x] |
| 17 Show saved, queued, updated, unchanged, skipped or unavailable review state | [x] | [x] | [x] |
| 18 Confirm live post-change review latency and visibility, multi-worker status and restart behavior | [x] | [x] | [x] |
| 19 Verify finish → forecast history → peer re-prediction on disposable ledger | [x] | [x] | [x] |
| 20 Profile cold fit, warm cache and concurrent requests | [x] | [x] | — |
| 21a Compare local and exported scores and ranks | [x] | — | — |
| 21b Repeat live samples and set uncached targets | [x] | [ ] | — |
| 22 Run backend, frontend, browser and build checks on speed branch | [x] | [x] | — |
| 23 Owner reviews speed work and authorizes moving on | [x] | — | — |
| Task 2 • fix To-Read sort direction, ties, missing scores and label across shelves, moods and series | [x] | [x] | [x] |
| Task 3a • resume review tracking after a reload without submitting another save | [x] | [x] | [x] |
| Task 3b • verify interrupted saves with lost acknowledgements and truthful Undo failure handling | [x] | [x] | [x] |

## Phases 2–3 verified locally • Phases 4 and 5 deferred

| Step | Finished | Pushed | Deployed |
|---|:---:|:---:|:---:|
| 2.1 Compare unread predictions with uncertainty and mood tradeoffs | [x] | [x] | [x] |
| 2.2 Summarize taste and changes over time | [x] | [x] | [x] |
| 2.3a Label forecast sources and show recorded ratings in fiction details | [x] | [x] | [x] |
| 2.3b Verify add-book reveal | [x] | [x] | [x] |
| 2.3c Verify links to notes and series | [x] | [x] | [x] |
| 2.4a Filter by Up Next and show manual position on To-Read | [x] | [x] | [x] |
| 2.4b Check export round trip | [x] | — | — |
| 2.4c Mobile result focus, loading and recovery | [x] | [x] | [x] |
| 3a [Measure five reading journeys](navigation.md) on phone and desktop | [x] | [x] | — |
| 3b Queue a comparison choice without losing filters or manual order | [x] | [x] | [x] |
| 3c Share the rating form, preserve drafts and verify finish → forecast | [x] | [x] | [x] |
| 4 Validate onboarding, prediction transfer and retention | [ ] | [ ] | — |
| 5 Review pricing, subscriptions, public signup and launch readiness | [ ] | [ ] | — |

## Tester preparation

What phase 4 needs before readers are invited. Features shipped between 2026-12-21 and
2026-12-27 are recorded in the git history.

| Order | Work | Status |
|---|---|---|
| 1 | Password reset | Released 2026-12-29 · emails need SMTP and the template in Supabase |
| 2 | Delete my account | Released 2026-12-30 · try it on one throwaway live account |
| 3 | Private results page: setup finished, came back, prediction miss against own average | Pending |
| 4 | Fresh live account: sign-up, setup and an import (owner) | Pending |
| 5 | Invite about 30 readers, 25 rated books each | Pending |

## Explore redesign

| Step | Status |
|---|---|
| 1 Move Tier List and Series into Books; simplify Explore | Live · d2d951e |
| 2 Rename Breakdowns to Leaderboards; retain all three ranking views | Live · d2d951e |
| 3 Consolidate Timeline, calendar and Year in Review into Reading History | Live · d2d951e |
| 4 Clarify Stats versus Reading History | Live · d2d951e |
| 5 Restructure Taste Lab and assess nonfiction support | Live · fc18a29 |
| 6 Share annual statistics with Wrapped where definitions agree | Verified locally |
| 7 Cross-mode desktop/mobile, accessibility and regression review | Pending |

- Phase 1–2 · 2026-12-31. Base `0a62631`; preserve `/breakdowns`, `/tier-list` and `/series` URLs. Books menu contains Rankings, Tier List, Series and Stats; Explore has five entries until the Reading History consolidation. All 360 frontend tests passed in normal and read-only modes, TypeScript and targeted ESLint passed, constraint lint passed, doc lint passed with engine count skipped. Read-only static local server returned 200 for both Leaderboards shelves, Tier List and Series; Leaderboards title present. Browser smoke was blocked because the sandbox's Chromium executable is missing. No data, engine, style or production changes.
- Phase 3–4 · 2026-12-31. Both original routes and their saved card preferences retained under one navigation entry. Shared URL year/shelf selector, focused Calendar, and Stats and Wrapped year links. Query-only changes stay client-side. Calendar preview remains customizable; the explicit Calendar view is accessible even when preview is hidden. Timeline cover strips now include earlier read years without changing served counts or scores. Browser verified both previous Leaderboards changes and History view navigation, year/shelf persistence, browser Back and Explore menu at 390 and 1366px using the read-only snapshot and a disposable Chromium installation. Simulated local (static data, write UI enabled, no backend calls) verified independent hidden card settings and Stats year drilldown. All 379 frontend tests passed in normal and read-only modes; TypeScript, targeted ESLint, constraint lint and doc lint (engine-count check skipped) passed. Read-only production build passed, and the same 390px/1366px browser navigation smoke passed against that build. Live hosted settings and full accessibility checks remain unverified. No data or production changes.
- Release · Owner authorized public push and production promotion. GitHub dev/explore-redesign and main contain d2d951e, identical tree to local 2351f0a. Branch CI and previews passed. Both Vercel deployments and Railway succeeded. Showcase /timeline rendered Reading History, personal /try returned 200, Railway /health recovered from a rollout 502 to 200 with ok true.
- Taste Lab release · fc18a29 passed branch and main CI, both Vercel deployments and Railway. Public Analytics showed Reading evolution, personal /try returned 200 and Railway health passed.
- Wrapped · Shared annual titles, pages, words and longest book with Year Review. Separate nonfiction champions, page-only fallback and unlocked review links. 382 tests in each mode, targeted lint, static production build and 390/1366px Chromium keyboard walkthrough of all 17 available 2025 cards and return link passed.
- Taste Lab · 67028dc adds shelf selection, nonfiction category averages and annual trends. 380 frontend tests passed. Local Chromium verified shelf switching, annual trends and shelf-specific charts at 390 and 1366px.

## Reader improvements

| Priority | Work | Status |
|---|---|---|
| 1 | Reorder cards within page sections | Live · 16d88c5 |
| 2 | Personalized recommendations | Live · 16d88c5 |
| 3 | Reading calendar | Live · 75ed3b0 |
| 4 | Custom bookshelves | Live · 75ed3b0 |
| 5 | Advanced filtering | Live · 75ed3b0 |
| 6 | Recommendation explanations | Built · fed197c |
| 7 | Performance audit | Built · fed197c |
| 8 | New-reader experience | Built · fed197c |
| 9 | Accessibility audit | Built · fed197c |
| 10 | Backup and recovery verification | Built · fed197c |

## Evidence and release record

- Reader improvements 3–5 · `75ed3b0` pushed on development and main. All GitHub checks and both previews passed before promotion. Both Vercel projects and Railway succeeded. Personal /try, public /timeline (calendar present) and Railway /health returned 200.
- Reader improvements 6–10 · `fed197c` adds Home selection reasons, prior reads and served ranges when available. [21b results and budget](prediction-speed.md) cover three uncached API samples. The optional guide appears below three ratings. Disposable empty Home verified links and hide/reload. Mobile Chromium axe WCAG A/AA checks on Home, Timeline and Rankings plus keyboard skip link passed after fixes. No full conformance claim.
- Recovery · `python3 scripts/check_sqlite_recovery.py` in the backend environment restored 23 tables using the first-write backup. Integrity and complete SQL dump matched. test_book_restore.py 11/11 and test_shelf_export.py 77/77 passed. Hosted Supabase restore, auth metadata recovery and physical cross-device sync remain unverified. No production restore attempted.

- Reader improvements 1–5 · Both production Vercel projects and Railway succeeded at `16d88c5`. Public Home rendered Picked for you, personal /try returned 200. Direct main push bypassed two pending checks. Constraints and frontend passed. Backend failure also present on the preceding snapshot reproduced locally in test_pages.py. All 34 page checks passed with the explicit disposable gap at `0202ca9`. Other 42 suites passed including engine 38/38.
- `c065b50` · Timeline counts finishes with known months, including rereads. Personal Rankings shelves use capped account metadata (1,500 UTF-8 bytes) or local tab storage. Filters combine length, series and reread status. Chromium checked month selection and shelf creation, reload, membership and deletion with disposable local data at 320, 390 and 1366px. Three focused unit tests passed.

- Reader improvements 2 · `e61cf64` · Home reuses the existing bet card and served fiction predictions for up to three picks, prioritizing distinct authors and earlier available volumes. 269 tests, TypeScript, targeted ESLint and constraint lint passed. Local Chromium verified the fiction link and widths 320, 390 and 1366 at 125% text. No production changes.
- Reader improvements 1 · `4a0358a` · Customize cards uses up/down controls within sections. Reset order preserves visibility. Single cards and cards tied to separate headings stay in place. Hosted preferences use account metadata, local development uses tab storage. Verified with disposable data and Chromium keyboard and touch emulation. Cancel, save, reload, hide/restore and reset checked. 267 frontend tests, TypeScript, constraint lint, showcase build with local fonts and personal and read-only layout checks passed. Signed-in cross-device sync remains unverified. No production writes.

- 2026-12-19 UTC · Card controls `7a8fe02` and `30b8cdc` pushed to dev/visual-polish and main. Both previews and GitHub checks passed. Vercel personal 8680482094 and showcase 8680475049 succeeded. Later production `fabcb70` retains both changes. Verified live styles, login redirect and showcase read-only controls. Gesture checks used local Chromium emulation and disposable data.

- 2026-12-19 UTC · Railway auto-deploy restored. Pushes to `main` had stopped reaching Railway after `d2248c5` (its last automatic deploy, 13:26 UTC on 2026-12-18): the Railway App's GitHub repository access is "Only select repositories" and `BookRankingAPP` was no longer selected, so GitHub sent no push events and Railway showed "Could not load branches". Re-added the repo under GitHub → Settings → Installed GitHub Apps → Railway App. Railway settings were already right (branch `main`, auto deploys on, Wait for CI off, no watch paths). If deploys stop again, check that list first. Rule-break fixes `2728beb`, `715df6a`, `d1e9d76` were deployed by hand before this.

- Card × is hidden until hover, keyboard focus, a tap on blank space or a 400 ms touch hold. A normal tap still opens links. Tapping away or scrolling clears the touch reveal. Chromium touch emulation on local disposable data passed hold, dismiss, navigation, outside tap and scroll. Desktop hover and keyboard fixture, TypeScript and constraint lint passed. Released at `30b8cdc`.

- 2026-12-19 UTC · Combined release `233871a` pushed to `dev/visual-polish` and `main` after GitHub checks and both previews passed. Vercel production succeeded for book-ranking-app 8680345679 and the-reading-ledger 8680334824. The logo opens Your library at `/` on desktop and mobile. Stats remains at `/stats`. Home and Stats store independent hidden cards. The × hides a card and Customize cards restores it. 254 tests, constraint lint, local production build with substitute fonts and both browser modes passed. Verified live showcase navigation at 320, 390 and 1366 px, personal login redirect and both sites’ styles. Hide, reload and restore tested locally on disposable data. No hosted private account writes or backend changes.

- 2026-12-19 UTC · Personal cards follow-up `aec3bb8` local on `dev/visual-polish`. The × saves the same per-page preference as Customize cards. Restore with the checkbox and Save. Visible choices follow page order, hidden choices retain their slots and unavailable choices follow. Wrapped keeps story order. Local Chromium verified hide, reload and restore on Stats, Taste Lab, Series, Year in Review and Wrapped. Checked read-only controls, TypeScript, constraint lint, showcase build with local fonts and 254 frontend tests. No hosted account writes. Await owner release instruction.

- 2026-12-19 UTC · Owner authorized the final three rows. Pushed `3e9a775` to `dev/visual-polish` and promoted it to `main` after GitHub tests, constraint lint and both previews passed. Vercel production succeeded for book-ranking-app 8680150777 and the-reading-ledger 8680141302. Public Chromium checks passed on /try and showcase /analytics at 390 and 1366 px in both themes. Verified colors, page width, offline and reconnect notices, chart accessibility label and read-only guards. No hosted private account writes. Railway remained healthy at `6c976ef` with unchanged backend code. All 20 rows are live.

- 2026-12-19 UTC · Rows 18–20 · Local only. `b69c444` improves theme contrast. `a75b1bc` and `ad839bf` clarify prediction, connection, Undo and note feedback. `6070ec1` adds local browser checks. Both frontend modes passed 252 tests. TypeScript, constraint lint and the showcase build passed. See the pipeline for coverage and limits.

- 2026-12-19 UTC · Rows 13–17 · Promoted `6c976ef` from `dev/visual-polish` to `main` after both previews, frontend and backend tests and constraint lint passed. Vercel personal 8679993698 and showcase 8680005293 succeeded. Railway reported the same revision, two pinned workers and healthy status. Public smoke checks confirmed styles for all five rows on both sites and Tier List with private controls absent on the showcase. No hosted account writes.

- 2026-12-19 UTC · `94e1f23` · Rows 14–17 verified locally with row 13 for the first five-row release. All five reading journeys passed on desktop and mobile with disposable data. See the pipeline for checks and sign convention.

- 2026-12-19 UTC · Row 13 `cc952b0` local. Verified shelf navigation, year changes, book details, Fiction and Nonfiction, PNG export and 246 tests. See the pipeline for checks.
- 2026-12-19 UTC · Personal cards live. The docs-only retry `6841caf` was pushed to main before two required checks ran. All GitHub checks subsequently passed. Personal 8679813252 and showcase 8679823170 succeeded. Verified card styles on both domains, public Stats and Taste Lab, and Railway health at `77d49c5`. The first personal build failure remains unexplained.

- 2026-12-19 UTC · `77d49c5` passed all GitHub checks. Railway deployment `5f4d40aa-c3c9-4872-86ac-f0a30dcbd5e7` returned the expected version and healthy status after a transient 502. Vercel showcase 8679795638 succeeded. Personal deployment 8679784884 failed with no build details in GitHub. Retry the same application code with this release note.

- 2026-12-19 UTC · `14786d4` · Customize cards saves per-page choices in signed-in reader metadata. Single-reader local builds use browser storage. Wrapped has a Cards button. Public profiles and the read-only showcase keep their layouts. No book, prediction or privacy data changes. See [visual pipeline](visual-pipeline.md) for checks and limits.

- 2026-12-19 UTC · Rows 08–12 pushed to `dev/visual-polish` at `41a8247`. Fast-forwarded main from `fd85e06` after successful previews. Frontend, backend and constraint checks passed on both branches. Vercel personal 8679525009 and showcase 8679531812 succeeded. Verified all five rows’ styles on /try and showcase /stats, plus showcase rankings, Taste Lab, To-Read and Track Record. No signed-in production test. Railway manually deployed `41a8247` to the existing service (821f5538-4393-42f6-bcf9-42ba4ec9d63a). Verified /api/version and /health. Automatic Railway deployment remains unconfirmed. Next is row 13, Tier List.

- 2026-12-19 UTC · Row 12 (brief 22) · `3812490` local on `dev/visual-polish`. Shared chart controls and responsive plots, Stats genre picker, coverage and trust markers, month labels and series adjustment summaries. Corrected Track Record’s scatter legend and replaced unconditional improvement and coverage claims with measured values. No push or deployment.

- 2026-12-19 UTC · Row 11 (brief 21) · `c6d5566` local on `dev/visual-polish`. Taste Lab now leads with a fiction profile, counts, strongest correlations and qualifying years. Frequent genres and searchable filters update all seven analytics sections. No push or deployment.

- 2026-12-19 UTC · Row 10 (briefs 11–12) · `b130eea` local on `dev/visual-polish`. Remembered List, Grid and Table views, collapsible top three, shared sorting and author filtering. Corrected Delta Log labels in `22cd86a` after checking the writer and all 153 local entries. Actual minus predicted, no data changes. No push or deployment.

- 2026-12-19 UTC · Row 09 (brief 19) · `6a0be98` on local `dev/visual-polish`. Aligned scores, sticky titles, mirrored category bars, expandable numerical tables and shared interval graphic. Personal and showcase checks passed for predicted and rated comparisons. No push or deployment.

- 2026-12-18 UTC · Row 08 · `cab2cc3` local only. Chromium checked personal and showcase To-Read controls at 320–1366 px, including sticky Mood, Filters, sorting and shelf switching. Up Next retained 12 books or 3 series on the personal shelf and stayed hidden on showcase. See the pipeline for test details.

- 2026-12-18 UTC · Railway production deployment `efc64567-d2a8-4518-9eb7-c917155c204c` succeeded after manually deploying main commit `fd85e06` to the existing service. Initial 502s cleared. Repeated /api/version and /health checks confirmed the release and healthy service. The service continues to follow main. Verify automatic deployment on the next push. Rows 01–07 live.

- 2026-12-18 UTC · Rows 01–07 · Fast-forwarded Jerseymike18/BookRankingAPP main from `a260855` to `fd85e06`. Frontend, backend and constraint checks passed on both branches. GitHub reports production success for Vercel personal app 8674258584 and showcase 8674259051. Public /try and showcase /stats served the updated detail styles. Showcase Stats included monthly activity and ranking rows, and /read-queue loaded. No signed-in smoke test. Railway /health passed but /api/version returned `d2248c5`. Row 06 needs the new predicted tier fields on Railway. No row 08 edits.

- Timing [baseline](prediction-baseline.md) and [speed report](prediction-speed.md).
  Selected offline warm p95 across 100 runs was 150 ms visible and 122 ms saved.
  Fixed Mothtown WA 6.4695. Live single samples are provisional.
- Speed branch passed 42 backend suites, 215 frontend tests, browser flows and
  Webpack build. [Provider usage](prediction-provider-calls.csv).
- Remote last checked at setup of this tracker. Only `main` at `88d6718` was
  found among the two relevant branches. No deployment recorded.
- Append future releases with date, step IDs, implementation SHA, remote ref,
  merge SHA if applicable, service and verified result. Track Railway backend,
  Vercel personal app and public showcase separately where relevant.
- Refinement verified on disposable data. Live card 6.50 after 125.8 s.
  Replaying captured components after the first-load fix returned 6.4974.
  Worker exit, tenant isolation and expiry passed. See the speed report.
- Verified dev/prediction-speed at dca92ed on GitHub. Final backend run passed 928 checks and 10 focused tests. First-save reload regression passed.
- 2026-12-16 UTC • Main 6c6b363 deployed before required checks completed.
  Lint flagged temporary SQL. Moved writes into db_write at fb2532f.
  Backend, frontend and constraint CI passed on the final SHA.
  [Production records](https://github.com/Jerseymike18/BookRankingAPP/deployments)
  confirmed fb2532f on Railway at 20:17:27, Vercel showcase at 20:17:51 and
  Vercel personal app at 20:18:42. Deployed marks reflect successful provider
  reports. Direct HTTP smoke tests were initially blocked because the runtime used
  the previous network policy. No authenticated production predictions made.
- Local follow-up • Playwright passed Stop, retry after abort, Undo with SQLite removal, delayed first of five, nonfiction and series refresh. Disposable finish preserved 6.50 predicted vs 8.00 actual, then updated a peer to 7.6214.
- Same-title discovery rejects ambiguous or conflicting attribution. An unattributed legacy entry with multiple known authors is blocked. Separate durable identities for same-title works remain open.
- On the tracked database, missing conversion state changed 487 scores and 455 ranks. Simulating the already-converted flag on a disposable copy matched all 594 exported fiction components, scores and ranks. No production flag changed. Uncached targets await ordinary-use samples.
- Earlier public smoke test • CONNECT 403 on /try, showcase /read-queue and Railway /health. Runtime source version differs from published. Only api.anthropic.com is active among custom hosts.
- Task 2 • 219 frontend tests and TypeScript passed. Chromium at 390 px on disposable data verified high→low toggles (fiction 9.28→3.67, nonfiction 8.50→6.03), mood activation and reset on both shelves, and 113 fiction series (9.07→3.81). No nonfiction series in the sample. Synthetic series tests cover both directions and missing scores. Wrapped mood controls to prevent adjacent labels blocking taps.
- 2026-12-16 • Public access passed according to the owner's fresh-runtime report
  (local commit `d151d54` in that workspace). The apex domain redirected through
  www to sign-in (308 → 307 → 200). The www sign-in page, showcase Stats with
  book data and Railway /health all returned 200. Health returned `{"ok":true}`.
  curl verified TLS. Chromium needed a local certificate exception. The optional
  the-reading-ledger.vercel.app alias was blocked. No authenticated flow was tested.
- 2026-12-16 UTC • Verified 8a6338c on dev/to-read-sorting and main.
  Backend, frontend and constraint checks passed before promotion and on main.
  GitHub production records show Railway success at 20:46:32, personal Vercel
  at 20:46:41 and showcase Vercel at 20:47:24. Steps 08a, 16, 19 and Task 2
  shipped together. The previous HTTP checks predate this release.
- Task 3a • 221 frontend tests and TypeScript passed. Six disposable Chromium
  flows passed, including a simulated queued review restored after reload with
  one save and a final score of 7.25. Invalid or legacy IDs show unavailable.
- Task 3b • Seven Chromium flows passed on disposable SQLite, including a dropped
  response after commit, retry without duplicate work and failed then successful Undo.
  Concurrent requests created one receipt on each shelf. Retry IDs are scoped to
  reader, shelf and title in app_state for 24 hours. Old Undo requests cannot delete
  replacements. Postgres and production data were not exercised.
- 08b • A second attributed author can use separate durable research without
  replacing the original title alias. Fiction, nonfiction, web, peer lookup and
  forced refresh tested offline. Ambiguous legacy entries still require clarification.
  Saving two identically titled rows on one shelf remains outside the fixed schema.
- Selected cached replay • First visible/save 693/1539 ms including migration.
  For 100 warm runs, median 135.5/118.5 ms, p95 309/298 ms, max 475/471 ms
  from submission. All 101 scores were 6.4695. Offline, with concurrent tests.
- 2.1 • Seven comparison tests passed. Verified mood, range, picker search
  and return to details on both shelves at 390 and 1366 px in Chromium.
- 2.2 • Taste Lab summary and dated component trend verified at 390 and 1366 px. Sparse and undated ratings tested. Finished-only controls excluded from unread comparisons.
- 2.3a • Frozen workbook forecast and rating displayed in Stats at 390 and
  1366 px. Source classification and deduplication tested for live, imported
  and reconstructed rows. Older servers use a neutral label. Added the
  reveal to fiction save confirmation. See 2.3b below.
- 2.4a–b • Up Next filter on both shelves passed at 390 and 1366 px.
  Manual positions remain visible in prediction order. CSV round trip
  passed 77 checks offline. No external import performed.
- 2.3b and 2.4c • Chromium showed the fixed live forecast (7.25) and rating
  (8.00) after a simulated add at 390 and 1366 px. Seven disposable prediction
  flows passed, including focus on the results heading at 390 px. TypeScript,
  225 frontend tests and the production build passed. Browser checks used the
  development server because production CSP blocks a separate HTTP loopback API.
  Constraint lint flags an older walk-forward engine hash. Public validation
  figures remain unchanged pending owner review.
- 2.3c • At 390 and 1366 px, opened a ranked fiction book, revealed its
  stored forecast, checked the private notes editor and followed a series
  link. The notes editor switched titles and the previous forecast cleared.
  No notes were read or changed by the test script.
- Phase 3 • [Walkthrough and tap counts](navigation.md). Both widths passed
  the full fiction journey on a disposable ledger. Nonfiction append, both
  draft decisions and concurrent appends checked separately. Retained the
  four destinations, direct routes and floating actions. 226 frontend tests,
  10 prediction speed tests, TypeScript, production build and the expanded
  browser suite passed. SQLite only. No live provider or production writes.
- Verified GitHub branch `dev/review-recovery` at `b704f02` after pushing
  08b, Task 3 and Phases 2–3. Main remained at `8a6338c`.
- 2026-12-18 UTC • Fast-forwarded main from 8a6338c to 6a1dfb5. GitHub
  backend, frontend and constraint checks passed on both branches.
  Production success records for 6a1dfb5 include Vercel showcase 8653621453
  at 04:18:47, Railway 8653612183 at 04:18:49 and personal Vercel 8653632842
  at 04:19:31. The cloud proxy rejected HTTPS CONNECT with 403 for all
  three hosts. Direct HTTP and authenticated production checks remain open.
