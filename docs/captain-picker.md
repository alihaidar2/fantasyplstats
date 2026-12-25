# The captain page

`/tools/captain/` lays out what is known about each likely captain in a visitor's own squad for the next gameweek. Whether it may name one as "the pick" was settled by a test. This section was written and committed before the test was run.

## The test, decided before it was run

**The question.** Does captaining the player with the highest expected points in the squad score more than (a) captaining the squad's most-owned or most-captained player, and (b) the captain the manager really chose? Two earlier looks found no reliable gain ([projections.md](projections.md), [chip-planner.md](chip-planner.md)), but neither chose from real squads.

**The policies.** Each names a captain and a vice-captain from the 15. The vice-captain (the policy's second choice) counts when the captain didn't play a minute. If neither played, the gameweek scores 0. Points are the player's own, counted once: that is what an armband adds. A Triple Captain counts the same.

| Policy | Captain |
| --- | --- |
| **Expected** | The highest expected points for the gameweek, from the site's model as it is, with only what was known at the deadline (`asOfInput`) |
| **Owned** | The most-owned player in the squad, whatever his position |
| **Attacker** | The most-owned midfielder or forward. A fairer rival than Owned, whose first choice can be a cheap defender nobody captains |
| **Crowd** (2026/27 only) | The game's most-captained player that gameweek (FPL's `most_captained`) if he is in the squad, otherwise as Attacker |
| **Manager** (2026/27 only) | The captain and vice-captain the manager really named |

Ties go to the higher ownership, then the lower id.

**The squads.**

- **This season, real squads:** the tracked managers' 15 at each deadline, Gameweeks 5 to 16 of 2026/27, Free Hit teams included. This is the clean part: the minutes model has never seen this season.
- **Three past seasons, drawn squads:** nobody's real squads are recorded, so for each of Gameweeks 5 to 38 of 2023/24, 2024/25 and 2025/26, 200 squads are drawn at random with each player's chance in proportion to his ownership (2-5-5-3, three a club, £100.0m at that week's prices, players with a match that gameweek). The minutes trees and the priors were fitted on these seasons, which flatters Expected. So it is run twice, with the trees and with the linear minutes model of `rules-1`, whose few numbers can't memorise much.

**The measure.** Mean points a gameweek of Expected minus each other policy, with a 95% interval from resampling gameweeks (squads in one gameweek share their results, so squads aren't resampled). A first look at how often the two captains differ, and how often the change did better, worse or the same, is reported beside it.

**The rule.** The page may name or rank anyone as the pick only if all of these hold:

1. This season, on real squads, the intervals of Expected minus Owned, minus Attacker and minus Crowd are all wholly above zero.
2. In the past seasons, on drawn squads, the intervals of Expected minus Owned and minus Attacker are wholly above zero, with both minutes models.

Otherwise the page shows the evidence side by side and recommends nobody. It may put the candidates in order of expected points if it says that this is the order and says what this test found. Twelve gameweeks can only show a large gain, so failing part 1 isn't proof that there is none; it is still a reason not to claim one. Expected minus Manager is reported either way and decides nothing.

Nothing is tuned after the run: not the policies, the gameweeks, the draws or the rule.

## The result

Run on 24 December 2026, after the section above was committed. Points a gameweek, 95% intervals from resampling gameweeks. The files are in `evals/captain/`.

**This season, real squads** (336 squads, 12 gameweeks):

| Captain | Points a gameweek | Expected minus it | Different captain | Then better / worse / same |
| --- | --- | --- | --- | --- |
| Expected | 5.77 (3.71 to 8.00) | | | |
| Owned | 6.75 (4.77 to 8.89) | −0.97 (−2.33 to +0.24) | 21% | 17% / 83% / 0% |
| Attacker | 6.73 (4.73 to 8.89) | −0.96 (−2.33 to +0.25) | 21% | 14% / 83% / 3% |
| Crowd | 6.73 (4.73 to 8.89) | −0.96 (−2.33 to +0.25) | 21% | 14% / 83% / 3% |
| Manager | 6.86 (4.66 to 9.10) | −1.08 (−2.58 to +0.27) | 33% | 18% / 69% / 13% |

**Past seasons, drawn squads** (20,400 squads, 102 gameweeks):

| | Minus Owned | Minus Attacker |
| --- | --- | --- |
| With the published minutes trees | +0.56 (+0.20 to +0.89) | +0.46 (+0.10 to +0.81) |
| With the linear minutes model | +0.57 (+0.22 to +0.92) | +0.48 (+0.11 to +0.84) |
| 2023/24 alone, trees | +0.15 (−0.60 to +0.88) | −0.16 (−0.89 to +0.57) |
| 2024/25 alone, trees | +0.62 (+0.14 to +1.08) | +0.55 (+0.07 to +1.01) |
| 2025/26 alone, trees | +0.90 (+0.40 to +1.43) | +1.00 (+0.53 to +1.50) |

**Part 1 of the rule fails and part 2 holds, so the page recommends nobody.** It orders the candidates by expected points, says that it does, and says what the test found.

How to read it:

- **This season is really a handful of matches.** The same forward was the most-owned player in nearly every squad, and in seven of the twelve gameweeks Expected named him in every squad too. Most of the difference comes from three gameweeks: 10 (Expected gained 6 in ten squads), 12 (lost 7 in 27) and 13 (lost 6 in 25). It neither proves a loss nor hides a proven gain.
- **The past seasons are flattering.** The minutes trees and the priors were fitted on them. The linear model gives the same answer, which speaks against memorised minutes, but its numbers and the priors come from those seasons as well.
- **The past squads are nobody's.** They are drawn by ownership, so their most-owned player is a less careful choice than a real manager's captain. In real squads the two policies named different captains half as often (21% against 47%).
- **No injury flags** in either part, because FPL keeps no history of them. On the site a flagged player's expected points are cut, which could help the figure; that is untested.
- With the linear minutes model this season gives −0.42 (−1.79 to +0.60) against Owned. It wasn't part of the rule.

The rule's first part can be met only with many more gameweeks. Run it again when the season is over: `npx tsx scripts/eval-captain.ts --to 38`. If both parts hold, `CAPTAIN_TEST.mayRecommend` changes with the figures (a unit test works it out from the files in `evals/captain/`), and the page's wording must be rewritten with it.

## The page

| Part | Where from |
| --- | --- |
| Squad | The squad planner's saved squad, planned transfers included, or a team imported by id (saved the same way, with Undo). Without either, the most-owned legal 15, labelled as an example |
| Order | The XI with the most expected points (`lineupOf`), by expected points, then the rest of the squad. By ownership when the site has no expected points |
| Expected points, start chance, ownership, flags | `/tools/data.json`, with FPL's newer flags over it (`applyNews`) |
| Opponent, penalties, last five matches, tracked managers' captains, creators' captains | `/tools/captain/data.json` (`src/lib/captain-pages.ts`), about 10 KB gzipped |

- **Goals conceded** are the opponent's at the venue of the match and overall, from the results. Expected goals conceded are left out when FPL's figures don't add up (`teamXgc`).
- **Creators** are listed only for the gameweek being chosen for, by name, linked to the episode, marked final or provisional. Their words stay in the calls file.
- **Tracked managers' captains** are those of the last deadline, not the next.
- `src/lib/stats/captain.ts` has the sums, `src/components/features/tools/captain-picker.tsx` the page, `scripts/captain-eval.ts` and `eval-captain.ts` the test.
