# Minutes model: test plan and ship rule

Written and committed on 24 December 2026, before any candidate was fitted or scored. The results, and whether this plan was kept to, are in [minutes-model-evidence.md](minutes-model-evidence.md) once the work is done.

## The question

The start chance and expected minutes behind every expected-points figure come from four small linear models on 13 inputs (`minutes.ts`, model `rules-1`). The backtest says minutes are the largest accuracy gap: rank correlation with points is 0.528 with this model, 0.544 with a boosted minutes model, and 0.775 if real minutes were known. Can a better minutes model be built from what is public before a deadline, and is it worth shipping?

## Data

The backtest's player-match table (`/home/claude/research/backtest/work/panel.pkl`): every player's row for every match of his club, 2022/23 to 2025/26 in full and 2026/27 gameweeks 1 to 16, with kickoff times, minutes, starts, price, ownership and net transfers at each deadline. **League matches only.** The recorded data has no cup or European fixtures, so congestion is measured from league kickoffs alone; a midweek European match is invisible to it. No injury flags, press conferences or predicted line-ups (none are recorded).

Kickoff times are the times the matches were played. A match moved after the deadline would give the "days to the next match" input a date nobody had; this is rare and is listed as a caveat, not corrected.

## Periods

| Period | Seasons | Use |
| --- | --- | --- |
| Warm-up | 2022/23 | Training only |
| Development | 2023/24, 2024/25 (76 gameweeks) | Every choice: inputs, model form, settings, which candidate goes forward |
| Final test | 2025/26, 2026/27 gameweeks 1 to 16 (54 gameweeks) | Scored once, for the one candidate chosen on development |

Walk forward throughout: models are refitted at gameweeks 1, 7, 13, 19, 25 and 32 of each season on every earlier row, as the backtest did, and each gameweek's inputs use earlier gameweeks only. In the final test the refits go on using earlier final-test gameweeks, which is still walk-forward.

The final-test seasons were part of the original backtest of `rules-1`, so the baseline's own figures there are known. No new candidate has been scored on them.

## Baseline

`rules-1`'s minutes model as the backtest ran it: logistic regressions for starts, plays, plays 60 minutes, and a ridge regression for minutes, on the 13 inputs, refitted walk-forward. My pipeline must first reproduce the backtest's figures for it (start Brier 0.081, points rank correlation 0.528 over the 130 gameweeks) before anything else is compared.

## Candidates

Each is an addition to the baseline, using only rows of earlier gameweeks plus the fixture list.

**A. Congestion** (per match, so the second match of a double differs from the first):
days since the club's previous league match (capped at 14; 14 at the season's first match); days to its next league match (capped at 14); club league matches in the 14 days before and in the 14 days after; whether this is the second match of a double gameweek.

**B. Competition for the place** (teammates listed at the same FPL position, same club, at that gameweek):
how many of them started the club's last match; the sum of their recent and of their long-run start rates; the player's share of the position's recent starts and his rank in it; "regulars missing" (the sum over those teammates of long-run minus recent start rate, where positive: players who usually start and lately haven't, who may come back); teammates' net transfers in (the crowd buying a returning rival); for the player himself, long-run minus recent start rate.

**C. Return from absence**:
length of his latest run of club matches without playing (if it ended within his last 5 matches, else 0); appearances since it ended; his start rate over the 10 matches before it began; minutes in each of his last three matches separately.

**D. Rotation**:
the club's rotation rate (changes to the starting XI from one league match to the next, averaged with half-lives of 4 and 20 matches). The data has no managers, so "manager" is the club's recent matches only; a change of manager shows up only as the recent average moving. For the player: how many times in his last 10 matches he switched between starting and not.

**E. Form of the model**:
gradient boosting (LightGBM, one thread, the backtest's settings: 100 trees, 15 leaves, learning rate 0.07) against the linear models, on the 13 inputs alone and on the backtest's wider minutes and crowd inputs; small exportable versions (30 or 60 trees of depth 3); linear models with a few hand-made terms copied from what the trees find; calibration of the start chance (isotonic and Platt scaling, fitted only on walk-forward predictions from earlier refits). Interactions with doubles (matches in the gameweek, second match) and season start (club matches so far this season) are allowed as inputs here.

No settings search beyond what is listed. Each group A to D is tried alone and together, in the linear and the boosted family.

## Measures

- **Starts**: Brier score over every player-match; log loss; calibration (ten-bin table and expected calibration error).
- **Minutes**: mean absolute and root mean squared error of expected minutes, every player-match.
- **Expected points**: the backtest's rules model, unchanged, fed the candidate's four outputs (rates and team expectations from the backtest's saved table). Per gameweek among relevant players (owned by 1% or more, or a start in the club's last three): rank correlation with points, average miss; and the points of the best XI under the backtest's rules.
- **Intervals**: 2,000 resamples of gameweeks, paired (candidate minus baseline on the same gameweeks).
- **Groups**: the four positions and four price groups (up to £4.9m, £5.0m to £6.4m, £6.5m to £8.9m, £9.0m and over), start Brier and points average miss in each.
- Also reported: double-gameweek rows and gameweeks 1 to 4 on their own.

## Choosing on development

1. A group A to D stays only if adding it improves the development start Brier with a 95% interval clear of zero, in the family it would ship in.
2. The **best** candidate is the lowest development start Brier among those whose points rank correlation is not below the baseline's.
3. The **ship candidate** is the simplest rung that keeps at least two thirds of the best candidate's development gain in both start Brier and points rank correlation:
   1. the linear models with more inputs (coefficients only);
   2. those plus hand-made interaction or piecewise terms (still coefficients only);
   3. small boosted trees whose exported table is under 60 KB;
   4. the full boosted model (too big for the build: would not ship; reference only).
4. Calibration is added only if it improves both Brier and calibration error on development.

## The site sees one season

The backtest's inputs carry over from earlier seasons; the site rebuilds them from this season's snapshot and shows nothing before gameweek 4. So every finalist is also scored in **site mode**: minutes inputs built from the same season only, gameweeks 5 onward. Whether the shipped coefficients are fitted on carried-over or on season-only inputs is chosen on development in site mode.

## Ship rule (final test, one candidate, once)

Ship only if all hold on the 54 final-test gameweeks, candidate minus baseline:

1. Start Brier improves, 95% interval clear of zero.
2. Points rank correlation among relevant players improves, 95% interval clear of zero.
3. No position or price group is clearly worse: for none of the eight groups does the interval for start Brier or for points average miss lie wholly on the worse side. Eight groups are looked at, so this uses a 99.4% interval (0.05 ÷ 8); the 95% ones are reported too.
4. In site mode the point estimates of start Brier and points rank correlation both improve.

Many variants are tried, which is why they are tried on development only and exactly one is scored against the rule. The best candidate and the single groups are also scored on the final test, for the record: those figures decide nothing.

If the rule fails, the model does not change and the pull request is documentation only.

## If it ships

- TypeScript under `src/lib/stats/projections/`, no machine-learning library, evaluated at build time. If trees ship, a compact table used by the build only.
- The TypeScript must give the Python's outputs on at least 5,000 player-matches (largest gap under 1e-6).
- `npm run projections:eval` (the site's own model on this season) must not get worse in start Brier or rank correlation than `rules-1`.
- `PROJECTION_MODEL` is bumped; the archive format and grading keep working for records made by either version.

## Housekeeping

Python under `/home/claude/research/minutes/`, one CPU thread per fit, heavy runs under the shared lock in chunks under 15 minutes. Any departure from this plan is listed in the evidence file with the reason.
