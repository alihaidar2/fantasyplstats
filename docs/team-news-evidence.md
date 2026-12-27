# Team news: the evidence

The test of how much of the minutes gap free team news could close, run on 26 December 2026 to the plan in [team-news-plan.md](team-news-plan.md), which was committed before any result was looked at. The script is [`evals/team-news/run.py`](../evals/team-news/README.md) and every figure below is in `evals/team-news/results.json`. Nothing on the site changed.

Brackets are 95% intervals from 2,000 resamples of gameweeks. "Rank correlation" is between expected and actual points among relevant players, per gameweek. "The gap" is the distance from the shipped model to the same model told the real minutes.

## The short version

```mermaid
flowchart LR
  G["The gap<br>0.53 to 0.77"] --> F["Flagged players<br>23% at most"]
  G --> U["Unflagged players<br>84%"]
  F --> F1["The site's flag rule<br>already takes 14%"]
  U --> U1["Regulars left out<br>with no flag: 44%"]
  U --> U2["Players the model had<br>between 30% and 70%: 36%"]
  U --> U3["Fringe players who<br>started: 13%"]
```

- FPL's flags are worth having, and the site's present rule (multiply by FPL's chance of playing) is now tested: it passes. It closes about 14% of the gap.
- Fitting the adjustment instead of multiplying is no better. The news text adds nothing to the flag for the next gameweek.
- About five sixths of the gap is in players FPL had not flagged. No flag can reach it.
- Cup and European matches in midweek: on average a regular who played an hour in midweek starts the next league match as often as the model already says. Inputs built from those matches failed the rule.

## The deadlines used

The plan's price check kept 67 deadlines: 25 of 2024/25 (gameweeks 13 to 38 without 34), 27 of 2025/26 (12 to 38) and 15 of 2026/27 (2 to 16); 50,450 player-matches. A third of those rows are flagged players, most of them long gone from their clubs; among relevant players 13.5% of rows are flagged. The flags are as FPL showed them at the dataset's last update before each deadline, which the price check puts after the last nightly price change: some hours before the deadline, not at it.

## Part A: where the gap is

| Forecast | Rank correlation | Share of the gap |
| --- | --- | --- |
| Shipped model, no flags | 0.534 | |
| Truth everywhere | 0.773 | 100% |
| Truth for flagged players only | 0.588 | 23% (20 to 25) |
| Truth for unflagged players only | 0.734 | 84% (82 to 85) |
| ... unflagged, model start chance 70% or more | 0.639 | 44% (41 to 47) |
| ... unflagged, 30% to 70% | 0.619 | 36% (33 to 38) |
| ... unflagged, under 30% | 0.564 | 13% (11 to 14) |

The shares overlap a little (23 + 84 is over 100), as the plan said they might.

Of 11,662 player-matches the model gave a start chance of 70% or more, 1,483 were not starts, and 229 of those (15%) carried a flag. Unflagged regulars started 88.9% of the time against a forecast of 87.0%; flagged ones 31.4% against 82.8%.

What happened by flag, and what the model said without it:

| Flag | Player-matches | Model's start chance | Started | Played |
| --- | --- | --- | --- | --- |
| None | 33,683 | 40.8% | 42.7% | 58.6% |
| 75% | 985 | 33.8% | 29.4% | 49.0% |
| 50% | 368 | 16.7% | 9.5% | 29.1% |
| 25% | 462 | 11.6% | 1.3% | 5.6% |
| 0%, injured | 4,255 | 8.5% | 0.2% | 1.0% |
| 0%, suspended | 296 | 38.5% | 0.7% | 1.0% |
| 0%, unavailable or gone | 10,401 | 1.2% | 0.0% | 0.1% |

## Part B: using the flags

Scored on the 55 deadlines after the first 12 (41,912 player-matches).

| Comparison | Start Brier | Rank correlation | Best XI, points a gameweek | Rule |
| --- | --- | --- | --- | --- |
| 1. The site's rule against no flags | −0.0043 (−0.0050 to −0.0036) | +0.034 (+0.028 to +0.040) | +0.6 (−0.1 to +1.4) | **Helps** |
| 2. Fitted adjustment against no flags | −0.0043 (−0.0051 to −0.0036) | +0.030 (+0.025 to +0.036) | +0.1 (−1.3 to +1.3) | |
| 2 against 1 | 0.0000 (−0.0001 to +0.0002) | −0.003 (−0.004 to −0.003) | −0.5 (−1.7 to +0.3) | Doesn't help |
| 3. With the news text, against 2 (30 deadlines) | 0.0000 (0.0000 to 0.0000) | 0.000 (−0.0002 to +0.0002) | | Doesn't help |

- The site's rule takes the rank correlation from 0.529 to 0.562 on these deadlines, **14% of the gap (12 to 16)**, against the 23% that certain knowledge of every flagged player would give. The best XI's gain is not clear of zero.
- The fitted adjustment is no better at starts and slightly worse at ranking. Multiplying is kept.
- For the next gameweek the text says nothing the flag doesn't. A player ruled out whose text gives a return date on or before the match played 9% of the time (70 rows), one with a later date 0.5%, one with "unknown return" 1%.

`docs/projections.md` calls the multiplication untested. It no longer is, for the next gameweek.

## Part C: midweek matches

The 37 gameweeks with cup and European minutes (26,396 player-matches; 22% of them within 4 days after a club's cup or European match).

Players the model gave 70% or more:

| In the midweek match | Player-matches | Model | Started | Started minus model |
| --- | --- | --- | --- | --- |
| Club had none | 4,787 | 86.9% | 88.5% | +0.3 to +3.0 points |
| Did not play | 418 | 87.5% | 88.5% | −3.1 to +4.0 |
| Under 60 minutes | 388 | 86.3% | 92.8% | +3.6 to +9.5 |
| 60 minutes or more | 665 | 88.0% | 87.7% | −3.1 to +2.1 |

- A regular who played an hour or more in midweek started the next league match as often as the model said. The one clear signal is the other way: a regular who came on or went off early in midweek is a little likelier to start.
- **Bound.** Truth for every player of a club that played in midweek: 26% of the gap (17 to 35). That is about those rows' share of all rows (22%), so the surprises are not concentrated after midweek matches. Truth only for those who played 60 minutes or more in midweek: 13% (8 to 18).
- **Fitted** (25 gameweeks after the first 12): start Brier +0.00002 (−0.0003 to +0.0003), rank correlation +0.0009 (+0.0001 to +0.0017), best XI +0.3 (−2.8 to +3.2). The Brier score did not improve, so by the rule it **doesn't help**.

This agrees with the minutes study, which found nothing in congestion measured from league matches alone, and answers the guess it ended on: the missing cup and European dates were not hiding much.

## Part D: described only

**Two gameweeks ahead.** The share of players who appeared in the gameweek after next, over the share of their last five club matches they had appeared in, beside the multiplier the site's "halve the doubt" rule applies:

| Flag before the deadline | Players | Played next gameweek | Played the one after | That, over their usual rate | The site's multiplier |
| --- | --- | --- | --- | --- | --- |
| None | 30,906 | 59% | 57% | 1.03 | 1 |
| 75% | 914 | 49% | 63% | 1.03 | 0.875 |
| 50% | 342 | 30% | 48% | 1.23 | 0.75 |
| 25% | 416 | 6% | 19% | 0.74 | 0.625 |
| 0%, injured | 3,997 | 1% | 7% | 0.37 | 0.5 |
| ... text: back on or before the next gameweek | 109 | | 12% | 0.71 | 0.5 |
| ... text: a later date | 857 | | 11% | 0.38 | 0.5 |
| ... text: unknown return | 1,482 | | 5% | 0.32 | 0.5 |
| 0%, suspended | 278 | 1% | 51% | 0.75 | 0.5 |

The usual rate is a rough yardstick (an injured player's last five already include missed matches), and the site treats dated bans separately, so this decides nothing. It suggests the rule is too hard on 50% and 75% doubts a gameweek later and too soft on long injuries, and that the text's date matters there. That is worth its own test, on the same data.

**After an international break** (9 gameweeks): start Brier 0.0849 against 0.0792 elsewhere. A little worse; no interval was planned and none is claimed.

## Did the work keep to the plan?

Yes, with these departures:

1. **A bug in the first run of Part C.** The 2026/27 cup and European kickoff times are written without a time zone and were dropped, so the first run saw 2025/26's midweek matches only. The date reading was fixed and Part C run again; nothing else changed. The first run's figures are in `results-first-run.json`: the bound was 14% (6 to 23) of the gap with 12% of rows after a midweek match, and the fitted inputs gave rank correlation −0.0001 (−0.0006 to +0.0004). Both runs fail the rule.
2. The plan said "about" 25, 27 and 15 deadlines; the check gave exactly those.
3. The best XI was not scored for the text variant (the plan asked for it for variants 1 and 2 only).

## Caveats

- The flags are some hours old. At the deadline itself FPL's flags may say a little more; the deadline archive (from Gameweek 17) will show how fast they change in the last 72 hours.
- The dataset has no time for each news item, so the age of news was not tested.
- August to October of 2024 and 2025 are missing: the dataset's rows for those weeks were written too early in the week, and the plan's check left them out.
- 2025/26 and 2026/27 are the seasons the minutes model was last tested on, not fitted on; 2024/25 is one it was developed on. The flags were never part of either.
- The cup and European minutes in the dataset come from a third-party site, were used here only to measure, and cover 37 gameweeks.
- The bounds replace forecasts with what happened, which no source can do. They say where the gap is, not what can be won.
