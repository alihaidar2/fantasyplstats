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
