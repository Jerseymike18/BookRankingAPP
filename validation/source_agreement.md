# Source agreement as a reliability weight (owner question, 2026-12-13)

Pull the served prediction toward the reader's own taste-only prior in proportion to how much the two research sources (memory vs web-grounded) disagree. α is chosen **nested** (past folds only; α=0 for the first 20). Baseline = the LIVE hybrid walk-forward. Paired bootstrap (4000 resamples); **ship needs the nested Δ CI entirely below 0 on time** and no significant loss on the holdouts. Zero API.

## Split: time  (n=138)

| variant | WA MAE | Δ vs hybrid [95% CI] | Spearman ρ | α chosen (last fold) |
| --- | --- | --- | --- | --- |
| hybrid (live) | 0.577 | — | 0.738 | — |
| wa_shrink (nested) | 0.577 | +0.000 [+0.000, +0.000] | 0.738 | 0.0 |
| comp_shrink (nested) | 0.580 | +0.002 [+0.000, +0.005] ❌ worse | 0.734 | 0.2 |

In-sample reference — fixed α over the whole split (NOT a ship number):

| α | 0.0 | 0.1 | 0.2 | 0.3 | 0.4 | 0.5 | 0.6 | 0.7 | 0.8 | 0.9 | 1.0 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| wa_shrink | 0.577 | 0.578 | 0.579 | 0.581 | 0.583 | 0.586 | 0.590 | 0.593 | 0.596 | 0.600 | 0.605 |
| comp_shrink | 0.577 | 0.577 | 0.577 | 0.578 | 0.580 | 0.581 | 0.583 | 0.585 | 0.588 | 0.590 | 0.592 |

Hybrid vs prior error by source-disagreement tercile:

| tercile | n | mean disagreement | hybrid MAE | taste-prior MAE |
| --- | --- | --- | --- | --- |
| agree | 46 | 0.23 | 0.483 | 0.676 |
| middle | 44 | 0.37 | 0.540 | 0.616 |
| disagree | 48 | 0.64 | 0.702 | 0.911 |

Spearman(disagreement, hybrid |error|) = 0.163 (p=0.057)

## Split: author  (n=132)

| variant | WA MAE | Δ vs hybrid [95% CI] | Spearman ρ | α chosen (last fold) |
| --- | --- | --- | --- | --- |
| hybrid (live) | 0.784 | — | 0.477 | — |
| wa_shrink (nested) | 0.785 | +0.002 [+0.000, +0.005] | 0.471 | 0.0 |
| comp_shrink (nested) | 0.785 | +0.001 [-0.003, +0.005] | 0.471 | 0.2 |

In-sample reference — fixed α over the whole split (NOT a ship number):

| α | 0.0 | 0.1 | 0.2 | 0.3 | 0.4 | 0.5 | 0.6 | 0.7 | 0.8 | 0.9 | 1.0 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| wa_shrink | 0.784 | 0.785 | 0.786 | 0.788 | 0.789 | 0.792 | 0.795 | 0.798 | 0.800 | 0.804 | 0.809 |
| comp_shrink | 0.784 | 0.784 | 0.784 | 0.785 | 0.786 | 0.788 | 0.791 | 0.793 | 0.796 | 0.799 | 0.802 |

Hybrid vs prior error by source-disagreement tercile:

| tercile | n | mean disagreement | hybrid MAE | taste-prior MAE |
| --- | --- | --- | --- | --- |
| agree | 44 | 0.23 | 0.768 | 0.966 |
| middle | 42 | 0.37 | 0.742 | 0.751 |
| disagree | 46 | 0.65 | 0.838 | 1.035 |

Spearman(disagreement, hybrid |error|) = -0.030 (p=0.732)

## Split: series  (n=136)

| variant | WA MAE | Δ vs hybrid [95% CI] | Spearman ρ | α chosen (last fold) |
| --- | --- | --- | --- | --- |
| hybrid (live) | 0.778 | — | 0.516 | — |
| wa_shrink (nested) | 0.778 | +0.000 [+0.000, +0.000] | 0.516 | 0.0 |
| comp_shrink (nested) | 0.779 | +0.001 [-0.001, +0.003] | 0.512 | 0.0 |

In-sample reference — fixed α over the whole split (NOT a ship number):

| α | 0.0 | 0.1 | 0.2 | 0.3 | 0.4 | 0.5 | 0.6 | 0.7 | 0.8 | 0.9 | 1.0 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| wa_shrink | 0.778 | 0.779 | 0.781 | 0.783 | 0.784 | 0.787 | 0.790 | 0.793 | 0.796 | 0.800 | 0.805 |
| comp_shrink | 0.778 | 0.779 | 0.780 | 0.781 | 0.782 | 0.785 | 0.787 | 0.790 | 0.793 | 0.796 | 0.799 |

Hybrid vs prior error by source-disagreement tercile:

| tercile | n | mean disagreement | hybrid MAE | taste-prior MAE |
| --- | --- | --- | --- | --- |
| agree | 45 | 0.23 | 0.783 | 0.958 |
| middle | 44 | 0.37 | 0.732 | 0.796 |
| disagree | 47 | 0.64 | 0.816 | 1.023 |

Spearman(disagreement, hybrid |error|) = -0.039 (p=0.656)

## Verdict

**NO-GO** — neither nested variant beats the live hybrid with a CI below 0 on the time split.
