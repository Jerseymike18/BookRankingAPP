# Walk-Forward Backtest — Report

Engine `sha256:1bebe4cbf6e68f86` · git `a7220e738a4b` · 142 folds over 161 books (burn-in 15) · skipped {'POOL_LT_BURN_IN': 15, 'SKIPPED_NO_CACHE': 4}.

Variants: **raw** = grounded research → WA, no correction · **honest** = *memory-only* vector, author+genre correction fit on the *past-only pool* (the pre-refine state) · **leaky** = correction fit on the *full library* (today's config; saw future books) · **hybrid** = the **LIVE served** input — memory correction (as honest) on the hybrid vector (memory + web-grounded overrides), i.e. what the app actually serves.

## Overall WA MAE

| variant | WA MAE |
| --- | --- |
| raw (no correction) | 0.779 |
| honest — memory-only (pre-refine) | 0.599 |
| leaky (today's config) | 0.542 |
| hybrid (LIVE served) | 0.572 |
| _naive (predict mean WA)_ | 0.883 |

## Rank correlation — predicted vs actual WA  (held-out folds)

| variant | Spearman ρ | Kendall τ | n |
| --- | --- | --- | --- |
| raw (no correction) | 0.453 | 0.311 | 142 |
| honest — memory-only (pre-refine) | 0.698 | 0.517 | 142 |
| leaky (today's config) | 0.790 | 0.595 | 142 |
| hybrid (LIVE served) | 0.736 | 0.551 | 142 |

_The product ranks books, so order-preservation (ρ, τ) is a first-class adoption metric alongside MAE — a biased-but-monotone model can still rank well. All later phase decisions weigh MAE and rank correlation together._

## WA MAE by genre  (raw → honest → leaky; Δ = honest−raw)

| genre | n | raw | honest | leaky | Δ honest−raw |
| --- | --- | --- | --- | --- | --- |
| Literary Fiction | 1 | 1.473 | 0.370 | 0.393 | -1.103 |
| Russian Literature | 2 | 0.651 | 0.392 | 0.451 | -0.259 |
| Gothic Fiction | 2 | 0.476 | 0.432 | 0.526 | -0.044 |
| Epic Fantasy | 61 | 0.724 | 0.453 | 0.499 | -0.271 |
| Science Fiction (Hard) | 4 | 0.580 | 0.570 | 0.634 | -0.010 |
| Science Fantasy | 13 | 1.079 | 0.591 | 0.451 | -0.488 |
| Classical Epic | 2 | 0.899 | 0.616 | 0.751 | -0.283 |
| Classical Drama | 2 | 1.070 | 0.704 | 0.667 | -0.365 |
| Science Fiction (Soft) | 30 | 0.756 | 0.754 | 0.578 | -0.002 |
| Literary Fantasy | 23 | 0.765 | 0.802 | 0.612 | 0.037 |
| Speculative Literary Fiction | 2 | 1.062 | 0.890 | 0.761 | -0.173 |

## WA MAE by year read

| year | n | raw | honest | leaky |
| --- | --- | --- | --- | --- |
| 2025 | 58 | 0.965 | 0.726 | 0.691 |
| 2026 | 84 | 0.650 | 0.512 | 0.439 |

## Rolling WA MAE  (trailing window = 15 folds)

Full per-fold series in `walkforward_rolling_mae.json`. Endpoints:

|  | position | honest rolling | leaky rolling | raw rolling |
| --- | --- | --- | --- | --- |
| first | 16 | 0.111 | 0.900 | 0.055 |
| last | 161 | 0.390 | 0.282 | 0.440 |

## Component MAE — worst first  (WB rows with actual=0 sentinel excluded)

| component | n | raw | honest | leaky | Δ honest−raw |
| --- | --- | --- | --- | --- | --- |
| Ending | 142 | 1.211 | 1.062 | 1.052 | -0.149 |
| Emotional Impact | 142 | 1.130 | 0.997 | 0.923 | -0.133 |
| Plot | 142 | 0.963 | 0.845 | 0.706 | -0.118 |
| Motivations | 142 | 1.004 | 0.830 | 0.764 | -0.173 |
| Action | 142 | 0.870 | 0.813 | 0.749 | -0.057 |
| Thought-Provokingness | 142 | 0.854 | 0.788 | 0.710 | -0.066 |
| Narration | 142 | 0.939 | 0.788 | 0.693 | -0.151 |
| Depth | 142 | 0.956 | 0.788 | 0.690 | -0.168 |
| Integration *(WB)* | 129 | 0.880 | 0.770 | 0.772 | -0.110 |
| Entertainment | 142 | 0.882 | 0.764 | 0.702 | -0.118 |
| Originality *(WB)* | 129 | 0.950 | 0.751 | 0.667 | -0.199 |
| Depth2 *(WB)* | 129 | 0.809 | 0.749 | 0.660 | -0.060 |
| Insights | 142 | 0.796 | 0.726 | 0.660 | -0.070 |
| Prose | 142 | 0.791 | 0.614 | 0.539 | -0.177 |

## Interval coverage  (nominal 90%)

| variant | coverage | n | vs nominal |
| --- | --- | --- | --- |
| raw (no correction) | 20.4% | 142 | -69.6% |
| honest — memory-only (pre-refine) | 29.6% | 142 | -60.4% |
| leaky (today's config) | 29.6% | 142 | -60.4% |
| hybrid (LIVE served) | 29.6% | 142 | -60.4% |

**Caveat — this is the point-engine's `±1.645·resid_sd` band, and it is overconfident by design.** `resid_sd`≈0.13 is the residual of the near-perfect WA-from-category-averages regression (WA is essentially a deterministic roll-up of the category averages), so the band is only ±0.21 WA — not a real prediction interval for researched components. The **calibrated** interval the app actually serves is the density-bucketed conformal table in `calibration/residuals.json`:

| served conformal interval (bucketed by author analogs) | coverage | n | vs nominal |
| --- | --- | --- | --- |
| honest errors vs `calibration/residuals.json` | 83.1% | 142 | -6.9% |

_(The served table is sized on autonomous-engine LOO residuals; applying it to researched errors is the faithful 'what interval does a reader see at this density' check. Its ~80% target is the honest calibration story; the resid_sd band is not.)_

## Top 10 WA misses — honest variant

| pos | title | genre | pool | actual | pred | signed err | analog | nA/nG |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 24 | Mistborn: Secret History | Literary Fantasy | 23 | 4.40 | 7.75 | 3.35 | author | 8/2 |
| 56 | The Stone of Farewell | Epic Fantasy | 55 | 4.54 | 7.39 | 2.85 | author | 1/25 |
| 74 | The Last Shadow | Science Fiction (Sof | 73 | 3.66 | 6.50 | 2.85 | author | 6/21 |
| 60 | Station 11 | Science Fiction (Sof | 59 | 5.20 | 7.97 | 2.77 | genre | 0/13 |
| 83 | Ready Player One | Science Fiction (Sof | 82 | 4.51 | 6.55 | 2.05 | genre | 0/22 |
| 47 | The Neverending Story | Literary Fantasy | 46 | 9.26 | 7.34 | -1.93 | genre | 0/7 |
| 27 | Shadows for Silence | Literary Fantasy | 26 | 5.07 | 6.87 | 1.80 | author | 11/5 |
| 144 | Guards! Guards! | Literary Fantasy | 143 | 8.66 | 7.04 | -1.61 | genre | 0/14 |
| 52 | Heir to the Empire | Science Fantasy | 51 | 5.96 | 7.54 | 1.58 | global | 0/0 |
| 21 | Edgedancer | Literary Fantasy | 20 | 6.09 | 7.63 | 1.54 | author | 6/1 |

## Raw → corrected: where the correction helps / hurts

- Genres where the walk-forward correction **beats raw**: 10 (best: Literary Fiction, Science Fantasy, Classical Drama).
- Genres where it **hurts vs raw**: 1 (Literary Fantasy).
- Overall, honest correction changes WA MAE by **-0.179** vs raw (negative = correction helps).

## Reconciliation vs delta_log  (genuine pre-read predictions; informational)

| title | logged | historical pred | harness honest | harness leaky | actual | status |
| --- | --- | --- | --- | --- | --- | --- |
| The Republic of Thieves | 2026-06-30 | 7.51 | 6.89 | 6.93 | 6.82 | evaluated (pos 127) |
| The Wise Man's Fear | 2026-07-04 | 6.73 | 7.16 | 7.24 | 5.00 | evaluated (pos 132) |
| The Rise of Endymion | 2026-07-07 | 7.91 | 7.67 | 7.68 | 7.73 | evaluated (pos 128) |
| The Obelisk Gate | 2026-07-11 | 6.64 | 6.28 | 6.06 | 5.84 | evaluated (pos 129) |
| Lord of Emperors | 2026-07-19 | 8.17 | 8.01 | 8.10 | 8.37 | evaluated (pos 130) |
| The Stone Sky | 2026-07-23 | 7.24 | 6.71 | 6.71 | 6.89 | evaluated (pos 131) |
| The Wise Man's Fear | 2026-07-29 | 6.69 | 7.16 | 7.24 | 8.09 | evaluated (pos 132) |
| Shadow of the Hegemon | 2026-07-31 | 5.84 | 6.14 | 6.39 | 6.40 | evaluated (pos 133) |
| Shadow Puppets | 2026-08-01 | 5.72 | 5.42 | 5.51 | 6.75 | evaluated (pos 134) |
| Shadow of the Giant | 2026-08-01 | 7.03 | 6.55 | 6.61 | 7.17 | evaluated (pos 135) |
| Ender in Exile | 2026-08-01 | 6.30 |   -   |   -   | 6.88 | not in current library |
| A Game of Thrones | 2026-08-04 | 8.41 | 8.50 | 8.96 | 8.55 | evaluated (pos 137) |
| A Clash of Kings | 2026-08-06 | 8.12 | 8.02 | 8.42 | 8.60 | evaluated (pos 138) |
| A Storm of Swords | 2026-08-13 | 9.03 | 9.03 | 9.27 | 9.14 | evaluated (pos 139) |
| The Three-Body Problem | 2026-08-14 | 7.53 | 7.44 | 7.93 | 7.82 | evaluated (pos 140) |
| A Feast for Crows | 2026-08-20 | 7.23 | 7.05 | 7.31 | 7.62 | evaluated (pos 141) |
| A Dance with Dragons | 2026-08-28 | 7.50 | 7.40 | 7.44 | 8.44 | evaluated (pos 142) |
| The Dark Forest | 2026-09-03 | 8.27 | 8.15 | 8.22 | 8.85 | evaluated (pos 143) |
| Guards! Guards! | 2026-10-04 | 7.06 | 7.04 | 7.99 | 8.52 | evaluated (pos 144) |
| Men at Arms | 2026-10-10 | 8.53 | 8.42 | 8.32 | 8.65 | evaluated (pos 145) |
| Feet of Clay | 2026-10-25 | 8.42 | 8.45 | 8.33 | 8.36 | evaluated (pos 147) |
| Jingo | 2026-10-28 | 8.08 | 8.01 | 7.96 | 8.20 | evaluated (pos 148) |
| The Fifth Elephant | 2026-10-30 | 8.43 | 8.22 | 8.13 | 8.47 | evaluated (pos 149) |
| Night Watch | 2026-11-15 | 9.07 | 9.06 | 8.94 | 9.15 | evaluated (pos 151) |
| Thud! | 2026-11-27 | 8.81 | 8.66 | 8.59 | 8.46 | evaluated (pos 152) |
| Snuff | 2026-12-01 | 7.84 | 7.67 | 7.60 | 7.71 | evaluated (pos 153) |
| The Black Company | 2026-12-02 | 7.34 | 7.64 | 7.75 | 7.44 | evaluated (pos 154) |
| Shadows Linger | 2026-12-12 | 7.96 | 7.86 | 7.89 | 8.33 | evaluated (pos 155) |
| Dune | 2026-12-13 | 7.76 | 7.95 | 8.72 | 8.96 | evaluated (pos 156) |
| Dune: Messiah | 2026-12-14 | 7.79 | 7.74 | 7.94 | 7.62 | evaluated (pos 157) |
| Children of Dune | 2026-12-19 | 7.78 | 8.08 | 8.09 | 8.53 | evaluated (pos 158) |
| The Hunger Games | 2026-12-21 | 7.33 |   -   |   -   | 6.57 | not in current library |
| The White Rose | 2026-12-25 | 7.98 | 7.98 | 7.98 | 7.91 | evaluated (pos 160) |
| Mort | 2026-12-26 | 7.73 | 7.74 | 7.74 | 7.33 | evaluated (pos 161) |

Differences reflect engine/model drift between when each book was really predicted and today's cached-vector re-prediction — expected, not a failure. Rows marked _not in current library_ were predicted + rated historically but are absent from today's `books` table (removed / recategorised), so the harness has no fold for them.

