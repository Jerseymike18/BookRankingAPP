# Taste-matched reviewers — walk-forward ship test (UCSD Goodreads 2017)

Strictly past-only: neighbours are matched on the fold's past pool books only (≥ 10 in common, r ≥ 0.3, top 50); the correction slope β is fitted on earlier folds only (identity until 20 scored folds). Baseline = the LIVE hybrid walk-forward. Paired bootstrap (4000); **ship needs Δ CI entirely below 0 on time** and no significant loss on the holdouts. Zero API. Aggregates only; the dataset is not committed.

## Split: time  (n=138)

Folds with a neighbour score: **104 / 138** (median 50 neighbours).

| variant | WA MAE | Δ vs hybrid [95% CI] | Spearman ρ | last tuning |
| --- | --- | --- | --- | --- |
| hybrid (live) | 0.577 | — | 0.738 | — |
| + reviewers (nested β) | 0.584 | +0.007 [-0.003, +0.018] | 0.732 | β=-0.001 |
| + reviewers (nested β, shrunk) | 0.581 | +0.004 [-0.003, +0.012] | 0.733 | shrink=0.0 |

Past-only neighbour score vs what the engine misses (actual − pred): Spearman **-0.051** (p=0.604, n=104). On the scored folds only: hybrid MAE 0.556 → 0.566.

## Split: author  (n=132)

Folds with a neighbour score: **100 / 132** (median 50 neighbours).

| variant | WA MAE | Δ vs hybrid [95% CI] | Spearman ρ | last tuning |
| --- | --- | --- | --- | --- |
| hybrid (live) | 0.784 | — | 0.477 | — |
| + reviewers (nested β) | 0.792 | +0.008 [-0.018, +0.034] | 0.451 | β=-0.402 |
| + reviewers (nested β, shrunk) | 0.793 | +0.009 [-0.009, +0.028] | 0.458 | shrink=0.0 |

Past-only neighbour score vs what the engine misses (actual − pred): Spearman **-0.099** (p=0.326, n=100). On the scored folds only: hybrid MAE 0.781 → 0.791.

## Split: series  (n=136)

Folds with a neighbour score: **104 / 136** (median 50 neighbours).

| variant | WA MAE | Δ vs hybrid [95% CI] | Spearman ρ | last tuning |
| --- | --- | --- | --- | --- |
| hybrid (live) | 0.778 | — | 0.516 | — |
| + reviewers (nested β) | 0.809 | +0.031 [+0.000, +0.065] ❌ worse | 0.469 | β=-0.448 |
| + reviewers (nested β, shrunk) | 0.783 | +0.005 [-0.003, +0.015] | 0.514 | shrink=0.0 |

Past-only neighbour score vs what the engine misses (actual − pred): Spearman **-0.118** (p=0.231, n=104). On the scored folds only: hybrid MAE 0.792 → 0.833.

## Verdict

**NO-GO** — no nested variant beats the live hybrid with a CI below 0 on the time split.
## Why the feasibility signal disappeared

Time split, past-only neighbour score vs the engine's residual, by size of the past pool:
15–60 books ρ −0.04 (n=34) · 60–100 ρ +0.07 (n=27) · 100–200 ρ −0.12 (n=43) — no growth as the
library grows. Matching the same neighbours on ALL other books (future ones included) brings
back ρ +0.17 (p=0.07). The feasibility result (+0.21) came from matching reviewers on books read
AFTER the target, i.e. on the reader's later taste — leakage, not a usable signal.
