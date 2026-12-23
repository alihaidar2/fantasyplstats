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
| A hard run alone is not a reason to sell | Yes | Players whose only problem was a hard run went on to score as much as same-price regulars: selling them was worth +0.5 (−0.4 to 1.3), +0.3 (−1.2 to 2.1), +1.4 (−1.2 to 4.1). For the players still suggested it was worth +1.0 (−0.4 to 2.2), +2.6 (1.1 to 4.3), +3.6 (2.0 to 5.0). See the note below: this halves the list without making the rest better. |
| The crowd's buying (net transfers in since the last deadline) | Shown as a reason only | Weights of 1, 2, 3, 4, 6, 8 and 12 were tried on top of elite ownership, the weight picked on ten gameweeks and scored on the eleventh. All ideas against the player sold: +0.3 (−0.5 to 1.2), +0.9 (−0.2 to 1.8), +0.6 (−1.5 to 2.4). Top idea: 0.0 (−0.9 to 0.9), −0.1 (−1.5 to 1.2), 0.0 (−2.2 to 2.3). Not shown to help. |
| Minutes in the club's last 3 matches instead of season starts | Shown as a reason only | Used for "few starts", for who counts as a regular and in the ranking, all ideas against the player sold moved by −0.9 (−2.0 to 0.0), −0.5 (−1.0 to 0.0), −1.1 (−2.1 to −0.1). In the ranking alone, against a same-price regular: −0.3 (−1.3 to 0.3), −0.4 (−0.8 to −0.1), −0.8 (−1.3 to −0.2). For "few starts" alone it changed 4 ideas in 671. Four matches instead of three did no better. |
| The other weights (form 4, fixtures 3, starts 2, value 1; the order of the problems) | Unchanged | An earlier grid over them found no weights that held up when picked on some gameweeks and scored on the others. |

## Before and after

Points of the suggested player minus each comparison. "Before" is the rules as they were; "after" is with elite ownership in the ranking and hard runs alone no longer suggested.

**All ideas**

| | Ideas | Next gameweek | Next 3 | Next 5 |
|---|---|---|---|---|
| Before, against the player sold | 788 | +0.9 (−0.5 to 2.2) | +2.7 (−0.1 to 5.3) | +2.6 (−1.8 to 6.8) |
| After | 361 | +1.0 (−0.8 to 2.9) | +3.7 (0.9 to 7.2) | +4.1 (0.1 to 9.5) |
| Before, against a same-price regular | | +0.5 (−0.5 to 1.5) | +2.7 (0.0 to 5.2) | +3.6 (−0.8 to 7.8) |
| After | | +0.5 (−0.6 to 1.7) | +2.8 (0.5 to 5.1) | +3.5 (0.0 to 7.4) |
| Before, against the most-bought player | | −1.2 (−2.4 to −0.1) | −1.7 (−3.3 to −0.1) | −3.2 (−6.1 to −0.2) |
| After | | −1.1 (−2.2 to −0.1) | −2.1 (−3.5 to −0.9) | −3.0 (−5.2 to −0.7) |

**The first idea only**

| | Next gameweek | Next 3 | Next 5 |
|---|---|---|---|
| Before, against the player sold | +1.7 (0.2 to 3.0) | +2.6 (0.1 to 5.3) | +0.1 (−5.1 to 4.8) |
| After | +1.1 (−0.9 to 2.9) | +3.9 (0.6 to 6.7) | +2.3 (−3.9 to 7.3) |
| Before, against a same-price regular | +0.7 (−0.8 to 2.3) | +3.3 (−0.4 to 6.8) | +3.9 (−1.1 to 8.6) |
| After | +0.8 (−0.3 to 2.0) | +3.6 (1.5 to 5.9) | +4.1 (0.5 to 8.0) |
| Before, against the most-bought player | −1.0 (−2.8 to 0.9) | −1.6 (−3.8 to 0.2) | −4.0 (−7.8 to −0.8) |
| After | −0.8 (−2.1 to 0.4) | −1.2 (−2.6 to 0.3) | −2.8 (−5.2 to −0.5) |

The most-bought player in the position still beats the ideas. Part of that is the test: see the caveats.

### The hard-run rule on its own

With elite ownership in the ranking and hard runs alone still suggested, there were 671 ideas (a median of 3 a squad; 4 squad-weeks of 209 had none). Without them there are 361 (a median of 2; 35 squad-weeks have none, 56 have one).

On the live data of 23 December 2026 (few clubs had a hard run), 15 of the 28 tracked managers' squads got no idea, against 5 under the old rules; 200 squads drawn at random by ownership averaged 2.8 ideas, against 3.3, and 6 of them got none. Well-kept squads will often see an empty list with their hard runs listed under it.

The ideas that remain are as good against the player sold and no better against the other two comparisons. The differences, per gameweek, are +0.1 (−0.3 to 0.6), +0.1 (−1.3 to 1.4) and −0.2 (−2.3 to 1.7) against the player sold; 0.0 (−0.7 to 0.6), −0.6 (−1.6 to 0.4) and −0.3 (−2.0 to 1.2) against a same-price regular; +0.2 (−0.4 to 0.8), −0.7 (−1.7 to 0.1) and −0.5 (−1.8 to 0.9) against the most-bought player.

The swaps that were dropped were not bad swaps: they gained +1.4 (0.3 to 2.5), +4.4 (2.1 to 6.0) and +5.7 (1.7 to 8.7) against the player sold. That came from the replacement doing well, not from the sold player doing badly. So the rule is right about who to sell and costs some good buys. Listing hard-run players last instead of leaving them out scored +0.1 to +0.2 better than suggesting them first at every horizon (intervals from −0.1 to +0.4), and is the alternative if the shorter list proves too short.

## Caveats

- One season and 11 gameweeks. The intervals are wide, and most differences here are inside them.
- No double or blank gameweeks fell in the period, so nothing here says how the rules behave around them.
- Fixture difficulty is today's rating for every past match. FPL revises its ratings, so the fixtures part of the rules was tested with hindsight.
- Injury and suspension flags are not recorded anywhere. A regular starter who played no minutes in the previous gameweek was treated as doubtful instead.
- The "most-bought" figure for a past gameweek is the net transfers recorded for it, which includes moves made right up to the deadline. The planner sees only the moves made so far, so the crowd's buying looked better in the test than it can be in use. The same applies to the most-bought comparison in the tables.
- 18 of the 19 squads belong to the managers whose ownership is now in the ranking. Their squads are alike (788 ideas were 271 different swaps), and a typical squad may be served less well by their choices.
- The bank was taken as £0.5m for every squad, and prices as list prices.
- Elite ownership was counted from the managers' teams in the previous gameweek, as the site does.

## Running it again

The harness rebuilds the planner's data for each deadline from a snapshot with every player's match history and the tracked managers' teams, runs `transferIdeas` on it and scores the ideas. Nothing in the rules is fitted automatically: a constant changes only when a run like this one supports it, and this page is updated with it. A fair test of fixture difficulty and of the flags needs the tools data file saved at each deadline, which the site doesn't do yet.
