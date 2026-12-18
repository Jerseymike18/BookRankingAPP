# Walk-Forward Backtest — Report

Engine `sha256:9265cce1b14232ce` · git `99c93f7ce276` · 138 folds over 156 books (burn-in 15) · skipped {'POOL_LT_BURN_IN': 15, 'SKIPPED_NO_CACHE': 3}.

Variants: **raw** = grounded research → WA, no correction · **honest** = *memory-only* vector, author+genre correction fit on the *past-only pool* (the pre-refine state) · **leaky** = correction fit on the *full library* (today's config; saw future books) · **hybrid** = the **LIVE served** input — memory correction (as honest) on the hybrid vector (memory + web-grounded overrides), i.e. what the app actually serves.

## Overall WA MAE

| variant | WA MAE |
| --- | --- |
| raw (no correction) | 0.784 |
| honest — memory-only (pre-refine) | 0.609 |
| leaky (today's config) | 0.559 |
| hybrid (LIVE served) | 0.577 |
| _naive (predict mean WA)_ | 0.893 |

## Rank correlation — predicted vs actual WA  (held-out folds)

| variant | Spearman ρ | Kendall τ | n |
| --- | --- | --- | --- |
| raw (no correction) | 0.461 | 0.315 | 138 |
| honest — memory-only (pre-refine) | 0.690 | 0.506 | 138 |
| leaky (today's config) | 0.788 | 0.591 | 138 |
| hybrid (LIVE served) | 0.738 | 0.554 | 138 |

_The product ranks books, so order-preservation (ρ, τ) is a first-class adoption metric alongside MAE — a biased-but-monotone model can still rank well. All later phase decisions weigh MAE and rank correlation together._

## WA MAE by genre  (raw → honest → leaky; Δ = honest−raw)

| genre | n | raw | honest | leaky | Δ honest−raw |
| --- | --- | --- | --- | --- | --- |
| Literary Fiction | 1 | 1.473 | 0.385 | 0.375 | -1.088 |
| Russian Literature | 2 | 0.651 | 0.419 | 0.463 | -0.231 |
| Gothic Fiction | 2 | 0.476 | 0.430 | 0.527 | -0.046 |
| Epic Fantasy | 60 | 0.732 | 0.463 | 0.512 | -0.269 |
| Science Fiction (Hard) | 4 | 0.580 | 0.559 | 0.614 | -0.021 |
| Science Fantasy | 13 | 1.072 | 0.598 | 0.457 | -0.475 |
| Classical Epic | 2 | 0.899 | 0.625 | 0.746 | -0.274 |
| Classical Drama | 2 | 1.070 | 0.730 | 0.648 | -0.340 |
| Science Fiction (Soft) | 28 | 0.749 | 0.768 | 0.629 | 0.019 |
| Literary Fantasy | 22 | 0.778 | 0.819 | 0.619 | 0.041 |
| Speculative Literary Fiction | 2 | 1.106 | 0.957 | 0.793 | -0.149 |

## WA MAE by year read

| year | n | raw | honest | leaky |
| --- | --- | --- | --- | --- |
| 2025 | 58 | 0.969 | 0.726 | 0.695 |
| 2026 | 80 | 0.649 | 0.523 | 0.460 |

## Rolling WA MAE  (trailing window = 15 folds)

Full per-fold series in `walkforward_rolling_mae.json`. Endpoints:

|  | position | honest rolling | leaky rolling | raw rolling |
| --- | --- | --- | --- | --- |
| first | 16 | 0.050 | 0.907 | 0.055 |
| last | 156 | 0.457 | 0.385 | 0.404 |

## Component MAE — worst first  (WB rows with actual=0 sentinel excluded)

| component | n | raw | honest | leaky | Δ honest−raw |
| --- | --- | --- | --- | --- | --- |
| Ending | 138 | 1.239 | 1.088 | 1.075 | -0.151 |
| Emotional Impact | 138 | 1.146 | 1.014 | 0.938 | -0.132 |
| Motivations | 138 | 1.002 | 0.842 | 0.788 | -0.160 |
| Plot | 138 | 0.944 | 0.834 | 0.710 | -0.109 |
| Action | 138 | 0.855 | 0.804 | 0.750 | -0.051 |
| Narration | 138 | 0.954 | 0.800 | 0.705 | -0.154 |
| Depth | 138 | 0.951 | 0.793 | 0.693 | -0.159 |
| Integration *(WB)* | 124 | 0.879 | 0.791 | 0.757 | -0.088 |
| Depth2 *(WB)* | 124 | 0.793 | 0.784 | 0.647 | -0.009 |
| Thought-Provokingness | 138 | 0.865 | 0.782 | 0.694 | -0.083 |
| Entertainment | 138 | 0.875 | 0.772 | 0.713 | -0.103 |
| Originality *(WB)* | 124 | 0.935 | 0.771 | 0.624 | -0.165 |
| Insights | 138 | 0.823 | 0.727 | 0.682 | -0.096 |
| Prose | 138 | 0.800 | 0.621 | 0.553 | -0.179 |

## Interval coverage  (nominal 90%)

| variant | coverage | n | vs nominal |
| --- | --- | --- | --- |
| raw (no correction) | 23.2% | 138 | -66.8% |
| honest — memory-only (pre-refine) | 36.2% | 138 | -53.8% |
| leaky (today's config) | 28.3% | 138 | -61.7% |
| hybrid (LIVE served) | 31.2% | 138 | -58.8% |

**Caveat — this is the point-engine's `±1.645·resid_sd` band, and it is overconfident by design.** `resid_sd`≈0.13 is the residual of the near-perfect WA-from-category-averages regression (WA is essentially a deterministic roll-up of the category averages), so the band is only ±0.21 WA — not a real prediction interval for researched components. The **calibrated** interval the app actually serves is the density-bucketed conformal table in `calibration/residuals.json`:

| served conformal interval (bucketed by author analogs) | coverage | n | vs nominal |
| --- | --- | --- | --- |
| honest errors vs `calibration/residuals.json` | 82.6% | 138 | -7.4% |

_(The served table is sized on autonomous-engine LOO residuals; applying it to researched errors is the faithful 'what interval does a reader see at this density' check. Its ~80% target is the honest calibration story; the resid_sd band is not.)_

## Top 10 WA misses — honest variant

| pos | title | genre | pool | actual | pred | signed err | analog | nA/nG |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 24 | Mistborn: Secret History | Literary Fantasy | 23 | 4.40 | 7.73 | 3.33 | author | 8/2 |
| 74 | The Last Shadow | Science Fiction (Sof | 73 | 3.66 | 6.55 | 2.89 | author | 6/21 |
| 56 | The Stone of Farewell | Epic Fantasy | 55 | 4.54 | 7.39 | 2.85 | author | 1/25 |
| 60 | Station 11 | Science Fiction (Sof | 59 | 5.20 | 7.99 | 2.79 | genre | 0/13 |
| 83 | Ready Player One | Science Fiction (Sof | 82 | 4.51 | 6.54 | 2.03 | genre | 0/22 |
| 47 | The Neverending Story | Literary Fantasy | 46 | 9.31 | 7.35 | -1.96 | genre | 0/7 |
| 27 | Shadows for Silence | Literary Fantasy | 26 | 5.07 | 6.86 | 1.79 | author | 11/5 |
| 52 | Heir to the Empire | Science Fantasy | 51 | 5.96 | 7.56 | 1.60 | global | 0/0 |
| 21 | Edgedancer | Literary Fantasy | 20 | 6.09 | 7.64 | 1.55 | author | 6/1 |
| 107 | The Fifth Season | Science Fiction (Sof | 106 | 6.90 | 8.45 | 1.55 | genre | 0/24 |

## Raw → corrected: where the correction helps / hurts

- Genres where the walk-forward correction **beats raw**: 9 (best: Literary Fiction, Science Fantasy, Classical Drama).
- Genres where it **hurts vs raw**: 2 (Literary Fantasy, Science Fiction (Soft)).
- Overall, honest correction changes WA MAE by **-0.175** vs raw (negative = correction helps).

## Reconciliation vs delta_log  (genuine pre-read predictions; informational)

| title | logged | historical pred | harness honest | harness leaky | actual | status |
| --- | --- | --- | --- | --- | --- | --- |
| The Republic of Thieves | 2026-06-30 | 7.51 | 6.89 | 6.94 | 6.82 | evaluated (pos 127) |
| The Wise Man's Fear | 2026-07-04 | 6.73 | 7.15 | 7.24 | 5.00 | evaluated (pos 132) |
| The Rise of Endymion | 2026-07-07 | 7.91 | 7.64 | 7.64 | 7.73 | evaluated (pos 128) |
| The Obelisk Gate | 2026-07-11 | 6.64 | 6.29 | 6.05 | 5.84 | evaluated (pos 129) |
| Lord of Emperors | 2026-07-19 | 8.17 | 8.03 | 8.11 | 8.37 | evaluated (pos 130) |
| The Stone Sky | 2026-07-23 | 7.24 | 6.71 | 6.71 | 6.89 | evaluated (pos 131) |
| The Wise Man's Fear | 2026-07-29 | 6.69 | 7.15 | 7.24 | 8.09 | evaluated (pos 132) |
| Shadow of the Hegemon | 2026-07-31 | 5.84 | 6.18 | 6.41 | 6.40 | evaluated (pos 133) |
| Shadow Puppets | 2026-08-01 | 5.72 | 5.46 | 5.53 | 6.75 | evaluated (pos 134) |
| Shadow of the Giant | 2026-08-01 | 7.03 | 6.59 | 6.63 | 7.17 | evaluated (pos 135) |
| Ender in Exile | 2026-08-01 | 6.30 |   -   |   -   | 6.88 | not in current library |
| A Game of Thrones | 2026-08-04 | 8.41 | 8.51 | 8.98 | 8.55 | evaluated (pos 137) |
| A Clash of Kings | 2026-08-06 | 8.12 | 7.99 | 8.42 | 8.60 | evaluated (pos 138) |
| A Storm of Swords | 2026-08-13 | 9.03 | 9.01 | 9.28 | 9.14 | evaluated (pos 139) |
| The Three-Body Problem | 2026-08-14 | 7.53 | 7.42 | 7.90 | 7.82 | evaluated (pos 140) |
| A Feast for Crows | 2026-08-20 | 7.23 | 7.05 | 7.29 | 7.62 | evaluated (pos 141) |
| A Dance with Dragons | 2026-08-28 | 7.50 | 7.40 | 7.44 | 8.44 | evaluated (pos 142) |
| The Dark Forest | 2026-09-03 | 8.27 | 8.14 | 8.20 | 8.85 | evaluated (pos 143) |
| Guards! Guards! | 2026-10-04 | 7.06 | 7.05 | 8.01 | 8.52 | evaluated (pos 144) |
| Men at Arms | 2026-10-10 | 8.53 | 8.34 | 8.36 | 8.65 | evaluated (pos 145) |
| Feet of Clay | 2026-10-25 | 8.42 | 8.33 | 8.35 | 8.36 | evaluated (pos 147) |
| Jingo | 2026-10-28 | 8.08 | 7.92 | 7.97 | 8.20 | evaluated (pos 148) |
| The Fifth Elephant | 2026-10-30 | 8.43 | 8.16 | 8.16 | 8.47 | evaluated (pos 149) |
| Night Watch | 2026-11-15 | 9.07 | 8.99 | 8.96 | 9.15 | evaluated (pos 151) |
| Thud! | 2026-11-27 | 8.81 | 8.61 | 8.62 | 8.46 | evaluated (pos 152) |
| Snuff | 2026-12-01 | 7.84 | 7.62 | 7.62 | 7.71 | evaluated (pos 153) |
| The Black Company | 2026-12-02 | 7.34 | 7.63 | 7.84 | 7.44 | evaluated (pos 154) |
| Shadows Linger | 2026-12-12 | 7.96 | 7.76 | 7.77 | 8.33 | evaluated (pos 155) |
| Dune | 2026-12-13 | 7.76 | 7.95 | 7.98 | 8.96 | evaluated (pos 156) |

Differences reflect engine/model drift between when each book was really predicted and today's cached-vector re-prediction — expected, not a failure. Rows marked _not in current library_ were predicted + rated historically but are absent from today's `books` table (removed / recategorised), so the harness has no fold for them.

