# Transfer ideas: what the weights rest on

The rules in `src/lib/stats/transfer-ideas.ts` were checked against this season's results in December 2026. This page records what was tested, what changed because of it and what did not, so the constants in that file have a source. The test code and data are not in the repository.

## The test

- The real `transferIdeas` function was run on the planner's data as it stood before each deadline from Gameweek 5 to Gameweek 15 of 2026/27 (11 gameweeks), for 19 squads a week: the 18 tracked elite managers' squads going into the deadline and a most-owned 15. That is 209 squad-weeks.
- Each idea was scored by the points of the suggested player over the next 1, 3 and 5 gameweeks, minus three things: the player it sells, the average regular starter in the same position within £1.0m below the sold player's price, and the player with the most net transfers in that week who was a legal replacement.
- Numbers in brackets are 95% intervals from resampling whole gameweeks. An interval that includes zero means "not shown".

## What changed, and why

| Change | In the rules? | Evidence |
|---|---|---|
| Elite ownership in the ranking (`IN_WEIGHTS.elite = 3`, share of the tracked managers who own him) | Yes | Top idea against a same-price regular: +0.9 (0.1 to 1.7), +1.3 (0.2 to 2.6) and +1.6 (0.0 to 3.4) points over 1, 3 and 5 gameweeks. All ideas against the player sold: +0.3 (−0.3 to 1.1), +1.4 (0.3 to 2.4), +2.3 (0.7 to 3.7). |
| A hard run alone comes after every other idea | Yes | Players whose only problem was a hard run went on to score as much as same-price regulars: selling them was worth +0.5 (−0.4 to 1.3), +0.3 (−1.2 to 2.1), +1.4 (−1.2 to 4.1). For players with another problem it was worth +1.0 (−0.4 to 2.2), +2.6 (1.1 to 4.3), +3.6 (2.0 to 5.0). The swaps were still good ones, because the replacements did well, so they are kept and listed last. Leaving them out was tested too: see below. |
| The crowd's buying (net transfers in since the last deadline) | Shown as a reason only | Weights of 1, 2, 3, 4, 6, 8 and 12 were tried on top of elite ownership, the weight picked on ten gameweeks and scored on the eleventh. All ideas against the player sold: +0.3 (−0.5 to 1.2), +0.9 (−0.2 to 1.8), +0.6 (−1.5 to 2.4). Top idea: 0.0 (−0.9 to 0.9), −0.1 (−1.5 to 1.2), 0.0 (−2.2 to 2.3). Not shown to help. |
| Minutes in the club's last 3 matches instead of season starts | Shown as a reason only | Used for "few starts", for who counts as a regular and in the ranking, all ideas against the player sold moved by −0.9 (−2.0 to 0.0), −0.5 (−1.0 to 0.0), −1.1 (−2.1 to −0.1). In the ranking alone, against a same-price regular: −0.3 (−1.3 to 0.3), −0.4 (−0.8 to −0.1), −0.8 (−1.3 to −0.2). For "few starts" alone it changed 4 ideas in 671. Four matches instead of three did no better. |
| The site's expected points (`src/lib/stats/projections/`): the three-gameweek figure of the player coming in | Shown as a reason and a marker only | Tried as a part of the ranking with weights of 1, 2, 3, 4, 6, 8 and 12, the weight picked on the other gameweeks and scored on the one left out (it picked 3 nearly every time). All ideas against the player sold: +0.2 (0.0 to 0.5), 0.0 (−0.3 to 0.3), +0.5 (−0.1 to 1.3). The first idea: −0.3 (−0.5 to −0.1), −0.2 (−1.2 to 0.4), +0.5 (−0.8 to 1.8). Not shown to help, and the first idea got a little worse in the next gameweek. See "Expected points" below. |
| The other weights (form 4, fixtures 3, starts 2, value 1; the order of the problems) | Unchanged | An earlier grid over them found no weights that held up when picked on some gameweeks and scored on the others. |

## Before and after

Points of the suggested player minus each comparison. "Before" is the rules as they were; "after" is what the site does now: elite ownership in the ranking, and ideas for a hard run alone listed last.

**All ideas**

| | Ideas | Next gameweek | Next 3 | Next 5 |
|---|---|---|---|---|
| Before, against the player sold | 788 | +0.9 (−0.5 to 2.2) | +2.7 (−0.1 to 5.3) | +2.6 (−1.8 to 6.8) |
| After | 671 | +1.3 (0.0 to 2.6) | +4.1 (1.9 to 6.2) | +5.0 (1.7 to 8.6) |
| Before, against a same-price regular | | +0.5 (−0.5 to 1.5) | +2.7 (0.0 to 5.2) | +3.6 (−0.8 to 7.8) |
| After | | +0.8 (−0.1 to 1.6) | +3.7 (1.4 to 5.6) | +4.4 (0.8 to 7.5) |
| Before, against the most-bought player | | −1.2 (−2.4 to −0.1) | −1.7 (−3.3 to −0.1) | −3.2 (−6.1 to −0.2) |
| After | | −0.9 (−1.7 to −0.1) | −1.1 (−2.4 to 0.0) | −2.0 (−4.0 to −0.3) |

**The first idea only**

| | Next gameweek | Next 3 | Next 5 |
|---|---|---|---|
| Before, against the player sold | +1.7 (0.2 to 3.0) | +2.6 (0.1 to 5.3) | +0.1 (−5.1 to 4.8) |
| After | +1.5 (−0.5 to 3.2) | +4.7 (1.4 to 7.6) | +3.7 (−2.5 to 9.1) |
| Before, against a same-price regular | +0.7 (−0.8 to 2.3) | +3.3 (−0.4 to 6.8) | +3.9 (−1.1 to 8.6) |
| After | +1.2 (0.1 to 2.5) | +4.5 (2.4 to 6.6) | +4.8 (1.4 to 8.2) |
| Before, against the most-bought player | −1.0 (−2.8 to 0.9) | −1.6 (−3.8 to 0.2) | −4.0 (−7.8 to −0.8) |
| After | −0.7 (−2.0 to 0.4) | −0.8 (−2.3 to 0.6) | −2.3 (−4.8 to 0.2) |

After minus before, gameweek by gameweek, all ideas against the player sold: +0.5 (−0.2 to 1.2), +1.5 (0.4 to 2.6), +2.5 (0.8 to 4.0).

The most-bought player in the position still beats the ideas. Part of that is the test: see the caveats.

### The hard-run rule: two variants were tested

Both have elite ownership in the ranking. In both, a hard run next to another problem counts as before.

**Left out**: a player with nothing but a hard run is not suggested at all.

| All ideas (361) | Next gameweek | Next 3 | Next 5 |
|---|---|---|---|
| Against the player sold | +1.0 (−0.8 to 2.9) | +3.7 (0.9 to 7.2) | +4.1 (0.1 to 9.5) |
| Against a same-price regular | +0.5 (−0.6 to 1.7) | +2.8 (0.5 to 5.1) | +3.5 (0.0 to 7.4) |
| Against the most-bought player | −1.1 (−2.2 to −0.1) | −2.1 (−3.5 to −0.9) | −3.0 (−5.2 to −0.7) |
| First idea, against the player sold | +1.1 (−0.9 to 2.9) | +3.9 (0.6 to 6.7) | +2.3 (−3.9 to 7.3) |

**Listed last** (what the site does): he is suggested after every idea with another problem. The figures are the "after" rows above.

Why listed last:

- The outcomes can't be told apart. Listed last minus left out, all ideas against the player sold: 0.0 (−0.5 to 0.5), +0.1 (−1.4 to 1.5), +0.4 (−1.6 to 2.5). The first idea: +0.2 (−0.1 to 0.7), +0.8 (−0.1 to 2.1), +1.0 (0.1 to 2.5).
- The swaps that leaving out drops were good ones: +1.4 (0.3 to 2.5), +4.4 (2.1 to 6.0) and +5.7 (1.7 to 8.7) against the player sold. That came from the replacement doing well, not from the sold player doing badly, which is what the panel now says under those ideas.
- Leaving them out empties the panel for well-kept squads. In the test, 35 of 209 squad-weeks got no idea and the median was 2; listed last, 4 got none and the median is 3. On the live data of 23 December 2026, 15 of the 28 tracked managers' squads got no idea when left out, 8 listed last and 5 under the old rules; 200 squads drawn at random by ownership averaged 2.8, 3.2 and 3.3 ideas.
- Against suggesting hard runs first, as the old order did, listing them last scored +0.1 to +0.2 better at every horizon against all three comparisons (intervals from −0.1 to +0.7).

## Expected points: shown, not ranked

Run on 23 December 2026, on the same 209 squad-weeks, with the rules as the site has them ("after" above: 671 ideas, the same figures to the decimal). Each player's expected points were worked out walk-forward: for each deadline the site's model (`asOfInput` and `project` in `src/lib/stats/projections/`) was run on only the matches played before it. The figure used is the published three-gameweek one, in which the second gameweek counts 0.85 and the third 0.8.

**In the ranking.** A replacement's three-gameweek expected points, as a share of the best in his position, were added to his score with a weight.

| Weight 3 minus the site's rules, gameweek by gameweek | Next gameweek | Next 3 | Next 5 |
|---|---|---|---|
| All ideas, against the player sold | +0.2 (0.0 to 0.5) | +0.3 (0.0 to 0.6) | +0.8 (0.1 to 1.6) |
| All ideas, against a same-price regular | +0.2 (0.0 to 0.5) | +0.3 (−0.1 to 0.7) | +1.1 (0.2 to 2.1) |
| All ideas, against the most-bought player | +0.1 (−0.1 to 0.3) | +0.2 (−0.1 to 0.5) | +0.7 (0.1 to 1.5) |
| First idea, against the player sold | −0.2 (−0.5 to 0.0) | −0.2 (−1.1 to 0.4) | +0.5 (−0.8 to 1.8) |
| First idea, against a same-price regular | −0.2 (−0.5 to 0.0) | −0.2 (−1.1 to 0.4) | +0.6 (−0.8 to 1.8) |

Weight 3 is the best of the seven, chosen after seeing them all, so its row flatters it. With the weight picked on the other gameweeks (the one with the best three-gameweek figure for all ideas against the player sold): all ideas against the player sold +0.2 (0.0 to 0.5), 0.0 (−0.3 to 0.3), +0.5 (−0.1 to 1.3); against a same-price regular +0.3 (0.0 to 0.6), +0.2 (−0.3 to 0.6), +1.1 (0.2 to 2.1); the first idea against the player sold −0.3 (−0.5 to −0.1), −0.2 (−1.2 to 0.4), +0.5 (−0.8 to 1.8). The other weights did no better: none moved all ideas against the player sold by more than +0.5 at one gameweek or +0.3 at three, and at every weight from 2 up the first idea was level or worse over one and three gameweeks. That is not an improvement at one, three and five gameweeks, so `IN_WEIGHTS` is unchanged.

**As a marker.** For the site's 671 ideas, the expected gain is the three-gameweek figure of the player coming in minus the player going out. It averaged +2.8, and what the swaps went on to return followed it (rank correlation 0.34 over three gameweeks):

| Expected gain | Ideas | Next gameweek | Next 3 | Next 5 |
|---|---|---|---|---|
| Below 0 | 107 | −2.1 (−3.6 to −0.2) | −1.5 (−5.5 to 2.9) | −3.9 (−11.0 to 4.2) |
| 0 to 2 | 184 | +1.3 (−0.6 to 2.9) | +1.5 (−1.2 to 4.4) | +4.5 (0.4 to 8.0) |
| 2 to 4 | 195 | +2.6 (1.1 to 4.2) | +6.8 (4.3 to 9.0) | +7.7 (3.0 to 12.1) |
| 4 or more | 185 | +1.8 (−1.2 to 4.4) | +6.8 (1.8 to 11.0) | +8.8 (3.5 to 14.5) |

Points of the suggested player minus the player sold. The 107 ideas the expected points counted against lost points in the next gameweek, and 85 of them were for a hard run, alone or with poor form. So the panel marks an idea whose expected gain is negative, and says when the gain is less than the 4 points a paid transfer costs.

Two ways of acting on the marker were tested and not adopted:

| Against the site's rules, gameweek by gameweek | Next gameweek | Next 3 | Next 5 |
|---|---|---|---|
| Marked ideas left out: all ideas, against the player sold | +0.5 (0.2 to 0.9) | +0.9 (0.1 to 1.8) | +1.6 (0.1 to 3.4) |
| against a same-price regular | +0.2 (0.1 to 0.4) | +0.3 (0.0 to 0.7) | +0.4 (−0.2 to 1.2) |
| against the most-bought player | +0.1 (−0.1 to 0.4) | 0.0 (−0.2 to 0.2) | −0.1 (−0.7 to 0.6) |
| first idea, against the player sold | +0.6 (0.1 to 1.5) | +1.0 (−0.1 to 2.8) | +2.6 (−0.4 to 7.7) |
| Marked ideas listed last: first idea, against the player sold | +0.4 (0.0 to 1.3) | +0.8 (−0.2 to 2.6) | +2.7 (−0.3 to 7.8) |
| first idea, against a same-price regular | −0.2 (−0.7 to 0.1) | −0.5 (−1.5 to 0.1) | −0.2 (−0.8 to 0.4) |

Leaving them out is the nearest to a finding: better against the player sold at all three horizons. But that comparison is partly circular (the model already expected the sold player to outscore the replacement), it isn't shown against the other two comparisons beyond the next gameweek, and it left 12 squad-weeks of 209 with no idea where the site's rules leave 4. It is the first thing to test again when the deadline archive has more gameweeks.

What this run can't say: the walk-forward figures have no injury flags (FPL keeps no history of them), where the site's figures use FPL's chance of playing; the model's minutes coefficients were last fitted on data that includes gameweeks 1 to 12 of this season; and the crowd inputs for a past gameweek include moves made up to the deadline. The caveats below apply too.

## Caveats

- One season and 11 gameweeks. The intervals are wide, and most differences here are inside them.
- No double or blank gameweeks fell in the period, so nothing here says how the rules behave around them. The rules count a blank as 6 in a run's average, where the averages shown on the site count it as 5 (`runAverage` in `src/lib/fpl/transforms.ts`): the 6 is part of the rules that were tested, so it stays until a run with blanks in it supports a change.
- Fixture difficulty is today's rating for every past match. FPL revises its ratings, so the fixtures part of the rules was tested with hindsight.
- Injury and suspension flags are not recorded anywhere. A regular starter who played no minutes in the previous gameweek was treated as doubtful instead.
- The "most-bought" figure for a past gameweek is the net transfers recorded for it, which includes moves made right up to the deadline. The planner sees only the moves made so far, so the crowd's buying looked better in the test than it can be in use. The same applies to the most-bought comparison in the tables.
- 18 of the 19 squads belong to the managers whose ownership is now in the ranking. Their squads are alike (788 ideas were 271 different swaps), and a typical squad may be served less well by their choices.
- The bank was taken as £0.5m for every squad, and prices as list prices.
- Elite ownership was counted from the managers' teams in the previous gameweek, as the site does.

## Running it again

The harness rebuilds the planner's data for each deadline from a snapshot with every player's match history and the tracked managers' teams, runs `transferIdeas` on it and scores the ideas. Nothing in the rules is fitted automatically: a constant changes only when a run like this one supports it, and this page is updated with it. A fair test of fixture difficulty and of the flags needs the tools data file saved at each deadline: the deadline archive keeps it from Gameweek 17 of 2026/27, with the expected points in it from the first capture after they were added.
