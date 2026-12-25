# Differentials

The rules of [`/players/differentials/`](https://fantasyplstats.com/players/differentials/), and the test behind what the page says about differentials. The result: **low-owned players with high expected points have scored about as well as popular players at the same price, and no better.** They are listed as expected points, never as tips.

## The page

- `src/lib/differential-pages.ts` picks the players: owned by 15% of managers or fewer, still in the league, with at least 2.5 expected points in the next gameweek or 6.5 over the next three (later ones counting less, as everywhere on the site). The three-gameweek rule keeps a player with a blank next.
- The figures are the site's one run of the model (`nextProjections`), so they match the rest of the site. The page adds no model of its own.
- `src/lib/stats/differentials.ts` filters and sorts in the browser and keeps the view in the address: `?own=5&pos=def&price=4.5&sort=next3-low`. Anything unknown reads as the default (10%, every position, any price, most expected points first).
- The proven managers' and the top 1,000's ownership come from the newest counts on the `data` branch (`groupOwnership` in `src/lib/top-managers.ts`). They are as at the last deadline. Without counts the two columns are left out.
- Before Gameweek 4, after the season, and in a season the model's constants haven't been checked for, there are no expected points and so no list; the rest of the page stays.

## The test

Fixed before it was run (one figure was added afterwards and is marked):

- **Data.** The walk-forward projections of the expected-points backtest (`docs/projections.md`): 130 gameweeks, 2023/24 to 2025/26 in full and 2026/27 Gameweeks 1 to 16, each projected from earlier gameweeks only. The model is the site's (`rules-1`; `c_rules_logitmin_crowd` in the backtest). Ownership and price are the ones at that deadline.
- **Low-owned players.** Each gameweek, the 10 with the most expected points among players owned by at most 5%, 10% or 15%. 10% is the main result, since the page opens on it.
- **Popular players at a similar price.** For each, every player in the same position owned by more than 15%, within £0.5m of his price, averaged. A low-owned player with no such player is left out of the comparison: 1,002 of 1,300 were matched at 10%.
- **Figures.** Points; a return (a goal, an assist, or a clean sheet for a goalkeeper or defender); 10 or more points; 2 or fewer; the standard deviation of one player's score in one gameweek, pooled over the test. A player who didn't play scores 0 and counts.
- **Intervals.** 95%, from resampling whole gameweeks 5,000 times.

### Result at 10%

| | Low-owned | Popular | Difference |
|---|---|---|---|
| Points a gameweek | 4.38 (4.10 to 4.69) | 4.44 (4.07 to 4.84) | −0.06 (−0.55 to 0.40) |
| Returned | 38% (35 to 41) | 40% (37 to 44) | −2 (−7 to 2) |
| 10 points or more | 12% (9 to 14) | 12% (10 to 15) | −1 (−4 to 3) |
| 2 points or fewer | 46% (42 to 50) | 50% (47 to 54) | −4 (−9 to 0) |
| Didn't play | 5% (4 to 6) | 7% (5 to 9) | −2 (−4 to 0) |
| Standard deviation | 3.93 (3.62 to 4.26) | 4.37 (3.87 to 4.98) | −0.44 (−1.13 to 0.17) |

No interval at 10% excludes zero. So the page says "about as well", not better, and doesn't say differentials vary more: their own scores didn't. What makes them risky is arithmetic: the points count against every rival who doesn't own him.

### The other limits

| Owned by at most | Points: low-owned | Popular | Difference | Ratio of standard deviations |
|---|---|---|---|---|
| 5% | 4.07 | 4.05 | +0.02 (−0.44 to 0.46) | 0.89 (0.79 to 1.01) |
| 10% | 4.38 | 4.44 | −0.06 (−0.55 to 0.40) | 0.90 (0.77 to 1.04) |
| 15% | 4.72 | 4.40 | +0.33 (−0.10 to 0.76) | 0.95 (0.84 to 1.08) |

At 5% and 15% low-owned players scored 2 or fewer less often than the popular players (−7 points, −12 to −1, and −8, −12 to −3).

### Checks at 10%

| Asked another way | Difference in points |
|---|---|
| Only popular players who had started their club's last three matches | −0.25 (−0.79 to 0.26) |
| Only players who played, on both sides | −0.11 (−0.60 to 0.34) |
| Against the popular player with the most expected points, not the average | −0.38 (−0.90 to 0.11) |
| From Gameweek 5 of each season | +0.04 (−0.50 to 0.55) |
| 2023/24 | −0.79 (−2.21 to 0.32) |
| 2024/25 | +0.38 (−0.34 to 1.20) |
| 2025/26 | +0.14 (−0.48 to 0.76) |
| 2026/27, to Gameweek 16 | +0.05 (−1.15 to 1.24) |

### The model rates them too high beside popular players

The model expected 4.58 points of the low-owned players and 4.08 of the popular ones: 0.51 more (0.40 to 0.63). They scored 0.06 fewer. So a low-owned player with a higher figure than a popular one is not evidence that he will score more.

Points minus expected points were looked at after the first run, because of that gap: −0.20 (−0.46 to 0.06) for the low-owned players and +0.36 (0.01 to 0.73) for the popular ones, a difference of −0.56 (−1.04 to −0.12). Two likely reasons, neither tested: taking the ten highest of a few hundred takes those the model happens to overrate, and the crowd knows things the model doesn't.

### Sorting by expected points is still the best order the site has

The ten low-owned players with the most expected points against the ten with the best recent form (weighted, the backtest's baseline), all of them, matched or not:

| Owned by at most | By expected points | By form | Difference |
|---|---|---|---|
| 5% | 4.15 | 3.49 | +0.67 (0.43 to 0.89) |
| 10% | 4.51 | 3.74 | +0.77 (0.53 to 1.01) |
| 15% | 4.76 | 3.73 | +1.03 (0.79 to 1.28) |

## Tested again on rules-2: the plan

Written and committed on 25 December 2026, before any figure of this test on `rules-2` was looked at. The results above are `rules-1`'s; the site has used `rules-2` (boosted trees for minutes) since 24 December.

**First, the old figures again.** The script gives every figure above again exactly (`evals/differentials/results-rules-1.json`).

**The projections.** The minutes study saved `rules-2`'s walk-forward forecasts: each gameweek's trees fitted on earlier matches only, six fits a season. `evals/differentials/rules2.py` puts them through the backtest's points model. These aren't the trees the site ships, which were fitted on all of 2022/23 to 2025/26 and would flatter themselves on those seasons. Everything else in the test stays: gameweeks, limits, matching, figures, resampling, seeds.

**What is held out.** No forecast saw its own gameweek or a later one. But the *form* of the model (60 trees, 35 inputs) was chosen on 2023/24 and 2024/25, so only 2025/26 and 2026/27 (54 gameweeks) are clean of every choice. They are reported on their own beside all 130.

**What decides each thing the page says** (at 10% unless said, 95% intervals):

| The page says | It stays if | Otherwise |
| --- | --- | --- |
| The figures in `DIFFERENTIALS_TEST` | They are the same | Replaced by the new ones |
| "About as well, on average, and no better" | The interval of the difference in points includes zero, over all 130 gameweeks and in the held-out 54 | Better or worse, as it falls; if only one of the two includes zero, the page says so |
| "Every one includes zero" | All five rows and the points at 5% and 15% do | The rows that don't are named |
| "Their scores didn't swing more" | The interval of the difference in standard deviation isn't wholly above zero | They did |
| "The model rates them too high beside popular players" | The expected difference is wholly above zero and points minus expected points, low-owned minus popular, wholly below it; and the second is below zero in the held-out seasons too | Softened to what is left |
| "Expected points did pick better than form" | The interval is wholly above zero, and the held-out difference is above zero | Dropped |

Reported, deciding nothing: 5% and 15%, the checks, each season, `rules-2`'s ten against `rules-1`'s ten, and the same test with the site's own inputs (each season on its own, from Gameweek 5).

## What it doesn't show

- FPL keeps no history of injury flags. Some popular players in the test were known to be out, and no manager would have started them; some low-owned players too. The "started the last three" check is the nearest thing to a fair comparison, and its middle figure is a little lower.
- It is one gameweek ahead. The three-gameweek order wasn't tested here.
- It says nothing about whether owning differentials improves a rank. That depends on who your rivals own.
- The backtest's model saw matches back to 2022/23; the site's sees this season only.
- If the model changes (`PROJECTION_MODEL`), these figures describe the old one until the test is run again.

## Running it again

```sh
python3 evals/differentials/backtest.py <folder with gw_panel.pkl and panel.pkl>
```

It needs numpy and pandas, uses no network, and writes `evals/differentials/results.json`. The two tables are the expected-points backtest's output and aren't in the repository. Then copy the figures into `src/lib/stats/differentials-evidence.ts` (`test/differentials.test.ts` fails while they differ or while the page's words no longer fit them) and update this page.
