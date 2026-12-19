# The Reading Ledger • Visual polish pipeline

## Resume in a new chat

> Read AGENTS.md, docs/roadmap.md and this document. Inspect the current branch, working tree and relevant commits. Resume from the first authorized unfinished row in the delivery table. Preserve existing functionality and record progress here and in the roadmap. The owner prefers 55% Private Library and 45% Modern Ledger. Literary Journal is excluded from the blend. The owner subsequently authorized beginning implementation. See the progress log for scope.

**Current stage** • All 20 rows, Your library and direct card hiding live at `233871a`. The delivery table is complete. Commercial phases 4 and 5 stay deferred.

[Interactive offline comparison](visual-demo.html) · [Original three directions](visual-demo.png) · [Preferred blend](visual-blend.png)

![55% Private Library and 45% Modern Ledger](visual-blend.png)

The HTML opens on D. Select A, B, C or compare all. The preview uses illustrative values, original geometric artwork, system fonts and a shortened mobile Stats layout. Only the concept selector is interactive. The complete requirements below include features beyond this sample. Use this file alone as a portable text handoff or keep the companion files beside it.

## Design decision

| Study | Visual language | Role |
|---|---|---|
| A • Private Library | Parchment, deep green, restrained gold, serif titles, tactile covers | 55%. Owns brand, featured reading, typography, covers and special moments |
| B • Modern Ledger | Clear grid, ivory surfaces, compact metrics, aligned numbers, quiet charts and controls | 45%. Owns information hierarchy, controls, analysis and interaction |
| C • Literary Journal | Expressive magazine typography, saturated art, tilted books and storytelling | 0%. Retain only as an original comparison |
| D • Preferred blend | Forest reading card, upright cover, gold detail, ivory canvas, crisp numeric strip and small green chart | Current preference. Treat the ratio as design direction, not pixel allocation |

The owner's 55/45 preference supersedes the initial 60/30/10 suggestion. Refine the existing brand. Keep the warmth, book focus, four destinations, personalized recommendations, existing light and dark options, analytical depth and desktop information density. References from the audit include Apple Books for covers, Letterboxd for collection browsing, Stripe for analytics, editorial book reviews for typography and Linear for interactions. Create an original identity.

## Delivery order and status

Each priority maps to the original numbered design brief below. Check **Done** only after implementation and verification. Check **Pushed** after verifying the remote contains the implementation. Check **Live** after verifying each affected production target. Use — for inapplicable milestones. Record partial progress, implementation SHA, remote branch, release SHA, tests, evidence, limitations and next action in the log. Keep the short resume summary current. Follow repository rules for local commits. A request for a plan gives no permission to publish or change production.

| # | Work | Brief | Impact | Effort | Done | Pushed | Live |
|---|---|---|---|---|---|---|---|
| 01 | Colors, type, spacing and surfaces | 2–4 | Very high | Medium | [x] | [x] | [x] |
| 02 | Floating actions and mobile overlap | 25 | Very high | Low | [x] | [x] | [x] |
| 03 | Stats homepage | 5–7 | Very high | High | [x] | [x] | [x] |
| 04 | Covers and fallback artwork | 8 | Very high | Medium | [x] | [x] | [x] |
| 05 | Scores and tiers | 9–10 | Very high | Medium | [x] | [x] | [x] |
| 06 | Predict and result presentation | 15–17 | Very high | High | [x] | [x] | [x] |
| 07 | Book detail consolidation | 18 | High | Medium | [x] | [x] | [x] |
| 08 | To-Read toolbar and layout | 13 | High | Medium | [x] | [x] | [x] |
| 09 | Comparisons | 19 | High | Medium | [x] | [x] | [x] |
| 10 | Rankings and browsing modes | 11–12 | High | High | [x] | [x] | [x] |
| 11 | Taste Lab | 21 | High | Medium | [x] | [x] | [x] |
| 12 | Chart consistency | 22 | High | High | [x] | [x] | [x] |
| 13 | Tier List | 24 | Medium-high | Medium | [x] | [x] | [x] |
| 14 | Add a Book | 28 | Medium-high | Medium | [x] | [x] | [x] |
| 15 | Mood controls | 14 | Medium-high | Medium | [x] | [x] | [x] |
| 16 | Prediction history and reveal | 20, 23 | Medium-high | Medium | [x] | [x] | [x] |
| 17 | Navigation and desktop widths | 26–27 | Medium-high | Medium | [x] | [x] | [x] |
| 18 | Dark mode refinement | 2, 22 | High | Medium | [x] | [x] | [x] |
| 19 | Motion, language and feedback | 29–31 | Medium | Medium | [x] | [x] | [x] |
| 20 | Visual, accessibility and regression checks | 1–31 | Very high | Medium | [x] | [x] | [x] |

## 1. Review baseline

The audit used the personal ledger locally at 390 × 844 and 1366 × 844. External cover requests were disabled. Assess actual artwork separately. Main issues were similar white cards, tiny muted text, inconsistent spacing and buttons, small covers and scores, spare desktop space, floating controls covering content, functional but plain charts, an underemphasized home screen and long administrative forms.

Original subjective scores are a record of the design discussion, not release criteria.

| Area | Review /10 | Potential /10 |
|---|---:|---:|
| Visual identity | 7.5 | 9.5 |
| Typography | 7 | 9.5 |
| Color palette | 7.5 | 9.5 |
| Homepage | 6.5 | 9.5 |
| Book presentation | 6 | 9.5 |
| Mobile | 6.5 | 9 |
| Desktop | 7 | 9.5 |
| Charts and analytics | 6.5 | 9.5 |
| Predict | 6 | 9.5 |
| Consistency | 6.5 | 9.5 |
| Dark mode | 7 | 9 |
| Overall | 6.8 | 9.5 |

## A • Visual identity

### 2. Palette

These are proposed starting tokens. Check foreground/background contrast before assigning roles. Reserve gold for exceptional scores, achievements, records and top ranks, with restrained decorative use in the featured book.

| Light | Hex | Purpose |
|---|---|---|
| Warm parchment | #F7F4ED | Ground |
| Ivory | #FFFDF9 | Cards and elevated surfaces |
| Deep forest | #153F35 | Navigation and emphasis |
| Emerald | #237A58 | Primary actions |
| Soft sage | #E2EFE6 | Selected controls |
| Antique gold | #B38B47 | Special recognition |
| Charcoal ink | #242621 | Primary text |
| Warm graphite | #646861 | Secondary text |
| Soft sandstone | #E5DED2 | Dividers and borders |
| Burgundy | #994C49 | Negative changes and destructive actions |

| Dark | Hex |
|---|---|
| Midnight forest | #111A17 |
| Elevated surface | #192520 |
| Secondary surface | #22312B |
| Primary text | #F2EFE6 |
| Secondary text | #B1BEB5 |
| Mint accent | #65C99A |
| Gold accent | #D5B779 |

Use a forest undertone in dark mode. Preserve auto, light and dark controls.

### 3. Typography

| Role | Typeface | Desktop size |
|---|---|---|
| Wordmark | Lora or Newsreader | 26–30 px |
| Page title | Lora | 36–42 px |
| Section title | Lora | 23–27 px |
| Featured book | Lora | 26–32 px |
| Standard book | Lora | 17–19 px |
| Body | Inter | 15–16 px |
| Secondary | Inter | 13–14 px |
| Major scores | Inter, tabular figures | 32–48 px |
| Small labels | Inter | 12–13 px |

Improve author and series readability, secondary contrast and description line spacing. Use uppercase sparingly for small section labels. Standardize headings and numerical alignment. Honor text size settings.

### 4. Surfaces and spacing

Use three levels. Featured books and prediction reveals get rich backgrounds, larger type and cover art. Standard charts and details use ivory, subtle borders and restrained shadow. Rankings and small stats use lightweight rows and rules. Use consistent radii, a four-pixel spacing system, more space between sections and less within groups. Replace nested cards with dividers where practical.

## B • Homepage

### 5. Stats

Keep Stats as home. Present the ledger title, current period and concise personal introduction. Feature Currently Reading with cover, title, author, series, elapsed reading days, Update progress and Rank it where supported. Stack Last Finished and Up Next beside it on desktop, showing actual score/rank and explicitly predicted score respectively. Stack responsively on mobile. Follow with yearly metrics, compact activity chart, personal insights and earlier access to rankings with a cover strip and View all. Retain chart-to-ranking filters. Possible insights include favorite genre, highest-rated author, biggest surprise and best book this year. Show only defensible findings.

### 6. Empty states

Replace the prominent empty green frame and dash with “Ready for your next book?”, the real To-Read count and Choose a book / See Up Next. Alternatively feature the first queued book. Give empty queues, search misses, missing forecast history, empty years, empty unfinished shelves and insufficient analytics a useful explanation and relevant next action. Distinguish errors from empty data.

### 7. Yearly statistics

Compact strip for books read, words read, average score and monthly pace. Include a large number, subdued icon, previous-year comparison, useful sparkline and relevant drill-down. The original layout also proposed genre count as a fourth metric. Pick the most useful fourth slot and retain the other in insights. Support monthly/yearly activity, genre distribution, words and average rating from existing data. Avoid a tall, sparse chart for two years. Retain interactive filtering.

## C • Book presentation

### 8. Cover art

Prefer larger, high-resolution 2:3 covers with realistic shadows, slight spine detail, consistent corners, soft loading transitions and cover-first browsing. Create deterministic typographic fallbacks with title, author, coordinated series design, color, fine border/rule and subtle ornament. Example fallback uses Jade Legacy, Fonda Lee and Green Bone III. Test lost artwork, delayed loads, long titles and series consistency.

### 9. Score hierarchy

Use a large feature score on home, bold right-aligned values in rankings, restrained uncertainty on To-Read, a score and tier emblem in details, paired prominent numbers in comparisons, brief reveals in Predict and supporting scores on Tier List. Example layout shows 9.28, Predicted score, S tier, rank #4 and a marked 7.94–10.00 range. Use actual server values and appropriate coverage labels. Distinguish ratings, predictions, refinements, mood fit and frozen history through labels, typography and borders. Preserve the meaning of existing score colors.

### 10. Tier identity

Proposed tier hues are S+ antique gold, S deep emerald, A rich teal, B muted blue, C warm bronze, D terracotta and F burgundy. Coordinate both themes. Apply subtle S+ borders, restrained highest-rated emblems, consistent badges, personal top-ten recognition and distinct predicted versus achieved treatment. Keep thresholds and rank logic intact.

## D • Rankings and To-Read

### 11. Browsing modes

Offer a compact list with rank, cover, title, author, genre, right-aligned score and tier. Offer a cover grid with scores and a detailed table with rank, title, author, genre, year, weighted average, selected components and prediction differences where available. Remember the preferred mode. Keep sorting, filtering and details accessible in each mode.

### 12. Top books

Develop the existing top three into a collapsible featured section. Use second, first, third order with a slightly larger center cover, restrained gold, coordinated accents, authors and scores. Keep a compact phone option. Reuse for year, genre and author rankings.

### 13. To-Read controls

Move result count into the heading. Put search first, then Books / Series and a styled Up Next filter chip, then Mood / Filters / Sort with direction. Show active badges only as needed. Reduce vertical gaps and test sticky controls. Expose more results immediately on mobile. Preserve combining the Up Next filter with books or series, all advanced filters, full-precision ordering, mood clearing, shelf switching and separate deliberate queue order.

### 14. Mood controls

Provide selectable tiles with coordinated line icons, clear active states, weight sliders, selected-mood summaries, visible reset and an indication when rankings change. Optional gentle reorder movement. Illustrative themes include action, mystery, emotional, worldbuilding, atmospheric, fast-paced, complex and beautiful prose. Map to supported moods and keep existing scoring behavior.

## E • Prediction experience

### 15. Predict

Center a focused “What should you read next?” composition. Present A book / A series / Recommendations, an inviting title, author or request box, shelf selector, prominent Predict action, useful example chips and recent predictions. Examples include fantasy with exceptional endings, a book like Toll the Hounds and underrated science fiction. Prefer “Get a prediction based on your ratings, preferences and reading history.” Keep technical depth available. Preserve single-title resolution, author clarification, discovery, refresh and nonfiction.

### 16. Progress

Show only known milestones such as book identification, existing research found, preference application, ranking, confirmed save and additional reviews. For lists show real completed/total counts, titles and scores as they arrive, and pending research. Keep Stop, partial failure, retry, resume and Undo available. Never invent percentages, add waiting time or imply research ran on skipped paths.

### 17. Prediction reveal

Use a featured cover with subtle color tint, title, author, score, predicted tier, expected rank, interval visualization and confirmed save status. Include Why this score? and Add to Up Next for eligible saved works. Brief score count-up, cover fade, badge reveal and smooth refinement transition should respect reduced motion. Preserve immediate visibility, missing/stale cases and truthful status.

## F • Detail and comparison

### 18. Book details

Remove the repeated score, range, genre, series and word count observed in the Jade Legacy sheet. Give them one authoritative header with cover, title, author, series position, score, tier and ranking. Group Up Next, Compare, Rank it and secondary actions. Organize Overview / Scores / Prediction / History where applicable. Keep description, reasons, components, related series, notes, read dates, editing and history accessible with existing shelf, completion, privacy and read-only conditions.

### 19. Comparison

Align covers, titles and large scores. Highlight the overall difference, provide mirrored horizontal category bars, subtle winner and near-tie treatments, an overlap graphic where intervals exist, and clear mood and category winners. Keep book identifiers visible on scroll. Retain expandable component details and a numerical table. Keep direct queue actions, picker, return to details and existing finished-book comparison. Never infer unavailable ranges or declare certainty from a small gap.

### 20. Post-rating reveal

After submitting ratings, let the reader reveal the frozen forecast and recorded rating side by side, signed difference and concise takeaway. Show range inclusion and largest component disagreement only where recorded. Highlight close predictions, surprises and top-ten finishes subtly. Link Track Record. Label live, workbook, reconstructed, unknown and later recalculated values separately. A reader-facing “above forecast” uses actual minus predicted. Explicitly distinguish the Delta Log's opposite convention.

## G • Analytics

### 21. Taste Lab

Place Your reading profile ahead of the filter wall. Lead with a grounded personal summary and book, author and genre totals, then strongest preferences and year-over-year comparisons. Any descriptive profile name requires evidence. Use a searchable mobile genre selector with frequent genres exposed. Keep existing filters, strongest findings, five dimensions, correlations, sample sizes, detailed analytics and expandable technical explanations.

### 22. Charts

Share chart rules for Stats, Taste Lab, Breakdowns, Track Record, Genre Prediction, Calibration, Year in Review, Wrapped and series analysis. Standardize colors, legends, labels, tabular numbers, tooltips, touch targets, height, margins and gridline restraint. Provide a short evidence-based takeaway and subtle entrance motion. Check contrast and interaction in both themes. Preserve all drill-downs.

### 23. Delta Log

Consider Prediction History as the reader-facing title while preserving the route and technical terminology. Lead with average error, within-range rate for eligible records and forecast count. Follow with trend, All / Surprises / Disappointments and recent book rows with cover, prediction, rating and labeled gap. Move the long component drift stack into an expandable chart. Preserve detailed records, source filtering and historical sign convention. Avoid mixing reconstructions with live accuracy claims.

### 24. Tier List

Larger covers, polished sticky tier identifiers, collapsible tiers, lightly tinted backgrounds, featured top tier, compact distribution, cover/title modes, efficient large-tier browsing and better share-image formatting. Retain existing year selection and tier math. Keep books visually dominant.

## H • Mobile and desktop

### 25. Floating buttons

Observed overlap on To-Read, Up Next removal buttons, Taste Lab, rankings and Tier List. Preserve direct Predict and Add a Book actions. Preferred option C keeps both buttons smaller, hides on downward scroll, restores on upward scroll, reserves bottom space and repositions for expanded books. Alternative A uses an integrated two-action dock above navigation. Alternative B uses a compact expanding menu. Test keyboard access, safe areas, first and last rows, open sheets and touch targets before selecting.

### 26. Desktop header

Consider a custom book/ledger mark, stronger wordmark, clearer groups and active state, refined dropdowns, prominent search, visible Predict and Add Book, and discreet profile/settings access. Use coordinated icons. Preserve Stats, Reading, Explore, More, shortcuts, routes, floating mobile actions and read-only behavior.

### 27. Proposed desktop maximum widths

| Page | Width |
|---|---|
| Predict | 760–860 px |
| Add a Book | 820–960 px |
| Stats | 1,200 px |
| To-Read | 1,160 px |
| Rankings | 1,200 px |
| Taste Lab | 1,200 px |
| Comparisons | 1,040 px |
| Advanced analytics | 1,280 px |

Keep forms readable and allow room for tables, side-by-side information and cover grids. Adapt to smaller screens and zoom.

### 28. Add a Book

Keep one continuous form with navigable Book details / Ratings / Finish sections. Include a cover preview, sticky progress, clearer categories and completion counts, refined sliders and aligned numeric inputs. Allow collapsing completed sections. Keep sticky save, existing standing preview, current weighted average, estimated rank, optional-field labels, validation, draft safety and seeded details. Keep historical forecasts hidden until after rating.

## I • Finishing details

### 29. Motion

| Interaction | Proposed duration |
|---|---|
| Hover | 120 ms |
| Filter selection | 150 ms |
| Dropdown | 180 ms |
| Card expansion | 220 ms |
| Bottom sheet | 250 ms |
| Book reordering | 250–350 ms |
| Score reveal | 300–450 ms |

Most motion should take 150–350 ms. Add subtle cover elevation, tab transitions, consistent skeletons, save confirmations, Undo notices, gentle charts, focus indicators and reduced-motion equivalents. Timing must never delay access to a streamed score.

### 30. Language

| Current | Proposed reader label |
|---|---|
| Pred WA | Predicted score |
| WA | Score |
| Delta Log | Prediction History |
| Component correlation with WA | What drives your ratings |
| Re-predict | Refresh prediction |
| 80% likely | Prediction range |
| LLM | AI research |
| Predicted rank | Expected ranking |
| Baseline re-prediction | Updated recommendations |

Retain Weighted Average in explanations, distinguish different scoring metrics and disclose uncertainty coverage. Keep refresh costs and research scope clear.

### 31. Feedback

Green checkmarks for confirmed saves, amber for missing or recoverable information, burgundy for failures. Combine color with text and icons. Use subtle skeletons, inline retries, consistent notices and readable offline states. Explicitly distinguish saving, saved, queued, updated, unchanged, skipped and unavailable. Keep Undo truthful.

## Constraints and acceptance

Avoid excessive glass effects, neon, purple AI gradients, oversized decoration, heavy gamification, animated backgrounds, ubiquitous carousels, hidden analytics, generic dashboard typography, extra navigation destinations or lower desktop information density. Preserve model quality, personalized calculations, calibration, forecast history, access controls and personal data. No artificial progress, assumed accuracy or invented user insights. The examples are design references only.

For each applicable row, capture before/after screens at 390 and 1366 px in both themes. Exercise narrow widths, text scaling, long titles, cover failures, keyboard order, focus, touch targets, contrast, reduced motion, empty/loading/error/success states and desktop density. Check personal and read-only views. Re-run the five navigation journeys in docs/navigation.md, including the one-tap comparison queue action, preserved filters, draft protection, finish and reveal. Check both shelves and active/cleared moods. Use disposable data. Compare fixed prediction outputs and timing if affected. Run relevant automated tests, TypeScript, build and constraint checks. Record any limitations. Never mark an unverified release live.

## Progress log

- 2026-12-18 · Proposal review at `d4c3e7f` on `dev/review-recovery`. Offline Chromium loaded the HTML in memory because local file navigation was blocked. At 390 × 844 and 1366 × 844, D opened by default and A, B, C, Compare all and return to D passed. C remains comparison only. Await explicit instructions before row 01 (brief 2–4). No implementation or release.

- Design review and A/B/C studies completed. Owner leaned toward a 55% Private Library and 45% Modern Ledger direction. D added for review. No redesign work shipped.
- 2026-12-18 · Row 01 (brief 2–4) · `a194f11` on local `dev/review-recovery`. Applied D to shared light/dark tokens, headings, card spacing, score figures and featured reading. Darkened light emerald for contrast. Kept white tier labels separate from mint action text. No scoring or data changes.
  - Chromium Stats before/after at 390 and 1366 × 844 in both themes on the read-only snapshot and disposable personal ledger. Also checked 320 px with large text, reduced motion and missing artwork. Verified populated forest card and fixed a clipped desktop title. Sampled text contrasts ≥4.87:1 on plain surfaces. Real cover tints and a full accessibility audit remain unverified.
  - Mobile To-Read search → compare → one-tap queue (#12) retained the search. Restored 14 draft scores, finished and revealed forecast 9.04 vs rating 8.00. Desktop dark mode activated and reset both shelves’ moods. Floating buttons still cover some content (row 02).
  - 226 standard frontend tests passed. Showcase flags hide Up Next and cause one personal-navigation test to fail if carried into Vitest. TypeScript and showcase Webpack build used temporary local Lora/Inter files for unavailable Google Fonts. Constraint lint had only the existing stale backtest warning. No push or deployment.
- 2026-12-18 · Row 02 (brief 25) · `ce2ae3e` on local `dev/review-recovery`. Chose a variant of dock A beside the four tabs. Scroll hiding alone leaves initial overlap. Tablet layouts reserve only the space missing from the outer margin. Desktop keeps the floating stack. No push or deployment.
  - Chromium personal copy, light and dark Stats at 320, 390, 768, 1024 and 1366 px. Phone actions measured 44 × 44. At 320 px with simulated 34 px bottom and 8 px side insets all labels fit and first/last Up Next removal controls passed hit tests. Also checked expansion, To-Read, Taste Lab, Tier List, Rankings, menu dismissal and keyboard Add. Predict navigation initially hit a temporary local fetch error. Retest verified both sheets opened. Read-only Stats omitted both links.
  - 226 tests, TypeScript and showcase Webpack build passed using the local font setup above. Constraint lint retained the stale backtest warning. Physical devices remain untested. Next review Stats populated and empty states (03).
- 2026-12-18 · Row 03 (brief 5–7) · `fa9421b` on local `dev/review-recovery`. Stats features the current read or first queued book. Kept Check in, Prediction and Rank it. Added yearly comparisons, pace, monthly detail, genre insight and ranking shortcuts. Each finish uses the latest WA. Missing months stay out of the monthly chart. No push or deployment.
  - Chromium checked personal and read-only Stats at 320 (large text), 390, 768 and 1366 px in both themes, including year selection, clearing, monthly detail and ranking jumps. Disposable showcase fixtures passed empty, failed status and multiple current reads. Personal mobile journey passed Check in, Prediction, compare, one-tap queue with retained search, draft recovery, finish and reveal (8.97 forecast vs 8.00 rating).
  - 228 frontend tests, TypeScript and showcase Webpack build passed with local Lora/Inter. Existing stale backtest warning only. No authenticated goal edits, physical-device checks or live artwork verification. Next inspect missing and delayed covers in row 04.
- 2026-12-18 · Row 04 (brief 8) · `a30a05c` on local `dev/visual-polish`. Owner requested continuing from Claude’s changes. Reviewed 13 main commits since `6a1dfb5`, including refreshed data, Stop reading, To-Read sheet, cover art and the Private Library direction. Use the main design for existing surfaces and the 55/45 blend for remaining details. Earlier work preserved at `checkpoint/visual-before-main` (`ae6cdf3`). Separate CI branches excluded.
  - Kept the six jacket colors and Plain mode. Coordinated series artwork, added Roman volumes and a subtle spine, and retried medium artwork when large images failed. Preserved existing image lookup and scoring. Restored monthly Stats and year ranking links alongside the new tiles.
  - 243 frontend tests, 53 reading-date checks, TypeScript, constraint lint and showcase Webpack build passed with local Lora/Inter. Chromium checked both themes at 320, 390, 768 and 1366 px, year selection, clearing and ranking links. Simulated missing, delayed and failed images, medium retry and Plain mode. Disposable personal ledger passed start, cancel, Check in, Prediction, Stop reading, compare, queue with retained search, draft recovery, ranking and forecast reveal. Physical devices and live artwork remain unchecked. No push or deployment. Next review row 05.
- 2026-12-18 · Row 05 (briefs 9–10) · `d6c4742` on local `dev/visual-polish`. Retained Claude’s seven hues, gold #1 and existing podium. Added gold accents for S+ and positions through ten in descending WA rankings. Aligned desktop scores at the right and kept mobile cover badges. Dashed prediction outlines, explicit sheet labels and paired comparison scores use existing values. No threshold, rank, model or interval changes.
  - 243 tests, TypeScript, constraint lint and showcase Webpack build passed using local fonts. Chromium checked ranking alignment and overflow in both themes at 320, 390, 768 and 1366 px, rated and predicted sheets, and two predicted comparison scores. No physical device or production checks. No push or deployment. Next review Predict and result presentation.
- 2026-12-18 · Row 06 (briefs 15–17) · `2bd7054` on local `dev/visual-polish`. The three request guides change examples and prompts without rewriting drafts. The original discovery, score and save flow remains. Counts now say processed because skips and failures also advance the counter. Results show the server tier using fiction WA or nonfiction total average, expected rank, confirmed saves, stale calibration and Why this score? Older responses without tiers remain usable.
  - 243 frontend tests, 10 prediction speed tests, 43 re-prediction checks and 2 new tier tests passed. TypeScript, constraint lint and showcase Webpack build passed with local fonts. Chromium checked restored results on both shelves at 320, 390, 768 and 1366 px in both themes with reduced motion. Simulated a two-book run with a pending score, one successful save and one failed prediction. No paid research, live saves, physical device checks, push or deployment. Next consolidate book details.
- 2026-12-18 · Row 07 (brief 18) · `a80ecf8` on local `dev/visual-polish`. Grouped eligible actions and moved series, rank and interval information into the shared header. Search reuses the To-Read sheet. Predict keeps neighboring books without a second copy of the selected result. Overview, Scores and private History sections keep existing editors and privacy checks. Prediction breakdown contains the detailed arithmetic.
  - 243 frontend tests, TypeScript, constraint lint and showcase Webpack build with local fonts passed. Chromium checked Jade Legacy on personal and read-only data at 320, 390, 768 and 1366 px in both themes, including compare and return with filter retained. Checked private history visibility, search and a simulated multi-book Predict result with stale calibration. Personal and showcase snapshots have different scores and ranks. Live cover and page lookups were unavailable. No physical device checks, push or deployment. Next review the To-Read toolbar and layout.
- 2026-12-18 · Release attempt for rows 01–07 through `db0e211`. Per-commit constraint lint passed. Git and GitHub API writes denied. The old origin resolves to `MillenniaCP/BookRankingAPP`. Remote main remained at `a260855`, with no remote `dev/visual-polish` branch. After write access is restored, verify the branch, CI and production deployments on both Vercel projects and Railway before row 08.
- 2026-12-18 · GitHub push verified on `dev/visual-polish` at `fd85e06` after transfer back to Jerseymike18. Rows 01–03 refer to the reconciled designs on the current branch. Original checkpoint designs remain separate.
- 2026-12-18 UTC · Rows 01–07 · Fast-forwarded Jerseymike18/BookRankingAPP main from `a260855` to `fd85e06`. Frontend, backend and constraint checks passed on both branches. GitHub reports production success for Vercel personal app 8674258584 and showcase 8674259051. Public /try and showcase /stats served the updated detail styles. Showcase Stats included monthly activity and ranking rows, and /read-queue loaded. No signed-in smoke test. Railway /health passed but /api/version returned `d2248c5`. Row 06 needs the new predicted tier fields on Railway. No row 08 edits.
- 2026-12-18 UTC · Railway production deployment `efc64567-d2a8-4518-9eb7-c917155c204c` succeeded after manually deploying main commit `fd85e06` to the existing service. Initial 502s cleared. Repeated /api/version and /health checks confirmed the release and healthy service. The service continues to follow main. Verify automatic deployment on the next push. Rows 01–07 live.
- 2026-12-18 UTC · Row 08 (brief 13) · `cab2cc3` local on `dev/visual-polish`. Moved count into heading, put search above Books, Series and Up Next, and kept Mood, Filters and Sort visible on scroll. Active mood weights and Reset remain available when collapsed. Opening Mood brings the dials into view after scrolling. First result started at 244 px on the phone layouts.
  - 243 frontend tests, constraint lint, TypeScript and showcase Webpack build with local fonts passed. Chromium checked personal and read-only data in light and dark at 320 (large text), 390, 768 and 1366 px. Verified sticky controls, desktop filter placement, mood reset, direction reversal on both shelves, series filtering and clearing, and single-result title search. Personal Up Next narrowed 594 books to 12 and stayed selected for 3 series. Showcase hid the private chip. No physical device checks, push or deployment. Next is row 09, Comparisons.
- 2026-12-19 UTC · Row 09 (brief 19) · `6a0be98` on local `dev/visual-polish`. Aligned scores, sticky titles, mirrored category bars, expandable numerical tables and shared interval graphic. Personal and showcase checks passed for predicted and rated comparisons. No push or deployment.
  - Differences below 0.10 get restrained styling only. Existing even threshold, category counts and score calculations remain unchanged. Both ranges must exist for the graphic. Personal Jade Legacy vs War and Remembrance showed a 0.01 WA near tie and a different mood leader. Showcase showed a 0.33 WA gap. Checked overlap, personal queue controls without writes, keyboard expansion, sticky labels, return, no-match search and focus after picking the last rated book.
  - 243 tests, TypeScript, constraint lint and showcase Webpack build with local fonts passed. Chromium captured before and after at 390 and 1366 px in both themes plus 320 px with large text. Fixed dark summary contrast. External page lookups unavailable, fallback covers exercised. No physical device checks. Next is row 10.
- 2026-12-19 UTC · Row 10 (briefs 11–12) · `b130eea` local on `dev/visual-polish`. Remembered List, Grid and Table views, collapsible top three, shared sorting and author filtering. Corrected Delta Log labels in `22cd86a` after checking the writer and all 153 local entries. Actual minus predicted, no data changes. No push or deployment.
  - List starts at rank four only when featuring three books. Grid and Table always include the leaders. Table offers two component selectors and a sticky title column. Only personal fiction shows logged differences and forecast sources. Read-only views omit the column. All-time shortcuts reset filters and sorting while retaining the display preference.
  - 243 frontend tests, TypeScript, constraint lint and showcase Webpack build with local fonts passed. Chromium captured before and after at 390 and 1366 px in light and dark plus 320 px with large text. Personal and showcase checks covered collapse, details in each mode, reversing WA order, author podium, reload, reset, Epic Fantasy in 2026 and Plot sorting. External page lookup blocked, fallback covers exercised. No physical device checks. Next is row 11, Taste Lab.
- 2026-12-19 UTC · Row 11 (brief 21) · `c6d5566` local on `dev/visual-polish`. Taste Lab now leads with a fiction profile, counts, strongest correlations and qualifying years. Frequent genres and searchable filters update all seven analytics sections. No push or deployment.
  - Kept the existing calculations and four-book threshold. Added expandable explanations, a matching loading layout and stable SVG positions for the length chart after a server/browser rounding warning. No scoring changes.
  - 243 frontend tests, TypeScript, constraint lint and showcase Webpack build with local fonts passed. Chromium captured before and after at 390 and 1366 px in both themes plus 320 px with large text. Personal and showcase checks covered 156 books, 62 Epic Fantasy, one Cyberpunk with no correlation summary, empty search results, keyboard selection, Escape, reset and expanding explanations. No physical device checks. Next is row 12, Chart consistency.
- 2026-12-19 UTC · Row 12 (brief 22) · `3812490` local on `dev/visual-polish`. Shared chart controls and responsive plots, Stats genre picker, coverage and trust markers, month labels and series adjustment summaries. Corrected Track Record’s scatter legend and replaced unconditional improvement and coverage claims with measured values. No push or deployment.
  - 243 frontend tests, TypeScript, constraint lint and showcase Webpack build with local fonts passed. Taste Lab before and after at 320, 390 and 1366 px in both themes. Verified new Track Record and Stats layouts at those widths. Chromium exercised five chart pickers, keyboard navigation, Escape, filter reset, year and genre drill-downs, 12 calibration bars and 27 series adjustments in personal and showcase builds. Touch emulation checked a genre point, series detail, Year in Review labels and 2025 Wrapped navigation.
  - Genre Prediction used simulated responses with and without intervals to avoid a paid call. Verified the showcase read-only gate. External cover and page requests were blocked. No physical device or production tests. Next is row 13, Tier List.
- 2026-12-19 UTC · Rows 08–12 pushed to `dev/visual-polish` at `41a8247`. Fast-forwarded main from `fd85e06` after successful previews. Frontend, backend and constraint checks passed on both branches. Vercel personal 8679525009 and showcase 8679531812 succeeded. Verified all five rows’ styles on /try and showcase /stats, plus showcase rankings, Taste Lab, To-Read and Track Record. No signed-in production test. Railway manually deployed `41a8247` to the existing service (821f5538-4393-42f6-bcf9-42ba4ec9d63a). Verified /api/version and /health. Automatic Railway deployment remains unconfirmed. Next is row 13, Tier List.
- 2026-12-19 UTC · Owner request outside the visual sequence · `14786d4` local on `dev/visual-polish`. 122 optional card choices on Stats, Profile, Taste Lab, Year in Review, Wrapped, Timeline, Series, Series Breakdown, Track Record, Calibration, Delta Log and Methodology. Rankings and series lists retain the top three when their podium is hidden. Core records, filters and editing controls stay available.
  - Chromium checked one editor per page, hide all and restore on all 12 pages at 1366 px. At 390 px checked reload, restore one, cancel and show all on Stats, Profile, Taste Lab, Wrapped and Series. Confirmed Stats and Taste Lab in the read-only showcase have no editor. Simulated two accounts, switching during edit, sign-out, save failure and retry. Hosted accounts remain untested.
  - 246 frontend tests, TypeScript and showcase Webpack build with local fonts passed. Constraint lint flagged the unchanged calibration residual for review. It remains diagnostic only. Two existing React effect lint errors in RankingsView reproduced on the parent commit.
  - No push or deploy. Check two signed-in accounts before release. Next visual work is row 13.
- 2026-12-19 UTC · Personal cards shipped at `77d49c5` on both branches. Railway serves that SHA. Both Vercel sites serve the same app after the docs-only retry `6841caf` on main. See roadmap for deployment IDs and check timing. No hosted account test.
- 2026-12-19 UTC · Row 13 (brief 24) · `cc952b0` local on `dev/visual-polish`. Larger covers, featured highest populated tier, sticky collapsible markers, compact jump controls and cover/title browsing. Optional PNG summarizes the leading title and total in each populated tier for the selected shelf and year. Existing share links and scoring unchanged.
  - Chromium showcase before and after at 320, 390 and 1366 px in both themes. Network calls for external covers blocked. Verified keyboard detail opening, collapse, jump and expand, sticky marker, 156 fiction books, 74 for 2025, download and 6 nonfiction books. No physical device test.
  - 246 tests, TypeScript, changed-file ESLint, constraint lint and showcase Webpack build with local fonts passed. Final PNG color token cleanup checked with TypeScript, lint and repeat browser download. No push or deployment for this row. Next is row 14.
- 2026-12-19 UTC · Rows 14–17 · `94e1f23` local on `dev/visual-polish`. Sticky Add steps and save, collapsible rated categories, selectable mood tiles and actual movement counts, recorded history with source and gap filters, live-only summary, opt-in forecast reveal, desktop actions and page widths. Tier math and prediction calculations unchanged.
  - Brief 20 described an opposite sign, but `db_write.log_delta` already records actual minus predicted. Retained that convention. Added existing nullable bounds and forecast author to the scoped API response. No range inferred. No schema writes.
  - Disposable SQLite and Chromium at 390 and 1366 px in both themes, also 320 px. Checked header at 768–1366, required-score validation, drafts, both shelves' mood weights and reset, filtered history and component detail. Repeated Stats → search → compare → queue → return with filter → rank → restore → save → reveal at both widths. Background peer research disabled. Found and corrected a narrow history overflow. No physical device or paid prediction test.
  - 248 frontend tests, 46 checkpoint assertions, TypeScript, constraint lint and showcase build with local fonts passed. First release batch includes local Tier List work from row 13.
- 2026-12-19 UTC · Rows 13–17 · Promoted `6c976ef` from `dev/visual-polish` to `main` after both previews, frontend and backend tests and constraint lint passed. Vercel personal 8679993698 and showcase 8680005293 succeeded. Railway reported the same revision, two pinned workers and healthy status. Public smoke checks confirmed styles for all five rows on both sites and Tier List with private controls absent on the showcase. No hosted account writes.
- 2026-12-19 UTC · Rows 18–20 · Local only. `b69c444` improves theme contrast. `a75b1bc` and `ad839bf` clarify prediction, connection, Undo and note feedback. `6070ec1` adds local browser checks. Both frontend modes passed 252 tests. TypeScript, constraint lint and the showcase build passed. The delivery table is complete.
  - Briefs 2, 22 and 29–31. Check muted text, chart marks and action fills in both palettes. Streamed results enter without a stagger. The notes editor waits for a successful fetch, preserves an unsaved edit on failure and supports retry. Offline warnings make no sync promise. Scoring and research calls unchanged.
  - Run `python scripts/check_visual_layout.py --port PORT` against disposable personal data and repeat with `--showcase` against the read-only build. Chromium checked Stats, Analytics, To-Read and Tier List at 320, 390, 1024 and 1366 px with 100% and 125% root text, reduced motion, cover failures, keyboard sheet entry and Escape, connectivity and mocked note failures, retry and save. Captured both themes at phone and desktop widths before and after.
  - Reran the five reading journeys at 390 and 1366 px on disposable SQLite, including retained filters, queue action, draft reload and finish reveal. The first phone run timed out opening Reading. Waiting for the local page to finish loading before tapping resolved it. Also checked long-title validation, history filters and active and cleared moods on both shelves. Local fonts substituted during the build. No physical-device, hosted private account, screen-reader or paid prediction tests.
- 2026-12-19 UTC · Owner authorized the final three rows. Pushed `3e9a775` to `dev/visual-polish` and promoted it to `main` after GitHub tests, constraint lint and both previews passed. Vercel production succeeded for book-ranking-app 8680150777 and the-reading-ledger 8680141302. Public Chromium checks passed on /try and showcase /analytics at 390 and 1366 px in both themes. Verified colors, page width, offline and reconnect notices, chart accessibility label and read-only guards. No hosted private account writes. Railway remained healthy at `6c976ef` with unchanged backend code. All 20 rows are live.
- 2026-12-19 UTC · Personal cards follow-up `aec3bb8` local on `dev/visual-polish`. The × saves the same per-page preference as Customize cards. Restore with the checkbox and Save. Visible choices follow page order, hidden choices retain their slots and unavailable choices follow. Wrapped keeps story order. Local Chromium verified hide, reload and restore on Stats, Taste Lab, Series, Year in Review and Wrapped. Checked read-only controls, TypeScript, constraint lint, showcase build with local fonts and 254 frontend tests. No hosted account writes. Await owner release instruction.
- 2026-12-19 UTC · Combined release `233871a` pushed to `dev/visual-polish` and `main` after GitHub checks and both previews passed. Vercel production succeeded for book-ranking-app 8680345679 and the-reading-ledger 8680334824. The logo opens Your library at `/` on desktop and mobile. Stats remains at `/stats`. Home and Stats store independent hidden cards. The × hides a card and Customize cards restores it. 254 tests, constraint lint, local production build with substitute fonts and both browser modes passed. Verified live showcase navigation at 320, 390 and 1366 px, personal login redirect and both sites’ styles. Hide, reload and restore tested locally on disposable data. No hosted private account writes or backend changes.
- 2026-12-19 UTC · Card controls `7a8fe02` and `30b8cdc` pushed to dev/visual-polish and main. Both previews and GitHub checks passed. Vercel personal 8680482094 and showcase 8680475049 succeeded. Later production `fabcb70` retains both changes. Verified live styles, login redirect and showcase read-only controls. Gesture checks used local Chromium emulation and disposable data.
- Reader improvements 2 · `e61cf64` · Home reuses the existing bet card and served fiction predictions for up to three picks, prioritizing distinct authors and earlier available volumes. 269 tests, TypeScript, targeted ESLint and constraint lint passed. Local Chromium verified the fiction link and widths 320, 390 and 1366 at 125% text. No production changes.
- Reader improvements 6–10 · `186c7d1` merged the concurrent Rank it word-count fix `23dfd9c` and passed both previews and all GitHub checks before main promotion. Both production Vercel projects and Railway succeeded. Public Home served explanations, /timeline the calendar and /rankings the new filters. Personal /try served the skip link and Railway /health returned 200. 273 frontend tests, TypeScript, targeted ESLint and constraints passed. Simulated reader switching, sign-out and failed shelf saves preserved isolation. No authenticated production changes.
- Reader improvements 3–5 · `75ed3b0` shipped Timeline calendar, personal shelves and Rankings filters. 1–2 shipped at `16d88c5`. See roadmap for verification and scope.
- Reader improvements 1 · `4a0358a` · Customize cards uses up/down controls within sections. Reset order preserves visibility. Single cards and cards tied to separate headings stay in place. Hosted preferences use account metadata, local development uses tab storage. Verified with disposable data and Chromium keyboard and touch emulation. Cancel, save, reload, hide/restore and reset checked. 267 frontend tests, TypeScript, constraint lint, showcase build with local fonts and personal and read-only layout checks passed. Signed-in cross-device sync remains unverified. No production writes.
- New entry template — Date · priority and brief numbers · decision and evidence · implementation SHA · pushed branch and SHA · deployed targets and SHA · open issues · next action.
