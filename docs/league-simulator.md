# League simulator: how it works and how it was tested

The league simulator estimates a manager's chance of finishing top of a mini-league, their chance of finishing above each rival, and a likely range for their final points. The engine is `src/lib/stats/league-sim/`; `npm run league-sim:eval` runs the test below on the recorded data in `evals/league-sim/`.

This file was written in two sittings. **Sections 1 and 2 (the model's shape, the test plan and the ship rule) were committed before any test result existed.** Section 3 onwards was added afterwards and says whether the plan was kept.

## 1. The model

Every manager's points for the rest of the season are the sum of a few parts. Each part has one or two numbers behind it, and each number is estimated from recorded data (section 2), not chosen by hand.

| Part | What it says | Numbers |
|---|---|---|
| **Shared players** | Two managers who own the same player get the same points from him, so similar squads can hardly drift apart. Similarity is the share of the 15 players two squads have in common. With weekly spread `w` for two managers of average similarity `s̄`, the gap between managers `i` and `j` moves each week with variance `2w²(1 − s_ij)/(1 − s̄)`. | `w` (weekly spread), `s̄` (average similarity) |
| **Squads drifting apart** | Transfers make today's similarity matter less each week. Similarity `h` gameweeks ahead is expected to be `s̄ + (s_ij − s̄)·r_h`, with `r_h = r∞ + (1 − r∞)·ρ^h`: it decays at rate `ρ` to a floor `r∞` (managers who think alike keep buying alike). | `ρ`, `r∞` |
| **Skill** | A manager's points per gameweek so far, against the league's average, is partly skill and mostly luck. The skill kept is `B = n·v/(n·v + w²)` of the difference after `n` gameweeks (about a third after ten), where `v` is the variance of true skill between managers. What is left uncertain about the skill (`v·(1 − B)`) is drawn afresh in every simulated season, because over many gameweeks it adds up faster than luck does. | `v` (skill variance) |
| **Hits** | Not a separate part: points are counted after transfer costs, so a manager who keeps taking hits has them in their average. | none |
| **Chips left** | A Bench Boost, Triple Captain or Free Hit still to play adds its average bonus, in a gameweek picked evenly between now and the chip's last deadline. Chips already played are taken out of the points so far before skill is measured, so a manager isn't called skilful for having played a Bench Boost that a rival still holds. The Wildcard gets no bonus: its gain is spread over later weeks and couldn't be measured. | one bonus per chip |
| **The gameweek everyone shares** | High- and low-scoring gameweeks lift or sink everyone. This doesn't change who beats whom, only the range of final points. | `c` (spread of the gameweek average) |

Because every part is a normal draw and the parts add up, a whole rest-of-season is one draw per player owned in the league and two per manager, not one per gameweek. Ten thousand seasons take a few milliseconds.

**Expected points for the next gameweeks.** The site's expected points were tested as an extra part (a manager whose squad projects better gets a head start next week). On the tuning half below, the squad's projected points predicted next-gameweek points with a coefficient of 0.38 (standard error 0.26, 399 manager-gameweeks), and squads' projections differ by under 2 points (standard deviation 1.7) against a weekly spread near 10. That is too small and too uncertain to add a part for, so the simulator doesn't use them. Recent form (last four gameweeks) was no better a guide than the whole season's average, so it isn't used either.

**What the model leaves out:** abandoned teams (it treats them as unlucky, not gone), a manager's record in earlier seasons, which chip a manager is likely to play when, automatic substitutions, and anything about fixtures. Weekly spread is the same for every manager and every gameweek.

## 2. Test plan and ship rule (written before any result)

### Data

- **Histories:** 2,500 teams with the lowest ids of 2026/27 (the first to register), points and transfer costs by gameweek and chips played, Gameweeks 1 to 16.
- **Squads:** 148 of those teams (managers with proven records) with their 15 picks in every gameweek, and the tracked managers of `/creators/teams/` who aren't among them.
- The recorded copy in `evals/league-sim/` holds no team ids or names.

**Who this is not.** Early registrants and proven managers are keener than the typical mini-league: they average about 150 points more than the game's average after 16 gameweeks, almost none have abandoned their teams, and their squads look more alike. For a typical league this probably means the true skill gap is wider than the model thinks (so the model is too cautious about a clear leader), weekly spread is a little larger, and squads are less similar. None of that can be tested here.

### Split

- Teams are shuffled with a fixed seed and split in half: **tune** and **test**. The tracked managers are all test.
- Every number in the model is estimated from tune teams, Gameweeks 1 to 10 only. The random-walk baseline's spread is fitted on the same data.
- The test uses test teams only. Starts at Gameweeks 10 and 12 are the strict test (teams and gameweeks both unseen). Starts at 6 and 8 use unseen teams, but Gameweeks 7 to 10 were seen for the tune teams.

### Leagues and forecasts

- From each start (after Gameweeks 6, 8, 10 and 12) the simulator is given what the site would have then: points so far, the squads picked for that gameweek (none for a team on a Free Hit), and chips left. It forecasts the table after Gameweek 16. A chip left at the start is assumed played in a gameweek picked evenly up to its last deadline (Gameweek 19), so only some are played by Gameweek 16.
- Leagues are disjoint groups of test teams: random leagues of 5, 10 and 20, and similar-strength leagues of 10 (teams next to each other in points at the start). Random leagues are redrawn 30 times.
- Two sets: **with squads** (the proven and tracked managers) and **histories only** (the 1,250 test teams, squads unknown to the model).
- Forecasts scored: each team's chance of finishing top of its league (**win**), each pair's chance that one finishes above the other (**above**), and each team's 80% range of points (**range**). Level finishes are broken at random, in the simulator and in the outcome alike.

### Baselines

- **Leader:** whoever is ahead now wins and stays ahead (certain).
- **Random walk:** every team's points move independently each gameweek with the same spread, fitted on the tune half; chances follow from the points gap alone.

### Measures

- Brier score and log score (chances clipped to 0.1% and 99.9%), lower is better.
- Calibration: forecasts in ten equal bins of stated chance; the average gap between stated and observed (weighted by bin size), and the slope of observed on stated in log-odds (1 is perfect, below 1 is overconfident).
- Coverage of the 80% range.
- Intervals are 95%, from resampling test teams 1,000 times. They don't cover what another set of gameweeks or another season would do: every league shares the same six to ten gameweeks.

### Ship rule

The chances are shown on the site only if all of these hold on the test half:

1. **Better.** The model's Brier score and log score are lower than the random walk's, and its Brier score lower than the leader's, for win and for above, in both sets.
2. **Reliably better.** Over both sets together, the 95% interval of the model's log-score gain over the random walk on **above** excludes zero.
3. **Calibrated.** For win and above in both sets, the calibration slope is between 0.8 and 1.25, and the average gap is at most 5 points (8 for win with squads, where there are few teams).
4. The strict test (starts 10 and 12) doesn't contradict 1: the model's log score isn't worse than the random walk's there.

The points range is shown only if the 80% range covers between 70% and 90% of test teams in both sets. It ships or not on its own.

If the rule fails, the engine and this evidence are still published in the pull request, and the panel stays off the page.

### Reported but not part of the rule

- A longer run, from Gameweek 4 to 16.
- Results by league kind and size, and by start.
- The spread of season totals the model implies for 38 gameweeks, against these managers' totals in past seasons. This is the only check on the end of the season: a full season can't be scored yet, so everything past ten gameweeks ahead is extrapolation.

---

Everything below was written after the test ran (24 December 2026).

## 3. The numbers

Fitted by `fitParams` (`src/lib/stats/league-sim/fit.ts`) on the 1,250 tune teams, Gameweeks 1 to 10; 75 of them have squads. They are `LEAGUE_SIM_PARAMS`, and a unit test fails if the recorded data stops giving them.

| Number | Value | How it was estimated |
|---|---|---|
| Weekly spread `w` | 9.8 points | Spread of a team's gameweek points around the gameweek's average, after taking out each team's own average and the chip bonuses. |
| Skill spread `√v` | 2.2 points a gameweek | The variance between teams' ten-gameweek averages, less what luck alone would give (`w²/10`). After ten gameweeks a third of a manager's gap to the average is kept as skill (`B` = 0.33); after 17, 46%. |
| Average similarity `s̄` | 0.47 | Two proven managers share 7 of 15 players on average. |
| Drift `ρ`, floor `r∞` | 0.74, 0.10 | How much of a pair's similarity was left 1 to 7 gameweeks later (0.78, 0.61, 0.44, 0.33, 0.30, 0.29, 0.25 measured; the curve gives 0.77, 0.59, 0.47, 0.37, 0.30, 0.25, 0.21). |
| Gameweek spread `c` | 18 points | Spread of the gameweek average over the ten gameweeks. |
| Bench Boost, Triple Captain, Free Hit | 17.2, 7.9, 5.3 points | Teams playing the chip against teams playing none in the same gameweek (1,035, 1,026 and 392 plays). |
| Random walk's weekly spread | 10.9 points | The same data with chips and skill left in. |

## 4. Results

The full run is in `evals/league-sim/report.txt`. 1,500 made-up seasons per league and forecaster; about 3.1 million forecasts.

| Leagues | Forecast | Forecasts | Simulator (Brier / log) | Random walk | Leader | Log-score gain over the random walk (95%) | Slope | Average gap |
|---|---|---|---|---|---|---|---|---|
| With squads (92 teams) | win | 31,560 | 0.0612 / 0.2022 | 0.0626 / 0.2080 | 0.0956 / 0.6610 | −0.0058 (−0.0112 to −0.0001) | 1.14 | 0.7 points |
| With squads (92 teams) | above | 163,020 | 0.1522 / 0.4558 | **0.1465 / 0.4449** | 0.2160 / 1.4928 | +0.0109 (−0.0063 to +0.0309) | 1.01 | 0.9 points |
| Points only (1,250 teams) | win | 453,800 | 0.0671 / 0.2193 | 0.0681 / 0.2233 | 0.1065 / 0.7363 | −0.0040 (−0.0061 to −0.0019) | 1.02 | 0.2 points |
| Points only (1,250 teams) | above | 2,411,100 | 0.1383 / 0.4203 | 0.1385 / 0.4223 | 0.2042 / 1.4114 | −0.0020 (−0.0068 to +0.0032) | 0.98 | 0.4 points |

Lower is better; a negative gain means the simulator beat the random walk.

![Calibration: stated chance against how often it happened](league-sim-calibration.svg)

**Calibrated: yes.** In every bin of the chart, what the simulator said and what happened are within 2 points of each other for the 1,250 teams, and within 9 for the 92 teams with squads (where each bin rests on few teams; its chances of winning above 50% came true a little more often than stated). When it said 25% for winning a league, it happened 24% and 25% of the time; when it said 75% for finishing above a rival, 75% and 74%. The random walk is less well calibrated (slopes 1.16 to 1.37: it is too cautious, because its spread has chips and skill mixed in).

**Better than "the leader wins": yes, by a long way,** on every row.

**Better than the random walk: only for winning the league.** There the gain is small and its interval excludes zero in both sets. For finishing above a rival the simulator is level with the random walk on the 1,250 teams (the interval straddles zero) and *worse* on the 92 teams with squads.

**The points range: no.** The 80% range held 96% of the teams with squads and 87% of the others, so it is too wide from Gameweeks 6 to 12, and by start it swings from 83% to 99%. From Gameweek 4 it held only 44%: the first gameweeks were unusually high-scoring (these teams averaged 106 in Gameweek 2), the level for the rest of the season is taken from them, and the model is far too sure of it. The part for "the gameweek everyone shares" is not good enough to show a range from.

**The end of the season (extrapolation).** For 38 gameweeks the model implies that these managers' totals spread with a standard deviation of 103 points. Last season's totals of 1,226 test teams spread by 107. That is one number agreeing, not a test.

| Ship rule | Result |
|---|---|
| 1. Better than both baselines (win and above, both sets) | **Fails** on above with squads: Brier 0.1522 against 0.1465, log 0.4558 against 0.4449. Passes on the other three. |
| 2. Reliably better on above, both sets together | **Fails**: gain −0.0012 (−0.0064 to +0.0040). |
| 3. Calibrated | Passes on all four: slopes 1.14, 1.01, 1.02, 0.98; gaps 0.7, 0.9, 0.2, 0.4 points. |
| 4. Strict test (starts 10 and 12) doesn't contradict | **Fails** on above with squads (log 0.3795 against 0.3715). Passes on the other three. |
| Range covers 70% to 90% | **Fails**: 95.9% with squads; 87.4% without. |

### Decision

**Not shipped.** The rule was set before the result and it failed, so the panel is not on any page. The engine, the panel component, the recorded data and this evidence are in the repository for the next test.

### Was the plan kept?

Yes, with these notes:

- The plan didn't say how many made-up seasons each forecast gets. The first full run used 4,000 and was stopped unfinished after eleven minutes because it held up the shared machine; it had printed nothing. The run reported here uses 1,500.
- Before the full run, a plumbing run (3 redraws instead of 30) printed results. Nothing in the model or the test changed between the two except the test's speed.
- The with-squads set is 92 teams: 73 proven managers in the test half and the 19 tracked managers who aren't among the 2,500.
- Similar-strength leagues are one grouping per start, so they are few (1,620 pairs with squads).

## 5. Why it fell short (looked at after the test, so not evidence)

Each part of the model was switched off in turn (`npm run league-sim:eval -- --parts`, 4 redraws; log score on "above", lower is better):

| | With squads | Points only |
|---|---|---|
| Random walk | 0.4613 | 0.4383 |
| The simulator | 0.4714 | 0.4363 |
| without chips | **0.4542** | 0.4368 |
| without skill | 0.4706 | 0.4366 |
| without squads | 0.4723 | (has none) |
| without chips, skill and squads | 0.4562 | 0.4362 |

- **Chips are what hurt among the proven managers.** With the chips part off, the simulator beats the random walk there too. The test stops at Gameweek 16 and the first set of chips lasts to Gameweek 19, so the model has to guess which chips get played inside the window, and it guesses evenly. Proven managers don't play chips evenly: they hold them for particular gameweeks. A forecast to the end of the season doesn't need that guess, since every chip is played by then, but that can't be scored yet.
- **Shared players add very little at these distances** (0.4714 against 0.4723 without them). Similar squads really do move together for a week or two, but more than half of a pair's similarity is gone in three gameweeks, and over four to ten gameweeks the points gap and luck swamp it.
- **Skill mostly buys calibration,** not sharper forecasts: without it the slopes rise to 1.10 to 1.27 (too cautious).

None of this may be used to pick a better model and call it tested: these are the test teams.

## 6. What would change the decision

1. **New gameweeks.** Gameweek 17 onwards is unseen by everything here. Keep `LEAGUE_SIM_PARAMS` (`league-1`) as they are, record the same teams again (see `evals/league-sim/README.md`), and score forecasts from Gameweeks 16 and 18 to the newest gameweek, with the same rule. Every team is then a test team, and the first chip deadline (Gameweek 19) falls inside the window, which removes the guess that hurt.
2. **If a change is wanted first** (for instance, chips only counted when their last deadline is inside the forecast), write it down as `league-2` before recording the new gameweeks, and test both.
3. **The range** needs a better model of the gameweek average (a long-run level instead of this season's first gameweeks) before it is tested again.
4. **Typical leagues.** Everything here is from keen managers. Before the figures are shown to everyone, some ordinary mini-leagues would have to be recorded: abandoned teams and wider skill gaps are where the simulator is likeliest to be wrong.

## 7. The pieces

- `src/lib/stats/league-sim/`: `engine.ts` (`simulateLeague`), `params.ts` (the numbers), `fit.ts` (how they are estimated), `view.ts` (the panel's input, states and wording), `random.ts` (the seeded generator). No imports from Next.js or React.
- `src/components/features/tools/league-outlook.tsx`: the panel. `<LeagueOutlook input={…} />` takes plain data (`OutlookInput`); `<RivalsOutlook answer={…} settled={…} lastGameweek={…} season={…} histories={…} from={…} />` builds that from the rival analysis answer and, when given, each team's chips from `/api/league-history`. It simulates in a Web Worker (`league-sim.worker.ts`). **It is not rendered anywhere.**
- Speed: 10,000 made-up seasons for 20 teams take about 150 ms in Node on the build machine, more on a phone, hence the worker. The same league and points always give the same figures (the seed is made from them).
- Wording: "chance", rounded to the nearest 5% (the nearest 1% under 10% and over 90%), "about", "under 1%" and "over 99%" in place of 0% and 100%, and a link to this page. Nothing about odds, bets or tips.
- States: a finished season (the final place, no chances), a league of one, a league with more teams than the 20 compared (no chance of winning it is given, only finishing above each rival), teams whose squads or chips aren't known.
