# Do the proven managers know something?

Tested on 23 December 2026, on Gameweeks 5 to 16 of 2026/27. The question: does what the [proven managers](top-managers.md) own, or buy, say anything about points to come that price, ownership, the crowd's transfers and the site's own expected points don't already say?

## The answer

**Not shown. Transfer ideas and expected points should stay as they are.**

- **Who they own leans the right way.** Between otherwise similar players, one owned by 10 percentage points more of them scored +0.13 points more in the next gameweek, +0.41 over three and +0.80 over five. It was positive in 9 of the 12 gameweeks at the shortest range, and in all of them at the other two.
- **But it rests on a few players.** The same names are owned for months. Allowing for that, all three ranges include zero.
- **What they buy added nothing**, and their five most-bought players weren't shown to do better than the crowd's.
- **Forecasts didn't get better** with either one added.

The rule set beforehand for "it predicts" was an interval clear of zero at two horizons or more **and** a better forecast. The first half is met for ownership, on gameweek intervals only. The second is not.

![Extra points for a player owned by 10 percentage points more of the proven managers, with two ranges for each horizon](top-managers-evidence.png)

## Why this test is fair

- **Who is in the group.** 148 managers with three or more top-10k finishes in *earlier* seasons, from the first 2,500 teams registered, before a match was played. Nothing about this season decides who is counted.
- **The top 1,000 were not tested.** They are in the top 1,000 because their past picks scored, so taking today's list back in time would "predict" points by construction. Their ranks at each past deadline can't be listed from FPL. An honest test needs lists taken before each deadline, which the workflow keeps from its first run on.
- **What was known when.** Teams are public only after a deadline. So for the Gameweek 10 deadline the test uses the group's Gameweek 9 teams, with price, ownership and the crowd's net transfers at the Gameweek 10 deadline. Expected points are walk-forward (`asOfInput` and `project`): made from earlier matches only.
- **Who is scored.** Players owned by at least 1% of managers, or who started one of their club's last three matches: 311 a gameweek on average.
- **Set beforehand.** The signals, horizons, controls and the rule above were written down before any of the group's teams were read. What was added after seeing the first results is marked.

Numbers in brackets are 95% intervals from resampling whole gameweeks, unless a row says otherwise.

## A. Extra points, everything known held equal

A formula fitted in each gameweek (position, price, ownership, the crowd's net transfers, expected points, and the signal), then averaged. Points per 10 percentage points more of the group.

| | Next gameweek | Next 3 | Next 5 |
| --- | --- | --- | --- |
| Deadlines | 12 | 10 | 8 |
| **Owned by the group** | +0.13 (0.03 to 0.24) | +0.41 (0.29 to 0.55) | +0.80 (0.55 to 1.05) |
| Same, players resampled instead of gameweeks (added after) | +0.13 (−0.01 to 0.28) | +0.41 (−0.06 to 0.97) | +0.80 (−0.11 to 1.81) |
| Same, with log ownership held equal too (added after) | +0.13 (0.04 to 0.25) | +0.47 (0.34 to 0.61) | +0.91 (0.67 to 1.15) |
| **Net bought by the group** | −0.09 (−0.48 to 0.37) | −0.39 (−0.99 to 0.29) | −0.63 (−1.80 to 0.53) |
| Same, players resampled (added after) | −0.09 (−0.54 to 0.46) | −0.39 (−1.85 to 0.80) | −0.63 (−2.93 to 1.66) |

The second row matters. Resampling gameweeks asks "what if other gameweeks had been played?", but the group holds the same players throughout, and the 3 and 5 gameweek windows overlap, so a dozen gameweeks are far from a dozen separate tests. Resampling players asks "what if other players had been in the game?". Without the three most helpful players (Konsa, with two of Calvert-Lewin, Tarkowski and Muharemović depending on the horizon), the figures fall to about +0.06, +0.15 and +0.34.

## B. Do forecasts improve?

Each gameweek is forecast by a formula fitted only on earlier deadlines whose points were all in, with and without the group. Figures are with minus without.

| | Next gameweek | Next 3 | Next 5 |
| --- | --- | --- | --- |
| Gameweeks forecast | 12 | 9 | 5 |
| Rank correlation (higher is better) | 0.000 (−0.002 to 0.002) | −0.010 (−0.030 to 0.002) | −0.033 (−0.106 to 0.006) |
| Typical miss, points (lower is better) | +0.005 (−0.001 to 0.012) | +0.605 (0.003 to 1.792) | +2.715 (−0.011 to 8.118) |
| Average points of the 15 rated highest | +0.28 (−0.06 to 0.58) | +0.07 (−0.39 to 0.51) | +0.35 (−0.13 to 0.96) |
| Ownership only (added after): rank correlation | +0.001 (0.000 to 0.003) | 0.000 (−0.003 to 0.002) | +0.001 (−0.002 to 0.004) |
| Ownership only (added after): typical miss | 0.000 (−0.003 to 0.002) | +0.003 (−0.003 to 0.012) | +0.005 (−0.005 to 0.020) |
| Ownership only (added after): the 15 rated highest | +0.26 (−0.06 to 0.58) | +0.27 (−0.02 to 0.64) | +0.13 (0.00 to 0.27) |

The large misses at 3 and 5 gameweeks come from the first gameweek forecast in each, when the formula had only two earlier deadlines to learn the effect of net buying from (nobody makes transfers in Gameweek 1). Dropping net buying removes them, and leaves no gain either.

## C. Their picks against other picks

Points per player, five players a gameweek.

| | Next gameweek | Next 3 | Next 5 |
| --- | --- | --- | --- |
| Their five most bought | 4.1 (3.3 to 5.0) | 12.8 (11.2 to 14.6) | 21.8 (18.3 to 25.3) |
| minus the crowd's five most bought, same gameweek | −0.3 (−1.4 to 0.5) | +1.2 (−0.6 to 3.3) | +2.9 (−0.4 to 7.0) |
| minus the crowd's five most bought at this deadline | −0.4 (−1.3 to 0.4) | −0.1 (−2.6 to 2.1) | +2.2 (−2.1 to 6.1) |
| minus regular starters in the same position within £0.5m | +1.0 (0.0 to 2.1) | +3.9 (2.1 to 5.8) | +7.9 (4.1 to 11.6) |
| The five owned furthest above the crowd, minus the same regulars | +0.9 (−0.2 to 2.3) | +4.2 (2.0 to 6.2) | +6.8 (5.2 to 8.3) |

Their picks beat a random regular at the same price by a clear margin. So do the crowd's five at this deadline (+1.8, +4.7 and +6.6), which is why the comparison that counts is the one with the crowd.

## D. Are they good, even if we can't use it in time?

The same sums on the team they fielded *in* the gameweek scored. This is public only after the deadline, so nobody can act on it.

| | That gameweek | 3 from it | 5 from it |
| --- | --- | --- | --- |
| Per 10 percentage points owned | +0.16 (0.06 to 0.27) | +0.57 (0.40 to 0.74) | +0.89 (0.68 to 1.08) |
| Per 10 percentage points net bought | +0.18 (−0.37 to 0.64) | +0.76 (−0.21 to 1.72) | +0.87 (−0.56 to 2.44) |
| Their five most bought minus the crowd's five | +0.8 (0.1 to 1.5) | +1.5 (−0.2 to 3.0) | +2.9 (0.0 to 5.5) |

Slightly better than the crowd in the week they buy, mostly gone by the time anyone can see it. They do score more: 1,038 points on average over 16 gameweeks against the game's 858, ahead in 15 of 16. That gap has many parts besides who they own (captains, chips, active teams).

## Was the earlier test weak because of so few managers?

Not mainly. Splitting the 148 into halves and comparing what each half owns gives a correlation of 0.98 (net buying: 0.91). Two groups of 28 still agree at 0.96 (0.81). So 28 managers measure ownership nearly as well as 148. What is short is **gameweeks and different players**, and no number of extra managers fixes that; more seasons do.

## Limits

- One season, 12 deadlines, no double or blank gameweeks.
- No injury flags: FPL keeps no history of them. Some of what the group's ownership "knows" may be news that the site's live figures already include through FPL's chance of playing.
- The crowd's transfers for a past gameweek include moves made right up to the deadline.
- The expected-points model's minutes coefficients were last fitted on data that includes Gameweeks 1 to 12 of this season, which helps it a little here.
- Six main figures were tested (two signals, three horizons), so one clear of zero by luck would not be surprising.

## Running it again

`npm run top-managers:eval` reruns every table above from the files in `.data/deadline-archive`, with no requests to FPL. Worth doing when the season ends. The correlations between halves of the group need single managers' teams, which are not kept, so they can't be rerun.
