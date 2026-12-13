# Obscurity as a reliability weight or a bias term (owner question, 2026-12-13)

Popularity = log10(Open Library reading-log count + 1) for 156 rated books (counts are today's — a small leak). Baseline = the LIVE hybrid walk-forward. Every tuning is nested on past folds (identity for the first 20). Paired bootstrap (4000); **ship needs Δ CI entirely below 0 on time** and no significant loss on the holdouts. Zero Anthropic API.

## Split: time  (n=138)

| variant | WA MAE | Δ vs hybrid [95% CI] | Spearman ρ | last tuning |
| --- | --- | --- | --- | --- |
| hybrid (live) | 0.577 | — | 0.738 | — |
| reliability (nested α) | 0.577 | +0.000 [+0.000, +0.000] | 0.738 | α=0.0 |
| bias (nested β) | 0.592 | +0.015 [-0.018, +0.048] | 0.725 | β=+0.179/decade |

In-sample reference — reliability at fixed α (NOT a ship number): 0.0: 0.577, 0.1: 0.579, 0.2: 0.580, 0.3: 0.581, 0.4: 0.584, 0.5: 0.587, 0.6: 0.591, 0.7: 0.596, 0.8: 0.602, 0.9: 0.608, 1.0: 0.614

Hybrid error by popularity tercile:

| tercile | n | median reading-log count | hybrid MAE | mean (actual − pred) | taste-prior MAE |
| --- | --- | --- | --- | --- | --- |
| obscure | 46 | 50 | 0.601 | -0.201 | 0.780 |
| middle | 46 | 169 | 0.499 | -0.150 | 0.673 |
| popular | 46 | 658 | 0.631 | +0.198 | 0.763 |

Spearman(popularity, |error|) = +0.058 (p=0.500) · Spearman(popularity, actual − pred) = +0.168 (p=0.048)

## Split: author  (n=132)

| variant | WA MAE | Δ vs hybrid [95% CI] | Spearman ρ | last tuning |
| --- | --- | --- | --- | --- |
| hybrid (live) | 0.784 | — | 0.477 | — |
| reliability (nested α) | 0.795 | +0.011 [-0.010, +0.036] | 0.434 | α=0.0 |
| bias (nested β) | 0.832 | +0.048 [+0.003, +0.093] ❌ worse | 0.451 | β=+0.242/decade |

In-sample reference — reliability at fixed α (NOT a ship number): 0.0: 0.784, 0.1: 0.785, 0.2: 0.787, 0.3: 0.789, 0.4: 0.790, 0.5: 0.792, 0.6: 0.794, 0.7: 0.797, 0.8: 0.801, 0.9: 0.805, 1.0: 0.809

Hybrid error by popularity tercile:

| tercile | n | median reading-log count | hybrid MAE | mean (actual − pred) | taste-prior MAE |
| --- | --- | --- | --- | --- | --- |
| obscure | 44 | 49 | 0.895 | -0.248 | 1.069 |
| middle | 44 | 161 | 0.770 | +0.094 | 0.841 |
| popular | 44 | 658 | 0.687 | +0.161 | 0.854 |

Spearman(popularity, |error|) = -0.083 (p=0.346) · Spearman(popularity, actual − pred) = +0.152 (p=0.082)

## Split: series  (n=136)

| variant | WA MAE | Δ vs hybrid [95% CI] | Spearman ρ | last tuning |
| --- | --- | --- | --- | --- |
| hybrid (live) | 0.778 | — | 0.516 | — |
| reliability (nested α) | 0.790 | +0.012 [-0.001, +0.031] | 0.486 | α=0.0 |
| bias (nested β) | 0.814 | +0.036 [-0.007, +0.081] | 0.493 | β=+0.265/decade |

In-sample reference — reliability at fixed α (NOT a ship number): 0.0: 0.778, 0.1: 0.781, 0.2: 0.784, 0.3: 0.787, 0.4: 0.791, 0.5: 0.795, 0.6: 0.800, 0.7: 0.805, 0.8: 0.811, 0.9: 0.818, 1.0: 0.824

Hybrid error by popularity tercile:

| tercile | n | median reading-log count | hybrid MAE | mean (actual − pred) | taste-prior MAE |
| --- | --- | --- | --- | --- | --- |
| obscure | 45 | 50 | 0.846 | -0.208 | 1.076 |
| middle | 46 | 168 | 0.772 | +0.152 | 0.854 |
| popular | 45 | 674 | 0.715 | +0.230 | 0.856 |

Spearman(popularity, |error|) = -0.020 (p=0.821) · Spearman(popularity, actual − pred) = +0.180 (p=0.036)

## Verdict

**NO-GO** — neither nested variant beats the live hybrid with a CI below 0 on the time split.
