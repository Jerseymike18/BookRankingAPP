# Phase 3 • Reading journeys

Chromium, personal ledger on disposable SQLite, 390 × 844 and 1366 × 844.
The same controls were available at both widths. Count taps on controls,
including selecting a text field. Exclude typing, scrolling, waiting and
rating individual components. Counts describe the scripted path. Human
hesitation and accidental wrong turns require a user study.

| Journey | Earlier path | Current path | What changed |
|---|---|---|---|
| Find an unread book from Stats | 4 | 4 | Reading → To-Read → title field → match |
| Compare it with a named second book | 3 | 3 | Compare → search field → match |
| Queue a choice from comparison | 6–8 | 1 | Add to Up Next on either card |
| Finish the original selection from comparison | Re-enter book details in the floating form | 3 | Back to the book → Rank it → submit after rating |
| Check the forecast after submission | 1 | 1 | Show forecast and rating |

The earlier queue walkthrough used Pick another book → Back to the book →
Close → Reading → Up Next → title field → Add → Save queue. Closing the
comparison outright skips the first two taps. Both widths lost the title
query on browser Back after the trip to Up Next. The inline action keeps
the comparison open and the query intact. The test checks the entire
previous queue as a prefix of the saved order.

Two detours surfaced in the walkthrough. Returning to the book previously
went through the picker. Also, opening the rating sheet ignored the book
in the link. The sheet and full page now share one form and the same
prefill rules. The rating form keeps component scores blank. An existing
draft for a different title requires confirmation before replacement.

Keep Stats, Reading, Explore and More, manual ordering, direct routes and
the floating actions. No observed task required merging top-level destinations.
Opening the full queue editor separately still leaves To-Read. This change
does not persist filters across arbitrary navigation.

## Repeat the check

Run `scripts/check_prediction_flows.py` with its local development frontend
and disposable backend. It creates synthetic recommendations, compares two
from Stats, appends one, verifies order and search state, rates it and checks
the recorded forecast. The background peer research worker is disabled for
these finishes. The forecast history endpoint is fiction-only.
