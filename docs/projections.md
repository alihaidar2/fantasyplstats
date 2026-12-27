# Expected points

How the site's expected points and start chances are made, how accurate they have been, and how the published record is graded. The page is [`/projections/`](https://fantasyplstats.com/projections/); the code is `src/lib/stats/projections/`.

They are estimates. Most of a gameweek's score is luck: over 130 past gameweeks the model explained about 19% of the variation in players' points, and a simulation suggests about 21% is the most this data allows. Nothing here is a tip, and the site makes no captaincy claim (the backtest found no way to choose a captain that reliably beats captaining the most-owned player).

## The model

```mermaid
flowchart LR
  H["Each player's club matches<br>(element-summary history)"] --> M["1. Minutes<br>start chance, expected minutes"]
  C["Ownership, net transfers,<br>price change"] --> M
  R["Results and expected goals<br>of every match played"] --> T["2. Team strength<br>goals for and against, clean sheet"]
  H --> S["3. Player rates<br>share of team xG and xA,<br>bonus, saves, cards, defensive"]
  M --> P["4. FPL's scoring rules"]
  T --> P
  S --> P
  F["FPL's chance of playing"] --> P
  P --> O["Expected points<br>next gameweek, and the next 3 weighted"]
```

Everything is read from the snapshot the build already has (`bootstrap-static`, `fixtures`, each player's `element-summary` history). No other data, no network, no machine-learning library.

| Step | File | What it does |
| --- | --- | --- |
| Inputs | `from-snapshot.ts` | Turns the snapshot into the model's input. `liveInput` is for the next gameweek; `asOfInput` rebuilds what was known before a past deadline, for testing. |
| 1. Minutes | `minutes-trees.ts`, `minutes-table.json` | 35 inputs from a player's earlier club matches this season and the crowd, then four sets of small decision trees: chance of starting, of playing, of playing 60 minutes, and expected minutes. (`minutes.ts` is the linear model it replaced, kept for comparison.) |
| 2. Team strength | `team-model.ts` | An attack and a defence rating per club and one home advantage, fitted to this season's matches. Gives expected goals for and against in any fixture, and the clean-sheet chance. |
| 3. Rates | `rates.ts` | The player's share of his team's expected goals and assists while on the pitch, and his rates of bonus, yellow cards, saves and defensive-contribution points, each pulled towards the average for his position and price. |
| 4. Scoring | `scoring.ts` | FPL's rules applied to those expectations, by position. |
| All of it | `engine.ts` | Runs the steps for every player and each fixture of the next three gameweeks, and of the three after for the planner. |

### 1. Minutes

Model `rules-2`, since 24 December 2026. [minutes-model-evidence.md](minutes-model-evidence.md) is the test that chose it over the linear model of `rules-1`.

A row of FPL's `element-summary` history exists for every match of a player's club while he was in the game, played or not. From those rows of this season, oldest first (`treeInputs`):

| Inputs | Meaning |
| --- | --- |
| `minutesLast`, `minutesLast3`, `minutesLast5`, `minutesLast10` | Minutes in the last match, and the average over the last 3, 5 and 10. |
| `minutesRecent`, `minutesLong` | Average minutes, with a match 4 (recent) or 20 (long) matches older counting half. |
| `startedLast`, `startShare3`, `startShare5`, `startShare10`, `startRateRecent`, `startRateLong` | The same for starts. |
| `playedShare3`, `playedShare5`, `playedRateRecent` | Share of matches he appeared in. |
| `sixtyShare3`, `sixtyShare5`, `sixtyRateRecent` | Share in which he played 60 minutes. |
| `sinceStart`, `sincePlayed` | Matches since he last started, and last appeared (capped at 20; 20 if never). |
| `clubMatches`, `seasonMinutes`, `seasonStarts`, `seasonAppearances`, `matchesInGame` | His club's matches so far this season while he was in the game, and his totals in them. (`matchesInGame` equals `clubMatches` on the site; the two differed only in the backtest, where it counted earlier seasons.) |
| `position`, `gameweek`, `fixtures` | 0 to 3 for goalkeeper to forward; the gameweek forecast; his club's matches in it (2 in a double). |
| `ownership`, `netTransfers`, `netTransfers3` | Ownership %; transfers in minus out since the last deadline as a % of managers; the average of that over his last 3 matches' gameweeks. |
| `price`, `priceChange`, `priceChange3`, `priceChangeSeason` | Price in £m; price now minus price at his last match, 3 matches ago, and at his first match of the season, in tenths of £1m. |

A player with no match yet gets zeros (and 20 for the two "since" counts). The crowd inputs matter because managers sell an injured player before his match rows show anything.

Each of the four forecasts is the sum of 60 small decision trees (15 leaves each) read from `minutes-table.json`; the three chances go through a logistic function, "60 minutes" is never above "plays", and expected minutes stay between 0 and 90. The trees were fitted in Python (LightGBM) and stored as plain numbers: the build only walks them (`treeSum`), with no machine-learning library. The table is 59 KB and is read by the build only: nothing that runs in the browser may import `minutes-trees.ts`.

Because the trees know the gameweek and whether it is a double, each of the three gameweeks projected has its own minutes forecast from the same match rows. **The snapshot's history rows don't say whether a player started**, so a start is read as 46 minutes or more (`START_MINUTES`). Where the truth is known that agrees on 96.6% of appearances.

When FPL has flagged a player, every part of his forecast is multiplied by FPL's `chance_of_playing_next_round`. For the next gameweek this is tested and helps: over 55 past deadlines it raised the rank correlation by 0.034 (0.028 to 0.040), and a fitted adjustment did no better ([team-news-evidence.md](team-news-evidence.md)). The backtest above it leaves flags out. The halving below is still untested. For the two later gameweeks the doubt is halved each time (50% becomes 75%, then 87.5%), except for a player with status `u` (gone), who stays at FPL's figure. That rule is a judgement, not a measurement. A ban is not a doubt: when FPL's news says "Suspended until 30 Dec", he is out of his club's matches before that day and fully available from it.

What was tried and left out: days of rest and matches in a fortnight, teammates competing for the place, the ramp back after an absence, and the club's rotation rate. None improved the start forecast once the trees had the player's own record.

### 2. Team strength

A Poisson model. The home side's expected goals are `exp(base + home + attack[home] − defence[away])`, the away side's `exp(base + attack[away] − defence[home])`. It is fitted to each side's output in every finished match of the season, where output is 70% expected goals (the sum of the side's players' xG) and 30% goals. A match's weight halves every 270 days, and a ridge penalty of 4 pulls each rating towards 0, which is what keeps it sensible after five gameweeks. The loss is convex, so Newton's method finds its one minimum; there is nothing random in the fit.

With fewer than 30 finished matches (before gameweek 4) every fixture gets 1.5 goals at home and 1.2 away.

Clean-sheet chance is `0.964 × exp(−expected goals against)`, kept between 1% and 90%.

### 3. Rates

Each rate is a sum over the player's matches in which a match 20 matches older counts half, mixed with a prior:

- goal share = (his goal output + 5 × prior) ÷ (his team's xG while he was on the pitch + 5), where goal output is 85% xG and 15% goals. Assist share likewise (80% xA, 20% assists), then × 1.282, because FPL awards more assists than xA implies.
- bonus, yellow cards and saves per 90 = (his total + prior rate × K) ÷ (his minutes + K) × 90, with K = 900, 900 and 450 minutes.
- defensive contribution: the share of 90s in which he reaches the threshold (10 for a defender, 12 for a midfielder or forward; goalkeepers can't), K = 360 minutes.

The priors are the average rates of players of the same position and price band (`BAND_PRIORS`).

One oddity is kept on purpose: the backtest's code scaled every sum by `(1 − d^n) ÷ (1 − d^(n+1))` for a player with `n` matches (`d = 0.5^(1/20)`), which leans players with few matches a little further towards the prior (×0.51 after one match, ×0.96 after sixteen). The tested model is the published one, so the port does the same.

### 4. Scoring

For one match, with `play`, `sixty` and `minutes` from step 1, and `share = minutes ÷ 90`:

| Part | Expected points |
| --- | --- |
| Appearance | `play + sixty` |
| Goals | 6 / 6 / 5 / 4 (GK / DEF / MID / FWD) × goal share × team goals × share |
| Assists | 3 × assist share × team goals × share |
| Clean sheet | 4 / 4 / 1 / 0 × `sixty` × clean-sheet chance |
| Goals conceded (GK, DEF) | −`play` × E[⌊N ÷ 2⌋], N Poisson with mean goals against × share of the match he plays when he plays |
| Saves (GK) | `play` × E[⌊N ÷ 3⌋], N Poisson with mean saves per 90 × that share × goals against ÷ 1.35 |
| Bonus | bonus per 90 × share |
| Cards | −(yellows per 90 + 3 × 0.004) × share |
| Defensive contribution | 2 × chance per 90 × share |

Bonus is approximated by the player's own rate, as the backtest did; it doesn't rise in a fixture where he is likelier to score. Penalty saves, penalty misses and own goals are left out (they are rare and close to zero on average).

A double gameweek is the sum of its two matches, each scored as above. A blank is zero, with no start chance.

### Three gameweeks

`points3` = this gameweek + 0.85 × the next + 0.8 × the one after. The later gameweeks use the same match rows and rates with their own fixtures. The weights are how much less a projection is worth when made earlier: when they were set, under `rules-1`, the same projection ranked players at 0.47 one gameweek out, 0.41 two out and 0.37 three out (ratios 0.87 and 0.79). Under `rules-2` the figures are 0.49, 0.42 and 0.37 (0.85 and 0.76); the weights were left as they were. No published figure goes beyond three.

### Six gameweeks, for the planner only

The model also runs for the fourth, fifth and sixth gameweeks (`LONG_HORIZON`; `further` on a projection), the same way from the same match rows, each with its own fixtures and minutes forecast. They exist for the squad planner's Best plan ([transfer-solver.md](transfer-solver.md)) and are in `/tools/data.json` only. `points3`, `/projections.json`, the deadline archive's four columns and the graded record are unchanged and stop at three.

How fast accuracy falls was measured before the weights were set, walk-forward: at each deadline one projection, read against what happened one to six gameweeks later, over relevant players with a match. The ratio is to the next gameweek's figure at the same deadlines; brackets are 95% intervals from resampling deadlines.

| Gameweeks ahead | 2026/27, GW 5 to 16: deadlines | Rank correlation | Ratio | Points per point expected, ratio | 2023/24 to 2025/26: deadlines | Rank correlation | Ratio | Points per point expected, ratio |
|---|---|---|---|---|---|---|---|---|
| 1 | 12 | 0.488 | 1 | 1 | 102 | 0.548 | 1 | 1 |
| 2 | 11 | 0.415 | 0.86 (0.75 to 0.96) | 0.86 (0.74 to 0.98) | 99 | 0.480 | 0.87 (0.85 to 0.90) | 0.91 (0.87 to 0.95) |
| 3 | 10 | 0.373 | 0.77 (0.67 to 0.88) | 0.79 (0.66 to 0.95) | 96 | 0.434 | 0.79 (0.76 to 0.82) | 0.83 (0.78 to 0.87) |
| 4 | 9 | 0.348 | 0.70 (0.59 to 0.80) | 0.75 (0.63 to 0.87) | 93 | 0.395 | 0.72 (0.69 to 0.75) | 0.77 (0.73 to 0.81) |
| 5 | 8 | 0.361 | 0.71 (0.60 to 0.82) | 0.74 (0.60 to 0.89) | 90 | 0.371 | 0.68 (0.65 to 0.71) | 0.72 (0.68 to 0.77) |
| 6 | 7 | 0.346 | 0.68 (0.57 to 0.79) | 0.69 (0.58 to 0.81) | 87 | 0.345 | 0.63 (0.61 to 0.66) | 0.69 (0.65 to 0.73) |

"Points per point expected" is the slope of points on expected points within a gameweek: what a difference of one expected point between two players turned out to be worth. It is 1.00 for the next gameweek, so the figures are neither too spread out nor too bunched there, and falls as the rank correlation does.

`LONG_HORIZON_WEIGHTS` is 1, 0.85, 0.8, **0.7, 0.7, 0.65**: the first three as they were, the rest by the rule that set those (the rank correlation's ratio, rounded to 0.05), where the two sets of seasons agree after rounding on the fourth and fifth and differ by 0.05 on the sixth (0.65 from 87 deadlines against 0.70 from 7).

- The 2026/27 column is `npm run projections:eval` (it prints this table). No injury flags, as in the rest of that test.
- The earlier seasons are the same TypeScript model run on the public vaastav archive, turned into the snapshot's shape by a script that isn't in the repository (nor is the archive). The minutes trees were fitted on those seasons, so their forecasts there are not out of sample; with the linear minutes model, whose 14 numbers can't memorise much, 2023/24 gave the same ratios (0.88, 0.79, 0.73, 0.68, 0.64). The priors and FPL's scoring are 2026/27's (defensive contributions didn't score before 2025/26). Both affect every gameweek ahead alike, which is why only ratios are taken from them.
- A projection six gameweeks early still ranks players about two thirds as well as one for the next gameweek. Most of what it knows doesn't age fast: who plays, what they are paid to do, how strong the clubs are. What it can't know grows: injuries, rotation, a change of manager.


## Where each constant comes from

All in `constants.ts`, each with a comment. "The backtest" is the study described below.

| Constant | Value | Source |
| --- | --- | --- |
| `minutes-table.json` | 4 × 60 trees | The minutes study's `ship.py`: LightGBM (60 trees, 15 leaves, learning rate 0.1, the backtest's other settings) fitted on 113,260 player-matches of 2022/23 to 2025/26, inputs built from each season alone. Nothing from 2026/27. |
| `MINUTES_MODEL` | 4 × 14 numbers | `rules-1`'s linear model, no longer published: the backtest's `results.json`, `portable_minutes_model_coefficients`, its last refit, on every player-match of 2022/23 to 2025/26 and 2026/27 gameweeks 1 to 12. |
| `HALF_LIFE_RECENT`, `HALF_LIFE_LONG`, `SINCE_CAP` | 4, 20, 20 | Fixed before the backtest was run; not tuned. The trees' inputs use the same values. |
| `START_MINUTES` | 46 | The backtest's rule for rows without `starts`. |
| `TEAM_HALF_LIFE_DAYS`, `TEAM_RIDGE`, `TEAM_XG_WEIGHT`, `TEAM_MIN_MATCHES`, default goals | 270, 4, 0.7, 30, 1.5 / 1.2 | The backtest's team model, fixed in advance. |
| `CLEAN_SHEET_FACTOR` | 0.964 | The backtest's running ratio of clean sheets kept to clean sheets predicted, as it stood before 2026/27 (it was 0.977 after gameweek 16). |
| `ASSIST_FACTOR` | 1.282 | The backtest's running ratio of assists to assist output before 2026/27 (1.281 to 1.285 through gameweek 16). |
| `GOAL_XG_WEIGHT`, `ASSIST_XA_WEIGHT`, `SHARE_PRIOR_WEIGHT`, the four `*_PRIOR_MINUTES`, `SAVES_BASELINE_GOALS`, `RED_CARDS_PER_90` | 0.85, 0.8, 5, 900 / 900 / 450 / 360, 1.35, 0.004 | The backtest's rules model, fixed in advance. |
| `BAND_PRIORS`, `POSITION_PRIORS` | 28 + 4 rows | Average rates by position and price band over every player-match of 2022/23 to 2025/26 (defensive contributions: 2025/26 only). |
| Scoring tables, `DEFENSIVE_CONTRIBUTION_THRESHOLD` | | FPL's rules for 2026/27, except a goalkeeper's goal: 6 here, 10 in FPL. No projection moves by more than 0.015 points; correct it with the next model. |
| `HORIZON_WEIGHTS` | 1, 0.85, 0.8 | `npm run projections:eval`, this season (above). |
| `LONG_HORIZON_WEIGHTS` | those, then 0.7, 0.7, 0.65 | The same rule on four seasons ("Six gameweeks, for the planner only"). |

Two of these differ from the backtest by design. Its priors and its two ratios were recomputed before every gameweek from everything earlier; the site uses the values as they stood before 2026/27, so the build needs no data from earlier seasons.

## How accurate it is

### The backtest (130 gameweeks)

A walk-forward test over 2023/24, 2024/25, 2025/26 and 2026/27 gameweeks 1 to 16: each gameweek projected from earlier gameweeks only, models refitted six times a season. Figures are for "relevant" players (owned by 1% of managers or more, or a start in the club's last three matches: 42,350 player-gameweeks), with 95% intervals from resampling gameweeks.

| | This model | Form (weighted) |
| --- | --- | --- |
| Rank correlation with points | 0.541 (0.530 to 0.553) | 0.412 (0.398 to 0.425) |
| Variation explained (R²) | 19.0% | 8.5% |
| Mean absolute error | 1.86 | 2.00 |
| Best XI, points a gameweek | 56.4 | 47.7 |

- The most-owned XI scored 48.6 a gameweek; the model's XI beat it by 7.8 (5.2 to 10.5). That test picks a new XI every week under FPL's rules (£83m for the eleven, formation, three a club) with no transfer limit, bench or chips: it compares forecasts, not seasons anyone could play.
- Start chance: Brier score 0.078, against 0.105 for "share of his last three started".
- With the linear minutes model of `rules-1` the same figures were 0.528, 18.2%, 1.87, 55.8 and 0.081. The trees were chosen on 2023/24 and 2024/25 and then had to beat `rules-1` on 2025/26 and 2026/27, kept back for one test: start Brier −0.0036 (−0.0057 to −0.0022), rank correlation +0.018 (+0.011 to +0.026), no position or price group worse. The best XI's gain there was not clear of zero (+1.7, −0.3 to +3.8). See [minutes-model-evidence.md](minutes-model-evidence.md).
- A gradient-boosted model of points with every input reached 0.531, and a blend 0.544. Not worth a second training pipeline.
- Told the real minutes in advance, the same rules reach 0.775: knowing line-ups is most of what is missing.
- Captaincy: no reliable gain over the most-owned player.

The numbers on the page are in `backtest.ts`. **The backtest's model saw each player's and club's matches back to 2022/23; the site's sees this season only.**

### The port

Two scripts compare the TypeScript with the Python it was ported from. Neither is part of CI, because the Python's tables aren't in this repository.

**The trees** (`scripts/minutes-port-check.ts --reference <file>`; the file is written by the minutes study's `ship.py`). For all 10,636 player-matches of 2026/27 gameweeks 1 to 16, the 35 inputs rebuilt from the player's earlier rows and the table walked: the largest gap from the Python is 6 × 10⁻¹⁴ in any input and 2 × 10⁻¹⁶ in any output.

**Everything else** (`scripts/projections-port-check.ts`, run with the linear minutes model of `rules-1`, on the Python's own tables for 2026/27 gameweeks 5 to 16: 8,087 player-matches). The rest of this section is that check, made when `rules-1` was ported; the team model, rates and scoring have not changed since.

Given the Python's inputs, each piece gives the Python's output:

| Piece | Largest gap |
| --- | --- |
| The 13 inputs, rebuilt from the Python's match rows | 1 × 10⁻¹⁰ |
| Minutes model (start, play, 60 minutes; expected minutes) | 1 × 10⁻¹⁰; 4 × 10⁻⁹ minutes |
| Decayed sums and rates, with the Python's priors | 6 × 10⁻¹¹; 5 × 10⁻⁹ |
| Team model's expected goals, refitted on the Python's 1,680 matches | 0.0003 goals |
| Scoring rules on the Python's minutes, rates and expectations | 1 × 10⁻⁹ points |
| Everything chained (gameweeks 13 to 16, where the saved coefficients are the Python's) | 0.0004 points; rank correlation 1.000000 |

The team model's gap is the Python optimiser's stopping tolerance; the TypeScript solves the same problem to the exact minimum.

Run the way the site runs it (this season's snapshot only, fixed priors and ratios), against the Python with its three extra seasons of history:

| Gameweeks 5 to 16, relevant players | TypeScript (site) | Python (backtest) |
| --- | --- | --- |
| Mean absolute error | 1.984 | 1.972 |
| Rank correlation with points | 0.477 | 0.480 |
| Rank correlation between the two | 0.964 (0.976 over all players) | |

The agreement rises through the season as this season's own matches pile up: 0.940 at gameweek 5, 0.986 at gameweek 16. The gap is the shorter history and nothing else: swapping the Python's version of one piece at a time into the site's run lifts the agreement to 0.977 (minutes forecast), 0.974 (rates) or 0.977 (team expectations), and swapping all three gives 1.0000. Within those: the Python had last season's matches for the long-run start rate and the rates; it knew real starts for gameweeks 1 to 10 where the site infers them; it used earlier refits of the coefficients before gameweek 13; its team ratings carried over from earlier seasons, with promoted clubs started at −0.2.

The reference file is made from the backtest's working tables: its player-match rows for 2026/27 with every intermediate column (inputs, decayed sums, priors, rates, team expectations, each model's output), every player's rows back to 2022/23, the match table, and the saved coefficients.

### This season, the site's own model

`npm run projections:eval` runs the published model over this season, each gameweek projected from what was known before its deadline (`asOfInput`). No injury flags are used. Gameweeks 5 to 16, from the snapshot of 23 December 2026, model `rules-2`:

| GW | Players | Rank corr. model | Form | Avg miss model | Form | Top 15 model | Form | Best XI model | Form | Most-owned XI |
|---|---|---|---|---|---|---|---|---|---|---|
| 5 | 295 | 0.507 | 0.412 | 2.04 | 2.26 | 1 | 3 | 39 | 63 | 27 |
| 6 | 299 | 0.446 | 0.429 | 1.96 | 2.29 | 4 | 1 | 36 | 38 | 67 |
| 7 | 307 | 0.491 | 0.322 | 2.01 | 2.45 | 2 | 2 | 45 | 35 | 53 |
| 8 | 310 | 0.437 | 0.283 | 2.03 | 2.49 | 4 | 1 | 43 | 30 | 23 |
| 9 | 324 | 0.594 | 0.436 | 1.71 | 1.89 | 5 | 5 | 56 | 62 | 48 |
| 10 | 313 | 0.617 | 0.432 | 1.87 | 2.11 | 7 | 5 | 75 | 64 | 55 |
| 11 | 307 | 0.485 | 0.408 | 2.01 | 2.17 | 2 | 4 | 37 | 53 | 26 |
| 12 | 310 | 0.499 | 0.410 | 2.01 | 2.24 | 5 | 5 | 45 | 51 | 37 |
| 13 | 316 | 0.414 | 0.229 | 1.82 | 2.24 | 4 | 3 | 50 | 37 | 27 |
| 14 | 317 | 0.389 | 0.371 | 2.11 | 2.27 | 3 | 2 | 50 | 28 | 32 |
| 15 | 319 | 0.431 | 0.383 | 2.14 | 2.29 | 2 | 2 | 61 | 45 | 62 |
| 16 | 315 | 0.541 | 0.441 | 1.94 | 2.09 | 5 | 5 | 72 | 54 | 55 |

| Measure (95% interval from resampling gameweeks) | Model | Form | Model minus form |
|---|---|---|---|
| Rank correlation | 0.488 (0.451 to 0.527) | 0.380 (0.339 to 0.413) | +0.108 (+0.074 to +0.142) |
| Mean absolute error, points | 1.970 (1.897 to 2.033) | 2.230 (2.140 to 2.316) | −0.261 (−0.331 to −0.201) |
| Root mean squared error | 2.784 (2.666 to 2.891) | 3.172 (3.038 to 3.284) | |
| Top 15 picks among the top 30 scorers | 3.67 (2.75 to 4.67) | 3.17 (2.33 to 4.00) | |
| Best XI, points a gameweek | 50.8 (43.9 to 58.0) | 46.7 (39.7 to 53.5) | +4.1 (−4.2 to +11.3) |

- Most-owned XI: 42.7 (34.7 to 51.6). The model's XI minus it: +8.1 (−1.4 to +15.3). Form's XI minus it: +4.0 (−6.5 to +14.0).
- Start chance, Brier score over 8,087 player-matches: 0.086, against 0.111 for "share of his last three started" and 0.216 for the base rate.
- Looking 1, 2 and 3 gameweeks ahead: 0.488, 0.415, 0.373.
- With the linear minutes model (`npm run projections:eval -- --linear`): rank correlation 0.472, average miss 1.989, best XI 50.0, start Brier 0.088.

How to read it. The model ranks players better than form and misses by less, and both gaps are clear of zero. The best-XI gap is the size the backtest found, but twelve gameweeks can't confirm it: the interval includes zero, and the model's XI lost to form's in 5 of the 12 gameweeks and to the most-owned XI in 3. "Form" here is FPL's own kind (points per match over the 30 days before the deadline), the same baseline the published record is graded against.

Two cautions. This is a test after the fact, of a model chosen with the backtest's results in hand, and both the backtest and the minutes study's final test included these gameweeks. The minutes table itself was fitted on earlier seasons only, so its forecasts here are out of sample; the priors and the two ratios are also from before 2026/27. The published record below has neither problem.

`npm run projections:eval -- --from 5 --to 16` reproduces the tables from the same snapshot; without `--to` it runs to the last settled gameweek, which is what the page shows.

## The published record

What makes the numbers honest: every projection is frozen before its deadline and graded afterwards, wins and losses alike.

```mermaid
flowchart LR
  A["Deadline archive workflow<br>minutes before the deadline"] -->|"FPL's figures + the site's projections"| D["data branch<br>deadlines/2026-27/gw18.json"]
  D --> B["Deploy: shallow fetch of the data branch<br>into .data/deadline-archive"]
  S[".data/snapshot.json<br>what happened"] --> G["gradeGameweek()"]
  B --> G
  G --> P["/projections/<br>the record"]
```

**Frozen.** The deadline archive ([deadline-archive.md](deadline-archive.md)) runs the same model on the players and fixtures it has just read from FPL, with the match histories of the deploy's last snapshot, and writes four columns per player into the gameweek's record: `startChance`, `xMins`, `xPts`, `xPts3`. The record's top-level `projections` says which model version made them and how old the histories were. The last capture is about 4 minutes before the deadline, and after the deadline the record can't be written. The figures in the record are the ones graded; the page a visitor saw was built up to two hours earlier from slightly older ownership and transfers, so it can differ in the second decimal.

If the capture has no snapshot at hand, or the snapshot lacks a finished match, the columns are null for that capture and the run says why. A gameweek whose record has no projections is not graded and not counted.

**Graded.** `gradeGameweek` (`grade.ts`) takes a record and the snapshot. For a settled gameweek (`finished` and `data_checked`), over every player in the record who had a match in it:

| Measure | Definition |
| --- | --- |
| Forecasts | This site: `xPts`. FPL: `epNext`. Form: FPL's `form` × the number of matches. All three from the same record. A missing figure counts as 0. |
| Expected starters | Players this site gave a start chance of 50% or more. |
| Rank correlation | Spearman, between forecast and points, among expected starters. |
| Average miss | Mean absolute error, among expected starters, and over everyone. |
| Top 15 hits | Of each forecast's 15 highest players, how many were among the gameweek's 30 highest scorers. |
| Best XI | Points scored by the XI each forecast would pick (1 GK, 3 to 5 DEF, 2 to 5 MID, 1 to 3 FWD, three a club, £83.0m at the record's prices), found exactly (`best-xi.ts`), beside the most-owned XI. |
| Start chance | Brier score of `startChance` against whether he started (46 minutes or more; in a double, the share of matches started), beside "share of his last three started" and the base rate. |

The record so far pools the graded gameweeks, with 95% intervals from resampling gameweeks, and the difference between this site and each baseline gameweek by gameweek.

**Where grades live: nowhere.** They are worked out again on every build from the record and the snapshot, the way creator calls are scored. The deploy workflow fetches the newest commit of the `data` branch into `.data/deadline-archive` (one shallow fetch, a few MB by the end of a season); a build without it, or with a record it can't read, shows no graded record and still builds. Storing grades was the alternative. It would have needed a second job to write them and a rule for when a correction by FPL changes a score; recomputing has neither, can't drift from the data, and a change to a grading rule applies to every gameweek at once. Generated data never goes to `master`.

`npm run projections:grade` prints the same grades from a local checkout of the data branch.

Until a gameweek captured after this was merged has been played and settled, there is no record, and the page says so.

## The file

`/projections.json` (`file.ts`): every player's `[id, start, minutes, points, points3]`, with the gameweek, the gameweeks `points3` covers and their weights. About 16 KB, 6 KB gzipped. `/tools/data.json` carries the same published figures for the planner (`projections`: start chance, expected points and the three-gameweek figure, without expected minutes, plus the second and third gameweeks' own expected points, unweighted, for the transfer solver; about 18 KB, 7 KB gzipped), so the tools make one request; the deadline archive's copy of the tools data has them too. `decodeProjectionsFile` returns null for a missing or unknown file: anything that reads it must work without it.

## Where the figures are used

Always as "expected points" and "start chance", with a link to `/projections/` once on the page, and left out cleanly when there are none (no next gameweek, or a player the model didn't project).

- **Player pages**: under the next fixtures, the next gameweek's expected points, the three-gameweek figure and the start chance (`playerExpected` in `src/lib/projection-pages.ts`, from the one run the build makes: `nextProjections`).
- **The squad planner**: the lineup's expected points in the figure strip (`expectedTotal` in `src/lib/stats/tools.ts`: the XI as picked, the captain twice, three times on a Triple Captain, the bench too on a Bench Boost, no substitutions), each player's figure on the pitch behind the "Shirts show" switch, a starter's start chance beside his shirt when it is under 60% (`LOW_START_CHANCE`), and a sort in the player list.
- **Transfer ideas**: the expected gain of each idea (in minus out, the three-gameweek figure) as a reason and in the cost line, a marker when it is negative, and a note when it is less than the points a paid transfer costs. They don't choose or order the ideas: `docs/transfer-ideas-evidence.md` has the test.
- **Best plan** (the planner): the transfers over the next one to three gameweeks with the most expected points, found exactly, or over up to six as a longer look, with a Wildcard in the plan if asked. What two tests of following it found is in [transfer-solver.md](transfer-solver.md).

## A visitor's own figures in the planner

The squad planner lets a visitor put his own start chance or expected points for a player in place of the site's ("Your view"). The code is `src/lib/stats/your-view.ts`. It changes nothing here: `/projections/`, `/projections.json`, `/tools/data.json`, the deadline archive and the grading only ever hold the site's figures. `applyViews` makes a copy of the planner's data in the browser with the visitor's figures in it, and everything in the planner reads that copy: the totals, the pitch, the player list's sorting, the expected gain in Transfer ideas and the Best plan.

**From a start chance to expected points** (`rescalePoints`):

| Change | Rule | Exact? |
| --- | --- | --- |
| Down, or up to what it would be without FPL's flag | Points × new chance ÷ site's chance: the model's own rule for a doubt, which multiplies every part of the forecast by one factor | Yes, up to the rounding of the published figures (a test runs both) |
| Further up | A straight line from the site's figure to what he would expect if certain to start | No |
| Up from 0% | New chance × that end point | No |

What he would expect if certain to start is `w × own + (1 − w) × typical`. `own` is his figure ÷ (s + 0.15 × (1 − s)), with `s` his start chance when fit: a match he doesn't start is worth about 15% of one he does. `typical` is 3.3, 3.3, 3.7 or 4.3 points a match (goalkeeper, defender, midfielder, forward). `w` is `s` ÷ 0.5, at most 1. A player who is ruled out takes his own later gameweeks instead of `typical` where those are higher.

The exact figure needs his rates and minutes, which the planner's data doesn't have; adding them would cost every visitor more than a rare use is worth. The approximation was checked on 23 December 2026 against the full model, on 2,058 player-matches in Gameweeks 17 to 19 with every flag removed. "Certain to start" there is his own rates and fixture with the minutes, chance of playing and chance of 60 minutes that a straight-line fit across all players gives at a start chance of 1. That is a definition, not something observed.

| Start chance before | Average miss when raised to 100%, points | 90% within |
| --- | --- | --- |
| Under 5% | 0.33 | 0.73 |
| 5 to 30% | 0.38 | 0.69 |
| 30 to 60% | 0.23 | 0.50 |
| 60% and over | 0.09 | 0.22 |

The constants were chosen on the same matches, so expect a little worse elsewhere. Scaling in proportion all the way up would have missed by about 2.9 points on average in the second row (next gameweek only). The form calls the result an approximation.

**Expected points** the visitor types are used as they are. If he includes the later gameweeks, the site's figures there change in the same proportion, with FPL's flag taken out first, so easy and hard fixtures keep their difference.

**A flagged player** can be bought by the Best plan once the visitor has raised his figures; otherwise never.

**Saving.** In the visitor's browser only (`fplstats-planner-views`), by FPL's `code` for the player, with a version, the season and the gameweek. Saved figures for any other gameweek or season aren't read back, so they expire at the deadline. They aren't in the share link: the planner says so when the link is copied. Nobody has tested whether overruling the model helps.

## Known limits

- **No team news.** Beyond FPL's flag, the model knows nothing of press conferences, predicted line-ups or rotation. This is the largest gap: about five sixths of what better minutes could add is in players FPL hasn't flagged, and no free, permitted source was found for them ([team-news-evidence.md](team-news-evidence.md)).
- **Starts are inferred** from minutes (46 or more), for the inputs and for grading start chances. A starter taken off before half-time counts as a substitute.
- **This season only.** A player's rates and long-run start rate, and every club's rating, begin from nothing each August. Before gameweek 4 there is no team model, and early projections lean on the priors and on price. The backtest's version, which carried earlier seasons in, kept most of its accuracy in gameweeks 1 to 4.
- **One team model, no promoted-club prior.** Every club starts at average; the backtest started promoted clubs below it.
- **New signings** are rated as their position and price until they have played, whatever they did elsewhere.
- **Doubles.** A double is two independent matches with one minutes forecast, made knowing it is a double; rotation between its two matches isn't modelled. The backtest found no bias on 1,756 double rows, and the minutes study a tie with the linear model on its 818.
- **Congestion, competition and rotation aren't inputs.** They were tested from league data and added nothing (minutes-model-evidence.md). European and cup matches, which cause most rotation, aren't in FPL's data at all.
- **Trees step.** Two players with almost the same record can differ by a few points of start chance where a boundary falls between them.
- **Later gameweeks** use today's match rows and crowd figures and today's fixture list.
- **Set pieces and penalties** only show through a player's past xG and xA: a change of taker isn't seen until it shows in the numbers.
- **Bonus** doesn't respond to the fixture.
- **Departed players** are missing from the snapshot, so a club's past expected goals leave out theirs, and the count of managers runs a little low.
- **The crowd inputs** are read at build time, not at the deadline, except in the archived record.

## Fitting the minutes model again

In a new season the site shows no expected points until this is done and `PROJECTIONS_SEASON` (`constants.ts`) names the season, and none before gameweek 4 (`FIRST_PROJECTED_GAMEWEEK`), when no club has a rating yet. The other summer jobs are in [new-season.md](new-season.md).

Do this each summer once the season's data is complete, or if the published record's start-chance Brier score drifts well above 0.09. It needs Python with pandas, scikit-learn and LightGBM; the scripts are in `evals/minutes-model/` (`features.py`, `wf.py`, `export.py`, `ship.py`).

1. Build the table: one row per player per club match, for as many seasons as you have (the backtest used a public archive of FPL's per-gameweek data for past seasons, and the snapshot for the current one), with minutes, whether he started, and at each deadline his price, ownership count and net transfers.
2. For every row, compute the 35 inputs from the rows before it **in the same season**. `treeInputs` is the definition; the first match of a double gameweek supplies the inputs for both.
3. Fit four LightGBM models on all rows of finished seasons (60 trees, 15 leaves, learning rate 0.1, `min_child_samples` 80, `subsample` 0.8 every tree, `colsample_bytree` 0.8, `reg_lambda` 5, one thread, seed 7): classifiers for started, played and played 60 or more, and a regressor for minutes. Leave the season in progress out, so the site's test of it stays out of sample.
4. Export with `export.py`'s `table` (it shortens each threshold without changing how any fitted row is split, and rounds the leaves) into `minutes-table.json`, keep the file under 60 KB, and bump `PROJECTION_MODEL` so archived projections say which model made them.
5. Check: `npx tsx scripts/minutes-port-check.ts --reference <file>` (every gap under 1e-6), `npm test`, then `npm run projections:eval`. The start-chance Brier score should stay near 0.086, and the rank correlation shouldn't fall. `-- --linear` runs the old linear model for comparison.

Changing the kind of model, its inputs or its settings is a new study: write the plan first, choose on some seasons and test once on others, as minutes-model-plan.md did.

At the same time, recompute `BAND_PRIORS`, `POSITION_PRIORS`, `ASSIST_FACTOR` and `CLEAN_SHEET_FACTOR` over the seasons you have, check `GOAL_POINTS` and the other scoring tables against FPL's rules for the new season, and update `backtest.ts` if the backtest is run again.
