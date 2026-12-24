# Rotation planner: the rules, and whether rotating paid off

`/fixtures/rotation/` shows which clubs' fixtures fit together, for managers who own two cheap goalkeepers or defenders and start whichever has the easier match. The rules are `src/lib/stats/rotation.ts`, the page's data `rotation-data.ts`, its choices and address `rotation-view.ts`.

## The rules

- **Two measures.** *Clean sheets*: the chance of a clean sheet the site's team strength model gives a club in each match (`fixtureExpectation`, `docs/projections.md`), as a whole percent; a gameweek is worth its matches' chances added up. *Difficulty*: FPL's rating; a gameweek is worth 6 minus the rating, added up over its matches. The page opens on clean sheets, because it rates the club's own defence as well as the opponent. Without fitted team figures (before Gameweek 4, or before the summer check of the model's constants) only difficulty is offered.
- **Who starts.** The club with the gameweek worth more. Level: more home matches, then the better fixtures over the whole stretch, then by name.
- **Blanks and doubles.** A blank is worth nothing, so it is never chosen over a match, and counts as 5 in an average difficulty. A double is two chances.
- **Good and hard.** Good: a clean sheet chance of 25% or better, or difficulty 1 to 2. Hard: under 20%, or difficulty 4 to 5. On 23 December 2026 the chances ran from about 11% to 35% for nine matches in ten, with a median of 23%. A hard week is one in which the started club has only hard matches, or nobody plays.
- **Order.** By clean sheets: the most to expect. By difficulty: the most easy matches, then the lowest average.
- **Regulars.** An hour or more in at least 3 of the last 4 club matches, and not ruled out by FPL's flag. Clubs without one in the position at the price are left out, except the club the visitor fixes.

## Has it paid off?

Run on 24 December 2026 with `npx tsx scripts/eval-rotation.ts --data <folder>`, on the public vaastav/Fantasy-Premier-League archive (not in this repository). It calls the page's own rules.

**The test.** Eight seasons, 2018/19 to 2025/26, each cut into stretches of six gameweeks starting at gameweeks 7, 13, 19, 25 and 31: 40 stretches. At the start of each, using only earlier matches: every pair of regulars from two clubs at or under the price; the clubs' strengths; and the plan of who starts when, then left alone for six gameweeks. "The better one" is the one with more points a match so far. As in FPL, if the starter doesn't play, the other one's points count. Prices are those at the start of the stretch.

**The money.** A second place in the squad can be filled for £4.0m by someone who never plays, so the second player's price above £4.0m is extra. What it would buy elsewhere is the slope of points on price among outfield regulars in the same stretches: 0.46 (0.42 to 0.50) points a gameweek for £1m.

Points a gameweek. Brackets are 95% intervals from resampling whole stretches. The two price limits in the first two columns are the page's own and were fixed before the run.

| | Goalkeepers to £5.0m | Defenders to £4.5m | Goalkeepers to £4.5m | Defenders to £5.0m |
|---|---|---|---|---|
| Pairs | 3,326 | 23,565 | 787 | 51,897 |
| Rotating by clean sheet chance | 3.70 (3.54 to 3.86) | 2.78 (2.65 to 2.90) | 3.48 (3.24 to 3.74) | 2.96 (2.85 to 3.07) |
| Always the better one | 3.51 (3.36 to 3.65) | 2.64 (2.52 to 2.75) | 3.27 (3.06 to 3.49) | 2.81 (2.71 to 2.91) |
| **Gain from choosing by fixture** | **+0.19 (0.13 to 0.25)** | **+0.14 (0.10 to 0.17)** | +0.21 (0.11 to 0.31) | +0.15 (0.12 to 0.19) |
| Extra money in the second player | £0.56m | £0.34m | £0.37m | £0.46m |
| **Gain from choosing, less the money** | **−0.07 (−0.13 to 0.00)** | **−0.02 (−0.05 to 0.02)** | +0.04 (−0.06 to 0.14) | −0.06 (−0.10 to −0.02) |
| The second player standing in when the better one doesn't play | +0.31 (0.25 to 0.37) | +0.37 (0.33 to 0.41) | +0.33 (0.23 to 0.46) | +0.38 (0.34 to 0.41) |
| **Choosing and standing in, less the money** | **+0.24 (0.14 to 0.35)** | **+0.35 (0.29 to 0.40)** | +0.37 (0.22 to 0.54) | +0.31 (0.26 to 0.37) |
| Same money on one dearer regular and a £4.0m non-player | +0.50 (0.07 to 0.93) | +0.12 (−0.31 to 0.53) | +0.18 (−0.27 to 0.64) | +0.24 (−0.18 to 0.67) |
| Gain from choosing by FPL's difficulty | +0.22 (0.15 to 0.31) | +0.14 (0.10 to 0.18) | +0.31 (0.20 to 0.43) | +0.15 (0.11 to 0.18) |
| Clean sheet chance minus FPL's difficulty | −0.04 (−0.09 to 0.01) | −0.01 (−0.04 to 0.03) | −0.10 (−0.21 to −0.01) | 0.00 (−0.02 to 0.03) |

In the "same money" row, a plus means rotating did better than the one dearer player.

For the ten pairs of clubs the page would have listed first: choosing by fixture gained +0.28 (0.14 to 0.43) for goalkeepers and +0.19 (0.10 to 0.28) for defenders, and less the money −0.01 (−0.16 to 0.15) and +0.02 (−0.07 to 0.10).

**What it says**

- Choosing by fixture works, and it is small: a point every five gameweeks for goalkeepers, every seven for defenders.
- That alone is worth about what the second player's extra money buys elsewhere, or a little less. The case for a pair rests on cover: the second player's points in the gameweeks the first doesn't play.
- The two measures can't be told apart overall. FPL's difficulty did slightly better for goalkeepers at £4.5m or less.

**Caveats**

- The archive keeps each season's fixtures as they stood at its end. So difficulty has some hindsight in it (FPL changes ratings during a season), and so do doubles and blanks. In gameweeks where both clubs had exactly one match, choosing by clean sheet chance gained +0.14 (0.07 to 0.21) for goalkeepers and +0.12 (0.08 to 0.16) for defenders.
- Cover is overstated: past injury flags aren't in the archive, so some of the regulars were known to be out at the start of a stretch, and a manager would replace a player with a long injury. For a defender, other substitutes on the bench would give some of that cover anyway.
- The value of money is an average across outfield players; a manager may do better or worse with it.
- Pairs in one stretch share players, so the stretch is the unit, not the pair. Resampling whole seasons instead gives nearly the same intervals for the gains from choosing.
- The plan was fixed for six gameweeks. Looking again each week, as a manager would, was not tested, and nor were threes.

Change the figures on the page (`EVIDENCE` in `src/app/fixtures/rotation/page.tsx`) only with a new run.
