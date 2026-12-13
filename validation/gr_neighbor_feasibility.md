# Taste-matched reviewers — feasibility (UCSD Goodreads 2017)

Anonymous Goodreads users from the 2017 UCSD dataset (academic use only; the data is not committed). Aggregates only. Feasibility, not a ship test: neighbours are chosen with the target book held out, but on books read before AND after it.

## 1. Coverage

- library books with ≥1 rating in the dataset: **125 / 156**
- ratings per found book: median 6,895, min 12, max 154,884
- missing (mostly post-2017 or unmatched): A Parade of Horribles, Ashes of Man, Carl's Doomsday Scenario, Dark Age, Dawnshard, Demon in White, Disquiet Gods, Dungeon Crawler Carl, Empire of Silence, Howling Dark, Kingdoms of Death, Lightbringer, Piranesi, Project Hail Mary, Ready Player Two, Rhythm of War, Shadows Upon Time, Shadows for Silence, The Butcher's Masquerade, The Dungeon Anarchist's Cookbook, The Eye of the Bedlam Bride, The Final Empire, The Fires of Vengeance, The Gate of the Feral Gods, The Last Argument of Kings, The Last Shadow, The Strength of the Few, The Will of the Many, There Is No Antimemetics Division, This Inevitable Ruin, Wind and Truth

## 2. Overlap with your library

| books in common | users |
| --- | --- |
| ≥ 5 | 132,004 |
| ≥ 10 | 55,627 |
| ≥ 15 | 29,002 |
| ≥ 20 | 17,062 |
| ≥ 30 | 6,666 |
| ≥ 40 | 2,585 |
| ≥ 60 | 265 |

## 3. How well heavy-overlap users track your scores

Users with ≥ 15 books in common: **28,520**. Pearson r of their stars against your WA:

| r ≥ | users |
| --- | --- |
| 0.3 | 5,286 |
| 0.5 | 1,399 |
| 0.6 | 559 |
| 0.7 | 154 |
| 0.8 | 34 |

Median r = 0.06. (A random reader would sit near the crowd's own agreement with you.)

## 4. Does the neighbour score carry signal?

Neighbours: users with ≥ 15 OTHER books in common and r ≥ 0.3 on them; top 50 who rated the target; score = similarity-weighted mean of their stars minus their own average.

- books with ≥3 neighbours: **122 / 156**; neighbours per book median 50

| signal | vs your actual WA (Spearman) | vs what the engine misses: actual − prediction |
| --- | --- | --- |
| crowd average stars | +0.330 (p=0.000) | +0.007 (p=0.941) |
| taste-neighbour score | +0.644 (p=0.000) | **+0.213** (p=0.027, n=109) |

The right-hand column is the decisive one: a neighbour signal only helps if it explains what the current engine gets wrong. Its residuals come from the live hybrid walk-forward (time split, past-only).
