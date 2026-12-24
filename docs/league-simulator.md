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
