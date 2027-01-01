# CLAUDE.md — The Reading Ledger

Standing rules for working in this repository. **Why** each rule exists — the measurements,
incidents and design arguments — lives in [`docs/engineering-notes.md`](docs/engineering-notes.md),
under the section named in brackets. Read that section before reworking anything a rule
guards. Read `ARCHITECTURE.md` (run-modes, deployment map, codebase map) before scoping work.

## What this is

A book-tracking and prediction app calibrated to one reader's taste: every read book is rated
on 14 components and the engine predicts enjoyment of unread ones. Three env-switched
run-modes, both live sites building from **`main`**:

- **Local dev** — read/write, SQLite `books.db`, no auth. `bash start.sh` → frontend
  http://localhost:3000, API http://localhost:8000.
- **Public showcase** — static read-only snapshot (`NEXT_PUBLIC_STATIC_DATA=1` +
  `NEXT_PUBLIC_READONLY=1`) on Vercel, built by the export + git-hook pipeline.
- **Hosted app** — `www.thereadingledger.com`, multi-tenant, Supabase auth + Railway + Postgres.

Stack: FastAPI/uvicorn backend (`backend/main.py` app, routes in `backend/routers/`,
shared state in `backend/core.py`), Next.js App Router + Tailwind v4
(`frontend/`), pure-Python engine (`db_loader.py`, `predict_engine.py`, `views.py`,
`db_write.py`), Anthropic Claude for research. The API key loads from `apikey.txt` (via
`research_layer.load_key`; `apikey.py` is the alternate) — both untracked.

## HARD CONSTRAINTS — do not violate

1. **Never touch prediction/derived math.** `predict_engine.py`, `db_loader.py` and
   `views.py` are read-only reference implementations; callers never reimplement or
   duplicate their logic (WA, tier banding, series Adjusted WA). The one exception is the
   **series-quality model**, owned by `views.py`: change it only on explicit request and
   re-run `test_series_score.py`. (`db_loader`'s `"Series #"` column is a read-only
   passthrough.) Commits that move engine files need an `engine-change: <reason>` line.
2. **All writes go through `db_write.py`.** No direct SQL anywhere else. Use the existing
   validated functions only (e.g. `add_book`, `change_rating`, `delete_book`,
   `set_year_read`, `set_status`, `update_queue`, `add_recommendation`,
   `set_recommendation_meta`, `update_recommendation_scores`, `update_book_metadata`,
   `set_series_number`, `set_done`, `set_score_anchors`, `reset_score_anchors`,
   `set_series_complete`, `seed_builtin_genres`, `add_genre`, `rename_user_genre`,
   `delete_user_genre`, `delete_reader`, plus the nonfiction equivalents — including
   `update_nonfiction_recommendation_scores`). Do not add write functions unless asked.
3. **The DB schema is fixed.** `books`: `title, genre, author, series, series_number, words,
   year_read, status` + the 14 components (+ nullable `read_month`). `recommendations`: the
   components + `series_number, done, blurb, keywords`. New columns/tables only via an
   explicit, owner-authorized schema task through `db_write`. Authorized additions so far:
   `series_meta` (series completeness — **no row = not complete**, which is load-bearing),
   `profiles`, `score_anchors`, the weight-override tables, `reading_checkpoints`
   (mid-book reviews — display only, the engine never reads it), `book_reads` (earlier
   reads of a reread book — the book's own row is always the LATEST read and its scores
   are the book's everywhere; year views count every read's year; the engine never
   reads it; guard `test_rereads.py`), `book_notes` (the reader's PRIVATE notes, one per
   read — never on a public profile, guest link or the showcase, only in the reader's OWN
   export; on local SQLite they live in the gitignored `private.db`, **never in
   `books.db`**, which is committed to a public repo; guard `test_notes.py`), `book_dnf`
   (did-not-finish: an unrated to-read book abandoned — its recommendation row and
   prediction are untouched, it leaves To-Read / Up Next / the to-read export, never
   counts as read, and the engine never reads it; the optional reason is private and
   lives in the notes store, not this table; guard `test_dnf.py`), `reading_dates`
   (exact start / finish days per read, display only — start stamped by "Start reading";
   finish stamped when the book is added as read in the current month. A to-read book
   with a pending start (no finish) IS "Reading now": several books can be read at once,
   with no table of their own, and the head of Up Next no longer counts as being read;
   Stop reading (the To-Read card or the home screen's Currently Reading card), DNF and deleting
   the to-read book all drop the pending start (`_drop_pending_start`), so a restart
   counts from day 1 — never a library book's own dates;
   mid-book check-ins accept any book on Reading now; editable by hand on the book sheet and in a
   book's Edit details form (Rankings), both via `set_reading_dates`, which keeps the finish day inside the read's
   recorded year and month; year_read / read_month stay the source of
   truth for every year and month view; guard `test_reading_dates.py`), `book_pages`
   (one page count per (kind, title), shared by a to-read book and the book it becomes —
   display only, the engine never reads it; the one standard source is Open Library's
   `number_of_pages_median` (`pages_lookup.py`), filled in the background by
   `POST /api/pages/fill` (`backend/pages_fill.py`); a reader's own count (`source`
   "manual", via `set_book_pages`) is never overwritten by a lookup, and a miss is
   recorded as "none" so it isn't re-asked; guard `test_pages.py`), and the operational
   `app_state` / `rate_limit_hits`.
4. **`test_engine.py` must stay at a clean pass — currently 38/38, no `[FAIL]` lines.** The
   DB is the source of truth; Excel/DB drift prints as informational, not a failure.
5. **No new visual styles.** Extend the design tokens in `frontend/app/globals.css` and
   reuse existing primitives (`.wa-badge`, `.book-card`, `.genre-chip`, `.comp-tile`, the
   the `components/Switches.tsx` choice controls (no underline tabs), the app shell in `components/Nav.tsx`, `--shadow-card`, tier spine
   colors). No new colors, fonts or component patterns where one exists. The palette is
   direction A, "The Private Library" (owner-chosen 2026-12-18, replacing "Fable, turned
   up"): parchment ground, ivory surfaces, emerald actions (still named `--color-sage`),
   `--color-forest` for navigation and emphasis, and `--color-gold` / `--color-gold-ink`
   for exceptional things only (S+, the #1, personal records). Change it only on
   explicit request. The top-3 podium's place numbers are medals (owner, 2026-12-19):
   `--color-gold-ink`, `--color-silver-ink`, `--color-bronze-ink` (the C spine's
   bronze) — on the podium and the home screen's "Your top three" card only,
   as text always large numerals (silver is 3:1-class). The podium covers wear
   the same medals as keylines (owner, 2026-12-20): gold, silver, bronze.
   The one sanctioned colour from outside the palette is the **cover tint**
   (owner-approved 2026-11-29): `lib/cover-tint.tsx` washes every book card with the
   book's own cover colour (`CoverTintWash`), fading across the row (library, series, To-Read, Predict, Year in Review and
   Delta Log rows, Timeline year cards by their best book, search results, the reading side cards atop the home screen — not the forest featured card nor the gold best-of-year card; the top-3
   podium has no cover backdrop at all — owner 2026-12-19, replacing the faded cover image of 2026-12-14)
   plus the detail sheet, at the `--tint-*`
   strengths in `globals.css`. Don't spread it to new surfaces without asking.
   The **genre bands** in the Stats year chart (owner, 2026-12-13) reuse palette hues
   through the `--genre-1…6` aliases (no blue — it means nonfiction there, drawn in the
   B spine's blue); they are not tier colours and live on that chart only.

Rule of thumb: if it changes a number, it's math (read-only); if it changes how an existing
number is shown or sorted, it's presentation (fair game).

## Scoring model (reference — implemented in the engine, never reimplemented)

14 components, 5 categories, each 0–10:
**Story** (Plot, Entertainment, Action, Ending) · **Character** (Depth, Emotional Impact,
Motivations) · **Aesthetics** (Prose, Narration) · **Theme** (Insights,
Thought-Provokingness) · **Worldbuilding** (Depth2, Integration, Originality).

- **WA** = genre-weighted sum of category averages (`genre_weights`, `component_weights`,
  plus per-user overrides). Everything sorts by WA.
- **Total Average** = unweighted mean of the five category averages — tier bands and series.
- **Tier bands** (fixed score cutoffs, owner 2026-12-01; `views.TIER_CUTOFFS`): S+ ≥ 9.5
  (≥ 9.0 for series) · S ≥ 9.0 (≥ 8.85 for series) · A ≥ 8.5 · B ≥ 7.75 · C ≥ 7.1 · D ≥ 6.2 · F below. Fiction
  books band on WA; series and nonfiction on Total Average. The same cutoffs apply to every
  reader, and a tier no longer moves when other books are added. Spine colors (direction A,
  2026-12-18): S+ #B38B47 gold · S #237A58 emerald · A #3E9A8F teal · B #5B7FA6 blue ·
  C #9C6234 bronze · D #C0664A terracotta · F #994C49 burgundy (dark theme: lighter
  shades in `globals.css`).
- **Stored 0 = "not scored"** (rendered "—"; masked to NaN in Total Average).
- **Nonfiction** is a separate 12-component / 5-category schema with no Worldbuilding and no
  correction layer.

**Genres** (owner, 2026-12-25). Fiction has 21 built-in genres in `genre_weights`, shared by
every reader; five (Romance, Mystery, Thriller, Horror, Young Adult) come from
`db_write.NEW_BUILTIN_GENRES` via `seed_builtin_genres()`, which only ever adds. A reader's
own genres live in the override tables and are private.
- One editor, `components/GenreSheet.tsx`, creates and edits: opened from `/weights` (titled
  "Genres"), Add a Book and a book's Edit details. A new genre copies the weights of the one
  it "starts like"; its scales are proportions, and an unmoved one keeps its exact weight.
- **A private genre's name never enters the shared research cache**: pass
  `db_write.shared_genre(genre)` to `research_book`, never the raw genre. Auto-detection
  offers built-in genres only.
- Guard: `test_user_genres.py`.

**Worldbuilding mask** [→ *The worldbuilding mask*]. A genre whose effective (per-tenant)
Worldbuilding weight is 0 gets no worldbuilding score:
- Read side (`genre_affinity.py`) masks to **`None`**; predict side
  (`research_predict.mask_worldbuilding`) masks to **`0.0`**. The difference is deliberate.
- The predict-side mask runs in exactly one place — `correct_and_predict`, **after** the
  0–10 clamp and **before** the WA roll-up. Never add a second copy at a call site, and
  never move it ahead of the smoothing. Guard: `test_worldbuilding_mask.py`.
- It keys off effective weights, never a hardcoded genre list, and fails closed.
- `scripts/lint_data.py` WARNs one way only: a WB-weighted genre holding zeroes is allowed.
- The UI follows the same rule. `GET /api/worldbuilding-genres` lists a reader's genres
  that have worldbuilding, and `lib/worldbuilding.ts` hides the Worldbuilding category
  from cards, sheets, and every rating form (Add a Book, Import, Edit Ratings, the
  library card's scales) for any other genre. Forms drop typed worldbuilding scores on
  save. Where the genre has it, it is a category like any other: never tagged optional,
  and required to save a new book (`requiredComponents`; owner, 2026-12-25).

**Series score** (`views.series_quality_terms` / `series_aggregate`) [→ *Key formulas*]:
`avg_WA + clamp(Consistency + Peak + Finale + Trajectory + Unfinished, ±0.75) + Evidence`.
- **No length/commitment term — never reintroduce one** (the owner finishes every series).
- Consistency K = 0.50; Finale applies only to series marked complete; Unfinished −0.10;
  Evidence −0.4 at n=1, outside the clamp.
- Trajectory (owner 2026-12-01) is two-way: 0.15 × n/(n+2) × the fitted first-to-last WA
  change in series order, capped at ±0.30, and only for series of 3+ books.
- `complete` is **tri-state**. `None` (no `series_meta` supplied) means no Finale **and** no
  Unfinished charge.
- Guard: `test_series_score.py`. The `/series-breakdown` page reads its coefficients live
  from `/api/engine-parameters`.

## Prediction rules

**Served interval = the conformal 80% band, nothing else** [→ *Prediction intervals*].
`intervals.py` maps same-author analog count → half-width from `calibration/residuals.json`;
it is omitted (never invented) when no table is loaded. Measured coverage: **81.4%** on
honest errors in `validation/interval_coverage.md`, and 82.7% in the 2026-09-07 walk-forward.
80% is the owner's choice — don't re-inflate to 90%.
- **Never** serve a `resid_sd`-derived "90%/95% CI" in any response, page or LLM prompt.
  `resid_sd` is a regression fit diagnostic only (calibration page, the repredict
  noise-floor gate).

**Models.** Grounded research = `RESEARCH_MODEL` (`claude-opus-4-8`); Discover and
classification = `DISCOVER_MODEL` (`claude-sonnet-4-6`). One named constant per pipeline.
- `research_cache.json` is keyed by title+author. It is never auto-purged and is not
  invalidated by a model switch.
- A bulk re-research on a new model means the corrections must be refit against that
  model's biases.

**Finding a series** (`series_lookup.py`, owner 2026-12-27) [→ *Finding a series*]: Predict's
fiction and nonfiction Discover both go through `series_lookup.discover`, which wraps the
Goodreads search in `research_predict.py` (a backtest-hash input: don't edit it for this).
- The search is given nothing to avoid. The reader's own books come out afterwards, in
  `finish`, and the note says how many. Never report books they own as "couldn't find".
- An empty, failed or timed-out search falls back to the model's memory, labelled.
- Predict's "A series" button sends `series: true`, so a name that is also a book's title
  means the series. Guard: `test_series_lookup.py`.

**Rating-scale anchors** [→ *Rating-scale anchors*]. Per-user anchors are a **remap** of the
raw research vector, applied before smoothing and correction.
- **Never** inject anchors into the prompt or key the research cache per user.
- Never apply them on `/api/predict/instant` or to stored components.
- The correction ladder trains on canonical raw scores.
- Default = identity (byte-identical output).
- Guard: `test_score_anchors.py`, which includes a prompt-drift check against `rm.ANCHORS`.

**Re-prediction** [→ *Auto re-prediction*]. `repredict_on_add.py` is the only automatic
re-prediction path: same author always, same-genre peers past the noise gate, per-add cap
with deferrals reported. It writes via `update_recommendation_scores` + `log_delta`.
- **Changing a read book's rating runs the same pass** (owner, 2026-12-26): the scores and
  reread routes pass the old scores as `prior_scores`. The genre gate then compares the old
  rating with the new, a move under `RATING_MIN_MOVE` is not written, and it never makes a
  paid call. Fiction only: nonfiction predictions don't depend on the library.
- `_run_repredict` restores research and reviews a deploy dropped (`_warm_research`,
  `_warm_reviews`) before any pass. Without that a reviewed book is re-scored from memory.
  Guard for both: `test_repredict_on_rating.py`.
- `repredict_one` and `ground_saved_rec` share `_predict_rec`. Keep one prediction core.
- Audit rows are tagged `baseline_repredict:…`. That prefix is what
  `delta_log_view._REPREDICT_PREFIX` filters, so never retag without updating it.
- The report applies the cold-start term to both old and new, gated on **`rank_pool`
  (own-library) counts**, so it agrees with the read-queue.
- **Nonfiction re-predict is a different operation — don't unify the two.** It always forces
  a fresh Opus call (confirm-gated), writes no `delta_log` row, has no interval, and ranks
  by WA.
- Re-predict noise: WA is stable; fiction **rank is not**. Never read a rank move from a
  re-predict as signal.
- Guard: `test_repredict_one.py`.

**Cold start.** `rank_pool` is always the reader's own library, never the borrowed seed —
the rank-leak guard. `MIN_LIBRARY_BOOKS = 15` is the one "library big enough" threshold.

**Own level** (`research_predict.own_level`, owner 2026-12-25) [→ *Own level*]. Below
`MIN_OWN_FIT` (15) books a reader is predicted from the seed's library plus one number: how
far their own ratings sit from what that library predicts, shrunk by n/(n+4), capped ±1.5.
- It is part of the cold-start term (`own_level`), so it is folded into the components and
  applies to **every** book, not only new authors. The seed and anyone at 15+ never have it.
- `_correction_pool` takes it OUT of the reader's ratings before they train beside the
  seed's. Drop either half and it is counted twice.
- It uses cached research only, never a paid call. `_warm_research` restores what a deploy
  dropped from the file cache.
- `on_book_added` gets `small_library` for these readers, so a finished book refreshes their
  other saved predictions too (at most `LEVEL_PEERS_PER_ADD`, reported as `level`).
- Guard: `test_own_level.py`.

**A predicted WA is always the roll-up of its predicted components** (owner rule,
2026-11-29). The cold-start term (length slope, author prior, genre prior, own level) is the only
WA-level adjustment, and `correct_and_predict` folds it into the components it returns
(`research_predict.fold_into_components`: one common shift of every weighted component,
clamped 0–10). Never add anything to a WA beside its components again.
- Every write path passes the reader's term into the predict core: Predict, save
  grounding, `repredict_one`, `on_book_added`. Its gate uses `rank_pool` counts.
- Display never adds the term. The only exception is a reader whose pre-fold saved
  recs haven't been converted yet (`_fold_saved_recs`, once per reader). The done flag
  is `coldfold:v1:<uid>` in `app_state`, or the gitignored `.cold_fold_state.json` on
  local SQLite; `refresh_from_live.py --write` mirrors it.
- The length slope never extrapolates: `fit_cold_start_term` records `x_min`/`x_max`
  and `apply_cold_start_term` clips to them.
- Guard: `test_cold_fold.py`.

**Genre Prediction** (`genre_affinity.py`, Predict's Genres view, fiction only, read-only
over the engine) [→ *Genre recommendation*]:
- Affinity is a **shrunk** mean with a band. That band is never presented as the served
  interval.
- Surprise uses engine-produced forecast rows only. **Exclude the workbook backfill.**
- Every figure in the response is copied from the evidence dict, never from model prose.
- The LLM guards fail closed: drop picks outside `genre_weights`, and drop "types" that state
  a decimal.
- The view's state lives in the job provider, persisted under the same `STORAGE_KEY` as the runs
  (cleared on sign-out). `loading`/`error` are not persisted, and restored state is
  shape-checked.
- Guard: `test_genre_affinity.py`.

## Serving & infrastructure rules [→ *Serving latency*, *Multi-worker*]

- **Cold-start term is stale-while-revalidate**, keyed on `_engine_epoch`.
  - Never reintroduce `_cold_term_cache.pop(...)` into `_invalidate_engine`.
  - No previous fit → fit synchronously. A failed refit keeps the last good value. A `None`
    fit is cached as `None`.
  - Guard: `test_cold_term_cache.py`.
- **To-Read lists are lean** (`/api/read-queue?lean=1`, always sent by `fetchReadQueue`): no
  `blurb`, no `why`. An opened book loads its own from `/api/recommendations/{title}/detail`,
  built by the same `_read_queue` code. Key the lazy load on `blurb === undefined`, never on
  a mode flag. A new field only an opened book shows goes in the detail, not the list.
  `keywords` stays inline. The default (full) shape is for the static export and public
  profiles. Guard: `test_read_queue_lean.py`.
- `proxy.ts` verifies JWTs locally (`getClaims`). Setup must `refreshSession()`
  after `updateUser()`.
- **DB round trips are the unit of latency.**
  - Pool `minconn` must never be 0.
  - Reads run in scoped autocommit (`db_backend.readonly()`). Never use blanket autocommit,
    or the multi-statement writers lose atomicity.
  - Query traffic goes to the transaction pooler (`:6543`). The `cache_sync` LISTEN and
    `CrossProcessLock` must stay on the session pooler (`session_dsn()`); transaction mode
    silently drops LISTEN.
  - The session pooler caps at 15 clients, so pool size derives from `DB_MAX_CLIENTS`.
- **Workers:** set the count with `LEDGER_WORKERS` (Procfile). Never use `WEB_CONCURRENCY`
  for this; the Procfile exports it from `LEDGER_WORKERS`. Check via `GET /api/version`.
- **Cross-worker cache invalidation** uses `cache_sync` NOTIFY plus a 10s reconciliation
  sweep. Its callback must call the `_local` invalidators only, or the workers loop.
- **Rate limits:** buckets that gate money are shared in Postgres (`llm`, `demo_live`,
  `demo_live_global`, `signup`). The rule is the paid **call**, not the endpoint, so
  `_build_author_prior` is metered on `llm` and fails closed. Other buckets are in-memory,
  with the budget divided by worker count.
- **AI spending cap** (`spend_cap.py`, owner 2026-12-25): every reader has a daily / monthly
  dollar allowance, $3 / $15 (guest accounts $0.50 / $2, the owner $10 / $50; env
  `AI_CAP_READER` / `AI_CAP_GUEST` / `AI_CAP_OWNER` as `day/month`). It wraps the SDK's
  `Messages.create`, so every paid call is priced and charged, not just the `llm` routes.
  - Work off the request must run inside `spend_cap.paid_by(user_id)`. An unclaimed call is
    charged to one shared, capped account and logged.
  - A new model needs a price in `RATES`; an unknown one is priced high. Never call the SDK
    another way (`stream`, `batches`, `beta`) without metering it.
  - Over the cap is `SpendCapReached` → 429. Let it through `except Exception`: never store
    weaker scores, or mark an import row failed, because of it. Cached books stay free.
  - Guard: `test_spend_cap.py`.
- Local dev (SQLite) never writes `app_state` / `rate_limit_hits`, so it doesn't churn the
  tracked `books.db`.
- Guards: `test_multiworker.py`, `test_author_prior_metering.py`.
- Don't reintroduce `_show_computed_wa` on the write path (TTY-gated) or `_backup_once` on
  Postgres.

## Security posture

- **Local/showcase:** single-user, no auth. uvicorn binds `127.0.0.1` only — never
  `--host 0.0.0.0` without auth plus an endpoint audit. CORS is `http://localhost:3000`
  unless `ALLOWED_ORIGIN` is set. Never put this behind a public proxy without auth.
- **Hosted:** `AUTH_ENABLED=1`. Tenant = JWT `sub`, isolated by `WHERE user_id=?`
  everywhere (app-layer, no RLS). Invite-gated sign-up.
- The CSP `connect-src` lists localhost origins **in the `isDev` branch only**.
- **Middleware order:** `_cors_safe_errors` must be registered *before* `CORSMiddleware`.
- **Public profiles** are the one deliberate cross-tenant read. `_resolve_public_target`
  returns 404 for missing **or** private handles, and the cross-user routes are thin
  delegations to tenant-scoped handlers. Guards: `test_public_profiles.py`,
  `test_tenant_scope.py`.
- **"What should we read?"** (Match tab, owner 2026-12-25; `read_together.py`,
  `GET /api/users/<handle>/together`) [→ *What should we read?*]: fiction from either
  reader's To-Read list, ranked by the LOWER of the two predicted scores. Public profiles
  only. Saved research only: never a paid call, never a write to either reader. A book
  either gave up on is left out and never named; a series volume needs both to be up to it.
  Guard: `test_read_together.py`.
- **Share links** (`/share/<handle>/{book,year/<y>,top,tiers}`, owner 2026-12-14) are the
  one SIGNED-OUT read of a reader's data. `GET /api/share/<handle>/…` needs no token, is
  rate-limited per IP (`share` bucket), resolves through `_resolve_public_target` WITHOUT
  the guest exception (a private profile 404s), and returns only the slim `_share_row`
  (titles, scores, tiers, years, reading time, words and pages — never components, notes, DNF reasons,
  the to-read list or predictions). `proxy.ts` exempts `/share/` and nothing else new.
  Guard: `test_share.py`.
- **Guest link** (`guest_link.py`, `/guest#<token>`, owner = `SEED_USER_ID` only). It
  mints a fresh account per visitor, capped by `GUEST_DAILY_CAP`. Only the token's
  hash is kept, in `app_state`. The account's `app_metadata.guest_of` lets it read
  the owner's profile even while private. That grant is read **only** from
  verified `app_metadata`, never `user_metadata`, which users can edit. The token
  stays in the URL fragment so it never reaches a server or log. Guard:
  `test_guest_link.py`.
- **Password reset** (`/login` → email → `/reset-password`, owner's roadmap 2026-12-29)
  [→ *Password reset*]: Supabase sends the email, from its own dashboard template. The token
  rides in the URL fragment and is spent on "Save password", **never on page load** (mail
  scanners open links). The request page never says whether an address has an account.
  Guard: `frontend/tests/password-reset.test.ts`.
- **Delete my account** (My Profile; owner's roadmap 2026-12-30) [→ *Delete my account*]:
  immediate, nothing kept, confirmed by password (a guest types DELETE), never offered to
  the owner. `db_write.delete_reader` finds tables by their `user_id` column, so a new
  per-reader table must have one, and a new per-reader `app_state` key must hold the id.
  Order in the route: block, erase, remove the sign-in, erase again. `account_deletion.py`
  keeps a still-valid token out and `lib/leave-deleted.ts` signs their other devices out.
  Guards: `test_account_deletion.py`, `frontend/tests/leave-deleted.test.ts`.
- **Secrets:** `apikey.txt` / `apikey.py` stay untracked. Never commit, print or echo a key.
  Check staged new files before committing.
- **The GitHub repo is public and tracks `books.db`.** No reader's own words may sit in
  it: `refresh_from_live.py` copies check-in notes as NULL (`PRIVATE_COLUMNS`), the data
  lint ERRORs if any appear, and book notes never live there at all (`private.db`
  locally). Guard: `test_public_db_privacy.py`.
- **`books.db` drifts from live** (hosted Postgres is the source of truth). Run
  `python3 scripts/refresh_from_live.py` (dry run) before analysing the owner's library,
  and `--write` before any claim about what they've rated, own or are missing. An
  unrefreshed copy is fine for exercising code. If you can't refresh, say the claim is
  unchecked.

## Frontend rules

- **Reading status is server-derived.** Fiction uses the `read_queue` order; nonfiction uses
  `nonfiction_books.status`. Never add a browser-local reading status. The only
  `localStorage` keys are the mute preference in `lib/notify.ts` and the Appearance settings
  in `lib/appearance.ts` (theme, text size, cover style, cover-tint strength, row density,
  score format, motion — set in `components/AppearanceSheet.tsx`, applied pre-paint by `app/layout.tsx`;
  plus the Rankings layout, set by the Rankings page's own List / Grid / Table switch);
  everything else is sessionStorage. Hidden page cards (`components/PageCards.tsx`) live in
  the account's `user_metadata` when hosted and in sessionStorage locally. The one cookie of ours is the Appearance **Default
  shelf** (`trl-shelf`), read server-side by `lib/shelf.server.ts` so two-way pages open on
  it; with none set they fall back to `moreReadKind`.
- **Drafts** (`lib/draft-storage`; `/welcome`, `/add-book`) [→ *Unsaved work*]:
  - Every key is declared in `DRAFT_KEYS` so sign-out clears it.
  - `discard()` ≠ `clear()`: `clear()` latches the slot off for the rest of the page's life.
  - The mirror effect is declared **before** the hydrate effect.
  - A restore is shape-checked against current server truth.
- **Quick rating** (owner, 2026-12-25) [→ *Quick rating*]: one score per category, which
  fills all of that category's components (`lib/quick-rating.ts`, `components/QuickScores.tsx`).
  It is entry only: no flag is stored, and the book ranks and trains predictions like any other.
  - Add a Book opens on Quick below 15 rated books, on Detailed above. Every library import
    opens on Quick for everyone.
  - Never flatten parts scored in Detailed unless the reader changes that category's scale.
  - Don't name or count a quick-rated book's parts as if judged apart (`isQuickRated`).
  - Guard: `test_quick_rating.py`, `frontend/tests/quick-rating.test.ts`.
- **Barcode scanning** (`components/BarcodeScanner.tsx`, owner 2026-12-25) [→ *Barcode
  scanning*]: Add a Book and Predict turn a book's barcode into a title and author. It only
  fills the box: never start a paid look-up or prediction from a scan. Frames are read in the
  page (`lib/ean13.ts`, no package) and never uploaded; only the ISBN goes out, to the
  catalogues the covers use. `camera=(self)` is not set on the showcase. Guards:
  `frontend/tests/ean13.test.ts`, `isbn.test.ts`.
- **Setup** (`/welcome`, owner 2026-12-25) [→ *Setup saves as it goes*] is three screens:
  genres (authors and length optional), rate a few known books, a first prediction. Each book
  is saved when rated, with no date. Only `finish` sets `onboarded`; it shares `commitPrefs`
  with Continue, and `prefsPayload` never blanks an answer the reader skipped.
  - It asks for one book loved, one okay and one that let them down. Keep the mix: favourites
    alone teach the own level half as much.
  - `lib/starter-books.ts` may only list books already in the committed research cache
    (`frontend/tests/starter-books.test.ts`).
  - Genre weights and the rating scale live on `/weights` (`components/RatingScale.tsx`), not
    in setup.
- **Library import** takes a Goodreads or a StoryGraph export (`library_csv.py` tells which
  by the header row and refuses anything else) [→ *StoryGraph import*]. Both become the
  same staging rows; the Goodreads parser stays untouched. A did-not-finish book needs a
  year and is committed to the DNF shelf, never To-Read. The repo is public: **never
  commit anyone's real export** — `testdata/*.csv` are invented. Guard:
  `test_library_import.py`.
- **Import classification:** it is capped (`IMPORT_ENRICH_MAX`). The deferred count
  is surfaced, and `POST /api/import/enrich` re-runs it on the `llm` bucket. Never make the
  re-run automatic.
- **Library export** (`shelf_export.py`) [→ *Library export*]:
  - Stars use a linear half-up mapping, `clamp(floor(score/2 + 0.5), 1, 5)` — never
    `round()`.
  - A predicted score never becomes a star, and missing means an empty rating.
  - The exact score goes in **private** Notes, never `My Review`.
  - Guard: `test_shelf_export.py`.
- **Nav:** `activeItemHref` picks the longest match (hrefs may nest).
- **Predict is a floating button, not a tab** (owner, 2026-12-09): `PredictFab` sits
  above the Add-a-Book "+" and opens `/predict` as a sheet (`app/@modal/(.)predict`).
  **Genre Prediction is Predict's Genres view** (owner, 2026-12-19): a Books / Genres
  `ViewModeButtons` switch under the title, not an Explore page; `/predict/genres`
  redirects to `/predict?view=genres`. "Find books like this" fills the fiction request
  box and flips back to Books in place.
- **A prediction links straight to its book** (owner, 2026-12-27): `toReadHref(kind, title)`
  (`lib/to-read-link.ts`) opens `/read-queue?type=…&book=…` on that book, clearing any
  filter. A book already on the list is `core.ALREADY_LISTED`, not an error. Clear `?book=`
  with `router.replace`, never `history.replaceState`: that makes closing Predict reload the
  page. Sheets lock page scroll through `lib/scroll-lock.ts` only. Guards:
  `test_save_already_listed.py`, `frontend/tests/to-read-link.test.ts`, `scroll-lock.test.ts`.
- **No sibling tabs:** a nav group with several pages (Books,
  Reading, Explore) opens a menu of its pages exactly like More — a bottom sheet on
  phones, a dropdown on desktop. No hub pages and no row of sibling-page tabs
  (owner, 2026-11-29).

## Pages (frontend/app/)

Top-level: `add-book` · `edit-ratings` · `predict` (Books and Genres views) · `read-queue` · `queue` · `dnf` ·
`stats` · `rankings` · `breakdowns` · `analytics` · `calibration` · `track-record` · `methodology` · `series-breakdown` ·
`delta-log` · `weights` · `welcome` · `login` · `reset-password` · `import` · `try` · `guest` · `share/book` · `share/year` · `share/top` · `share/tiers` (signed-out, under `/share/<handle>/`) · `directory` · `profile` · `year-in-review` · `wrapped` ·
`u` (`/u/[handle]` public profile), plus the `/` home screen (the Reading panel, then "Across your ledger": one real figure from Rankings, Stats, To-Read, Series and Track Record, picked by `lib/home-glimpses.ts`). Stats has the year at a glance, the monthly strip and the year chart; Rankings has the ranked list, which Stats links to filtered by `?type=` / `?year=` / `?genre=` (`lib/rankings-link.ts`); Rankings, Tier List, Series and Stats share the Books tab. Leaderboards (the existing `/breakdowns` route), Reading History, Taste Lab and Wrapped are under Explore. `tier-list`, `series` and
`timeline` each carry an in-page fiction/nonfiction toggle over `components/views/*View.tsx`
(Timeline's also has an "All books" shelf, its default: both tracks combined via
`lib/timeline-merge.ts` — counts add, averages are book-weighted means of each track's own,
no category breakdowns).
Reading History shares one header, year selector and navigation entry across Timeline and Calendar (`/timeline`) and Year Review (`/year-in-review`). Keep both underlying URLs and their separate saved card preference keys; the annual review remains all-books, while Timeline and Calendar carry the selected shelf. Query-only history changes preserve the served numbers without new requests. The explicit Calendar view remains available even if its optional preview card is hidden on Timeline.
`/fiction|nonfiction/rankings` redirect to `/rankings?type=` (`next.config.ts`); `reading` redirects to `/`,
whose top is the Reading panel (`ReadingView.tsx`).

Nav: `components/Nav.tsx` · API: `lib/api.ts` · types: `lib/types.ts` · read-only gating:
`lib/readonly.ts` + `lib/readonly-context.tsx`. A new page must be added to this list — the
pre-push doc lint (`scripts/lint_docs.py`) fails otherwise.

## Publishing

The public site is a static snapshot, so **a data commit IS a publish.** Hooks live in
`scripts/hooks/` (`scripts/setup-hooks.sh`; `core.hooksPath` = `scripts/hooks`):

- **pre-commit** regenerates the snapshot (`scripts/export_static_data.py`) and stages it.
- **pre-push** re-checks it with `--check` and blocks a stale snapshot.
- Both run the data lint, and ERROR findings block. Owner-pending excusals go in
  `scripts/lint_allowlist.json`.
- `_path_is_data_input` must cover every snapshot input: `books.db`, `validation/*`,
  `calibration/*`.
- `start.sh` runs `scripts/autopublish.sh`, which auto-commits `books.db` edits. Never
  `--no-verify`. Details are in `README.md`.

## Working rhythm

- One feature per commit. Verify the affected page still works and `test_engine.py` is
  clean, then commit with a descriptive message.
- **Backend tests:** `python3 scripts/run_backend_tests.py` (`-j 4` to parallelise, or name
  words to filter) runs every `test_*.py` and prints one table. CI runs it in
  `.github/workflows/backend-tests.yml` (no `paths:` filter — it skips inside the job only
  when every change is frontend source or Markdown, and falls back to running). Tests must
  pass on a clean checkout: no `apikey.txt`, no untracked local state, and never write the
  repo's `.cold_fold_state.json` (point `core._COLD_FOLD_SIDECAR` at a temp file).
- **Frontend tests:** `cd frontend && npm test` (vitest, node env, pure logic only — no
  jsdom until a component genuinely needs it).
  - CI runs in `.github/workflows/frontend-tests.yml`. It is a required check alongside
    `lint-constraints`, and **must never gain a `paths:` filter** (a skipped required check
    never reports). The filtering lives in the job, fails safe toward running, and excludes
    `frontend/public/data/**`.
  - Don't rename `lint-constraints` or add trigger filters to `constraints.yml`.
  - Frontend tests are not run in the local pre-push hook.
- `cd frontend && npx eslint .` stays at zero errors and zero warnings.
- **Two derived artifacts go stale on different triggers.** Each hashes its own inputs —
  never compare the two hashes:
  - `calibration/residuals.json` (`intervals.engine_hash`: `predict_engine.py` +
    `validate_engine.py`). Regenerate with `python3 validate_engine.py --write-residuals`.
  - `validation/walkforward_*` (`intervals.backtest_engine_hash`: `predict_engine.py`,
    `db_loader.py`, `reresearch_and_measure.py`, `research_predict.py`). Regenerate with
    `python3 walkforward.py` (zero-spend, deterministic).
  - The `backtest-stale` lint WARNs until it is re-run. Re-running changes public figures,
    so it's the owner's call.

## Validation [→ *Walk-forward validation*]

`walkforward.py` is the chronological backtest: each fold trains only on books read before
it, with cache-only, zero API spend. Variants: raw / honest / hybrid / leaky. The honest
walk-forward WA MAE baseline to beat is **0.599** (2026-12-26, 142 folds; was 0.609 on
the 2026-12-18 library — the move is data, not code). Hybrid is the
served headline, and leaky is labelled leaky everywhere. The retired DeltaTracker
(`component_corrections`) layer enters no variant and must never be described as active
(`scripts/lint_constraints.py` keeps it off the prediction path, and keeps the never-merged
within-series signal off by default).

**Walk-forward gate** (`.github/workflows/walkforward-gate.yml` → `ci/walkforward_gate.py`).
A PR touching `walkforward.py`'s import closure runs the backtest twice on one data fixture
(the base branch's `books.db`, caches and conformal table): once with the base code, once with
the PR's. It fails when the honest or hybrid WA MAE rises by more than 0.002, and it reports
conformal-band coverage, never the folds' `resid_sd` interval. It has a `paths:` filter, so it
must never become a required check. Weights are data in `books.db`, so the gate doesn't
measure a weight change; a `walkforward.py` re-run does.

Pages fed from it:
- **`/track-record`** — tenant-scoped `delta_log` via `delta_log_view.visible_rows`.
  Coverage goes through `intervals.interval_for`.
- **`/methodology`** — tenant-scoped `/api/engine-parameters` plus the global
  `/api/engine-validation`. Its numbers are read live.
- **Reviews vs. your taste** (`/methodology`, `influence_split.py`,
  `GET /api/influence-split`) [→ *Reviews vs. taste split*]. Display only, cache-only.
  Its last stage must stay the served `correct_and_predict` WA and its layers must
  telescope to served − reviews. Computed off the request path (stale-while-revalidate
  per tenant); the static export computes it synchronously. Guard: `test_influence_split.py`.
- **Anti-drift rule:** when engine math changes, make sure the new value surfaces through
  `/api/engine-parameters`, and re-read the hand-written prose for conceptual changes.
