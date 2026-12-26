# Best plan: the transfer solver

The squad planner's "Best plan" panel finds the transfers, line-ups and captains over the next one to six gameweeks with the most expected points for your squad, bank and free transfers, and can put a Wildcard in one of those gameweeks. For one to three gameweeks without a Wildcard the search is exact. Beyond three, or with a Wildcard, it is a search that isn't proven best ("Beyond three gameweeks"). The expected points it searches over are estimates ([projections.md](projections.md)). Whether following the plans helps has been tested three times, and the panel says what the tests found: the first, of one move then nothing, showed nothing ("Does following it help?"); the second, of planning again every week for six gameweeks, found the plans ahead of never making a transfer and behind the managers' own transfers, with three gameweeks ahead of six and one ahead of both ("Six gameweeks and a Wildcard: what happened"); the third, on three earlier seasons, found one gameweek behind three, though not clearly, so the panel starts on three ("One gameweek or three: what happened").

```mermaid
flowchart LR
  P["Planner: squad, bank,<br>free transfers, options"] --> I["best-plan.ts<br>the solver's input"]
  D["/tools/data.json<br>expected points by gameweek"] --> I
  I -->|"on 'Find the best plan'"| W["Web Worker"]
  W --> S["transfer-solver.ts<br>the problem and the plan"]
  S <--> X["transfer-search.ts<br>the exact search:<br>1 to 3 gameweeks"]
  W --> L["transfer-long.ts<br>4 to 6 gameweeks,<br>or a Wildcard"]
  L --> S
  W --> R["Plan, other first moves,<br>rolling the transfer"]
  R -->|"Apply"| P
```

| File (`src/lib/stats/`) | What it does |
| --- | --- |
| `transfer-plan.ts` | What a plan and an input are, and which inputs can't be planned for. Loaded with the page. |
| `transfer-solver.ts` | The problem written out in full, who is worth buying, and a plan worked out from its squads by FPL's rules. |
| `transfer-search.ts` | The search. |
| `transfer-long.ts` | The search for four to six gameweeks and for a plan with a Wildcard. Not exact. |
| `best-plan.ts` | From the planner's state to the solver's input, and from a plan back to the planner. `LONG_PLAN_SHOWN`, `WILDCARD_PLAN_SHOWN`, `LONG_EVIDENCE` and `HORIZON_EVIDENCE` (the second and third tests' figures on the page). |

The expected points are an argument (`PointsByWeek` in `planInput`), so other figures can be planned with: a changed start chance, or someone's own numbers.

The planner does this with "Your view" ([projections.md](projections.md#a-visitors-own-figures-in-the-planner)): the data it hands to `planInput` has the visitor's figures in it, and changing one marks an earlier plan as out of date.

## The problem

The formulation is at the top of `transfer-solver.ts`. In short, maximise over the gameweeks: the XI's expected points, the captain's again, and a tenth of each outfield substitute's, with the second gameweek counting 0.85 and the third 0.8, minus 4 for each paid transfer. Every squad obeys FPL's rules (2-5-5-3, three a club, money carried over, free transfers rolling up to five).

Decisions worth knowing:

- **The bench counts a tenth, the reserve goalkeeper nothing.** Measured on the tracked managers' squads over Gameweeks 5 to 16 of 2026/27 (331 squad-weeks), with the line-up the expected points would pick: automatic substitutions brought in 0.12 of what the three outfield substitutes were expected to score and 0.005 of the reserve goalkeeper's.
- **Prices are list prices**, for buying and selling, as in the rest of the planner. FPL pays only half of a rise.
- **Nobody FPL has flagged is bought**, unless the visitor has raised his figures in Your view. He can be kept.
- **Nothing is saved for later.** Free transfers and money left at the end are worth nothing to the plan, so it spends a free transfer on any gain, however small. That is why rolling the transfer is always shown beside it.
- **Transfers already made in the planner count as made.** The plan carries on from them.
- **Chips.** A Triple Captain or Bench Boost set in the planner counts in the first gameweek. A Wildcard can be asked for in any gameweek of the plan ("Beyond three gameweeks"). A Free Hit isn't planned for, and the panel says so.
- **More than three from a club** can be left by a player's real-life move. Such a squad is planned for like any other, by every search ("More than three from a club").
- **Equal plans.** The fewest transfers win, then the later ones.
- **Other plans** are the best ones with different transfers in the first gameweek, within a point of the best plan, among the players worth buying: a player whom enough others beat on points and price in every gameweek isn't one (`worthBuying` has the proof that the best plan never needs him).

## More than three from a club

When a player changes club in real life, a squad can end up with four from one. [FPL's rule](https://www.premierleague.com/en/news/4536241/what-happens-when-you-have-four-players-from-one-club-in-your-fpl-squad): the squad may stand, but the next transfers have to bring that club back to three. So nothing on the site calls such a squad wrong. What can't be done is a transfer that leaves four.

| Where | What it does |
| --- | --- |
| The exact search (`overLimitCases`) | One search for each gameweek the first transfers could be made in, and one for none: before that gameweek nobody is bought, from it on every limit holds. Each case starts from what the one before it found |
| The longer look (`transfer-long.ts`) | A plan with an `excess` from its first transfers on is unfinished: it is carried on only while that gameweek has room for the sales it still needs |
| A Wildcard, and the chip planner's searches | The squad picked has three from a club at most, whatever the squad was before. So a searched chip can come out below zero: the price of going back to three |
| Transfer ideas | Only the full club's players go out, those with another problem first. Anyone else with a problem is named as waiting |
| The planner | The squad is complete, with a line on what the next transfer has to do. "Keep" and the Best plan wait while the transfers planned leave more than three |
| Import, share links, the captain comparison, the home page's report | Take the squad as it is, with the same line |

Assumptions, because the article speaks of four:

- **Five from a club, or four from each of two.** The site assumes FPL checks the finished squad when transfers are confirmed, so all the sales have to be confirmed together: two for five. With one free transfer that means waiting a gameweek for the second or paying 4 points, and the plans weigh both. If FPL let the club go down one at a time, the plans would still be legal, only later than they need be.
- **A player who leaves the league** (FPL's status `u`) stays on FPL's list under his old club until August and is taken to count towards its three. He isn't bought, is expected to score nothing, and can be sold at his listed price.
- **Transfers already planned in the planner** are part of the same confirmation. While they leave more than three from a club there is nothing to plan on top of them, and the panel says what is missing.

The browser saves player ids and no clubs (squads, plans, watchlist), so a player who moves has his new club's shirt, fixtures and limit as soon as the data does.

How close the longer look gets to the exact search here, on the 28 tracked squads with players moved to their fullest club until it had four or five:

| Players from the club | Free transfers, paid allowed | Same value over three gameweeks | Short by, on average | At worst |
| --- | --- | --- | --- | --- |
| 4 | 1, none | 25 of 28 | 0.02 | 0.33 |
| 4 | 2, none | 18 of 28 | 0.05 | 0.50 |
| 4 | 2, 1 | 21 of 28 | 0.03 | 0.24 |
| 5 | 1, none | 25 of 28 | 0.02 | 0.39 |
| 5 | 2, none | 22 of 28 | 0.05 | 0.45 |
| 5 | 1, 1 | 23 of 28 | 0.02 | 0.29 |
| 5 | 2, 1 | 19 of 28 | 0.06 | 0.67 |

In 24 small random worlds solved by trying everything (one to four gameweeks, a third with a Wildcard) it found the best value in 21, and was 2.8 points short at worst: five from a club, a paid transfer and a Wildcard at once.

## Why a search of our own

HiGHS, an open-source solver (MIT), was tried first as WebAssembly (`highs` 1.16.1).

| | HiGHS in WebAssembly | `transfer-search.ts` |
| --- | --- | --- |
| Download, gzipped | 1.4 MB (4.1 MB unpacked), plus 170 KB of code | 16 KB, loaded only when the button is pressed, plus a few KB of the bundler's own worker code |
| Best plan plus three others, three gameweeks, on the same machine | 0.1 to 2.1 s with 1 free transfer, 1.9 to 13.6 s with 2, 5 to 16 s with 5 (four squads each, after the same narrowing down) | see below |
| Answers | the same | the same |

Its general method was too slow for a phone here, and the problem has a structure that suits a special one. Prices are put on money, places and transfers; at given prices every player can be judged alone, which gives an upper bound on every plan, usually within a point of the best. Any plan near the bound can lose only that little in all, so all such plans can be listed position by position and put together. If the lists would be too long, the problem is split in two and each half gets its own bound. The comments in the file have the detail.

## Is it right?

Checked on 23 December 2026 against an independent model in Python (its own formulation, every player in the game, solved by HiGHS), not kept in the repository. 300 random cases from the live data: a third the tracked managers' real squads, a third drawn by ownership, a third at random; 0 to 5 free transfers, 0 to 4 paid, £0.0m to £4.5m in the bank, one to three gameweeks, limits, players kept and avoided, transfers already made, both chips, and made-up doubles and blanks.

| Check | Result |
| --- | --- |
| Best plan's value | 300 of 300 the same (largest gap under 0.000001 points) |
| Best plan that rolls the first transfer | 300 of 300 the same |
| The next best first moves (every fourth case) | 210 of 210 the same |
| Every plan returned, through a rules checker written separately | all legal, all values right |

`test/transfer-solver.test.ts` adds cases worked out by hand and small random worlds solved by trying everything.

## How long it takes

Processor time on a shared two-core server, for the whole answer (the best plan and the others), the 28 tracked managers' squads, three gameweeks:

| Free transfers, paid allowed | Median | 90% within | Slowest |
| --- | --- | --- | --- |
| 1, none (the usual case) | 0.2 s | 0.4 s | 1.4 s |
| 2, none | 0.2 s | 0.9 s | 5.3 s |
| 3, none | 0.3 s | 1.3 s | 6.1 s |
| 5, none | 0.3 s | 0.5 s | 0.9 s |
| 1, up to 1 | 0.2 s | 0.3 s | 8.6 s |
| 2, up to 2 | 0.3 s | 1.4 s | 11.7 s |

A mid-range phone is perhaps four times slower (not measured): about a second typically, and under 5 seconds in roughly nine cases in ten, but 20 seconds or more in the worst. It runs in a Web Worker, so the page stays usable, and can be cancelled.

**Faster on 25 December 2026, with the same answers.** Most of a hard search went into lists that turned out too long to use, and into tidying up after them. The search now looks one step ahead before taking it, keeps a list in plain memory, and works out what an entry is worth only when a plan is made with it. The order it looks in, and so what it returns, is untouched. Processor time against the version before, each case run by both, one after the other:

| Cases | | Median | 90% within | 99% within | Slowest | All together |
| --- | --- | --- | --- | --- | --- | --- |
| The 28 tracked squads: 1 to 3 gameweeks, 1, 2, 3 and 5 free transfers, 0 to 2 paid (1,008) | before | 0.11 s | 0.42 s | 2.8 s | 14.7 s | 263 s |
| | now | 0.10 s | 0.39 s | 2.7 s | 11.8 s | 228 s |
| Squads drawn by ownership at 96 deadlines of 2023/24 to 2025/26, three gameweeks (384) | before | 0.35 s | 1.2 s | 14.7 s | 39.7 s | 370 s |
| | now | 0.34 s | 0.9 s | 10.1 s | 21.3 s | 286 s |

All 1,392 answers are the same, player for player: the best plan, the other plans and the line-ups. Single timings on a shared machine vary by a third either way; the cases that looked slower were run again, and none was.

**Splitting hard searches sooner: tried, not used.** Lists ten times shorter (10,000 entries) in place of 100,000 were faster on the very worst searches and slower on ordinary ones: 2.2 s became 6.7 s on a tracked squad with three free transfers. Shorter lists only once a search has had to split leave the ordinary ones alone, and brought the slowest from 28 to 17–19 s on the 238 drawn squads tried. But some searches in the middle took longer (4.1 s became 7.2 s), and in one of the 238 a second-choice plan sold a different player in its second gameweek for exactly the same value. The rule was the same answers and nothing ordinary slower, so it isn't in. To try it again, give the two halves in `searchPlans` their own `SearchLimits`.

A search that had split until every player had one way left was dropped without being looked at. With today's limits that takes a very long list at the first look and a first guess that is exactly right; no answer is known to have been wrong. It is looked at now, and a test splits searches into the smallest pieces and compares.

## Does following it help?

The test: before each deadline from Gameweek 5 to 15 of 2026/27, the plan's first-gameweek transfers were made in the real squads of the 28 tracked managers (308 squad-weeks), with only what was known then: the site's expected points worked out walk-forward, each manager's real free transfers, £0.5m in the bank, default options. Then the squad was left alone. A squad's score is what it really earned over the next 1 and 3 gameweeks, with the line-up and captain that the expected points at that deadline would pick and FPL's automatic substitutions, minus paid transfers. Every choice below is scored the same way, so only the transfers differ. Brackets are 95% intervals from resampling gameweeks; one that includes zero means "not shown".

| Points against making no transfer | Transfers a week | Next gameweek | Next 3 |
| --- | --- | --- | --- |
| **The plan** | 2.0 | +1.4 (−0.7 to 3.7) | −0.2 (−3.6 to 3.3) |
| The site's first Transfer idea | 1.0 | +0.4 (−1.2 to 1.9) | +1.8 (−0.9 to 4.1) |
| The managers' own transfers (276 squad-weeks, without Wildcards and Free Hits) | 0.9 | +1.7 (0.1 to 3.4) | +2.5 (−0.3 to 5.6) |

| The plan against | Next gameweek | Next 3 |
| --- | --- | --- |
| The managers' own transfers | −0.1 (−2.3 to 1.8) | −2.9 (−6.7 to 0.9) |
| The first Transfer idea | +1.0 (−1.1 to 3.7) | −2.0 (−5.3 to 1.7) |

**It doesn't beat the simple alternatives.** The plan expected its first moves to add 2.6 points in the next gameweek and 7.2 over three (unweighted). They added 1.4 and −0.2. That is what searching over uncertain estimates does: the players it picks are the ones whose figures are most likely to be too high. A plan's "+8.8" is what the estimates add up to, not what to expect.

Other settings, tried on the same gameweeks:

| | Against no transfer: next, next 3 | Against the plan: next, next 3 |
| --- | --- | --- |
| At most one transfer in the plan | +0.5 (−0.7 to 1.8), +0.5 (−1.7 to 2.8) | |
| Up to 1 paid transfer | +1.1 (−1.1 to 3.5), −0.6 (−4.2 to 3.2) | −0.3 (−0.5 to −0.1), −0.4 (−0.9 to 0.0) |
| Up to 2 paid transfers | +1.1 (−1.1 to 3.5), −0.6 (−4.2 to 3.3) | −0.3 (−0.5 to −0.1), −0.3 (−0.9 to 0.0) |
| One gameweek ahead only | +3.0 (1.1 to 5.0), +2.4 (−2.2 to 7.0) | +1.6 (0.6 to 2.9), +2.6 (0.2 to 5.1) |

Paid transfers did slightly worse, so the default is none. Looking one gameweek ahead did better than three. It is the best of five settings on eleven gameweeks, so it may be luck, and the default hasn't been changed for it. (Tested again since on other seasons, where it did worse: "One gameweek or three".)

What the test can't say:

- One season, 11 gameweeks, no doubles or blanks, and 28 good managers whose squads are alike.
- FPL keeps no history of injury flags. A regular who missed the last gameweek wasn't bought, but the plan could keep an injured player the managers knew about. The site's live figures use FPL's flags.
- Only the first gameweek's transfers were followed. In use, the plan would be made again each week.
- The bank and selling prices are assumed, and the minutes model was last fitted on data that includes Gameweeks 1 to 12.
- The crowd's transfers used by the expected points include moves made up to the deadline.

The figures in the panel are `EVIDENCE` in `src/components/features/tools/best-plan.tsx`. Update them when the test is run again.

## Beyond three gameweeks

`transfer-long.ts` answers when a plan covers four to six gameweeks or has a Wildcard in it. The sum is the exact search's, with the later gameweeks counting 0.7, 0.7 and 0.65 ([projections.md](projections.md#six-gameweeks-for-the-planner-only)). **It is not exact**: every plan it returns obeys the rules and is worth what it says, but a better one can exist.

Why not the exact search: at six gameweeks it didn't finish in two minutes on the first squad tried, and at five it took 2.5 seconds typically and 11 at worst on this server, which is too slow for a phone.

How it works. A plan is fifteen places, each with whoever holds it in each gameweek.

1. **Build.** From the squad as it is, add one transfer at a time (a place changing hands in some gameweek), keep the ten best unfinished plans after each step, and remember the best plan seen that keeps to the money. Unfinished plans may be over budget, at a price. The few best "sell two, buy two" pairs in one gameweek are added whole, because neither half looks good alone.
2. **Polish.** Take each transfer out in turn and put the best single transfer back, while that improves the plan.
3. The same again with the first gameweek closed, for the plan that rolls the transfer.

**A Wildcard** in gameweek k of the plan: every transfer in that gameweek is free, the free transfers held before it are kept and none is added for it (FPL's rule since 2024/25, as `chip-search.ts` and `src/lib/creators/chips.ts` record it for 2026/27; check each August). Prices are list prices both ways, so the money a Wildcard has doesn't depend on what was bought before it. The squad it picks is found first, as the fifteen worth most held from that gameweek to the plan's end (a start by price, then swaps of one and of two players until none helps); then transfers before and after are built as above, and the squad itself can still change. Which of a season's two Wildcards it would be, and whether the visitor still has it, the planner can't know: the panel says so. A Free Hit isn't planned.

How close it gets, on the 28 tracked managers' squads and the live data of 24 December 2026 (one free transfer, no paid transfers unless said):

| Against | Cases | Same value | Short by, on average | At worst |
| --- | --- | --- | --- | --- |
| The exact search, three gameweeks | 28 | 28 | 0.00 | 0.00 |
| The exact search, three gameweeks, two free transfers and up to one paid | 28 | 13 | 0.10 | 1.14 |
| The exact search, four gameweeks | 14 | 11 | 0.03 | 0.30 |
| The exact search, five gameweeks | 8 | 4 | 0.01 | 0.06 |
| The exact Wildcard squad of `chip-search.ts`, held for three gameweeks | 28 | 20 | 0.03 | 0.19 |

Fewer squads at four and five gameweeks because the exact search takes up to 13 seconds a squad there. At six gameweeks there is nothing exact to compare with. It is weakest when paid transfers are allowed: three or more transfers that only pay together in one gameweek aren't looked for as a set.

`test/transfer-long.test.ts` has cases worked out by hand, 36 small random worlds solved by trying every squad in every gameweek (two to six gameweeks, a third of them with a Wildcard: the same value in 34, 0.53 short at worst), and 30 bigger ones against the exact search. In those made-up worlds a player's points swing wildly from week to week, which is harder than real figures.

Time for the whole answer (the best plan, the one that rolls and the others), processor time on a shared two-core server, six gameweeks, the 28 squads:

| | Median | 90% within | Slowest |
| --- | --- | --- | --- |
| 1 free transfer | 0.2 s | 0.3 s | 0.4 s |
| 2 free transfers | 0.3 s | 0.4 s | 0.6 s |
| 5 free transfers | 0.7 s | 0.9 s | 1.0 s |
| 1 free transfer, up to 2 paid | 0.8 s | 0.9 s | 1.0 s |
| A Wildcard in the first, third or fifth gameweek | 0.5 to 0.8 s | 0.7 to 0.9 s | 0.9 s |

On the page it also works out the exact plan over three gameweeks to set beside it (0.1 to 0.3 s, seconds on a hard squad), and with a Wildcard the plan without it. A mid-range phone is perhaps four times slower (not measured): one to three seconds for most. It runs in the same Web Worker and can be cancelled.

## Six gameweeks and a Wildcard: the test, written before it was run

This section was committed on 24 December 2026 before the replay below existed. The results are in the section after it, whatever they turned out to be. Nothing was tuned after looking: the weights for gameweeks four to six ([projections.md](projections.md#six-gameweeks-for-the-planner-only)), the search's settings and this rule were all fixed first.

**What is replayed.** The 28 tracked managers' real squads at each deadline from Gameweek 5 of 2026/27, with only what was known then: the site's expected points worked out walk-forward for that deadline (no injury flags, which FPL keeps no history of; a player who didn't play in his club's last match isn't bought), each manager's real free transfers (counted from their recorded transfers and chips since Gameweek 1), £0.5m in the bank, prices as they were at each deadline, no paid transfers, default options.

**A policy is followed for six gameweeks, planning again every week.** At the first deadline it plans from the manager's real squad and makes the plan's first-gameweek transfers. At each of the next five deadlines it plans again from the squad it now has, with the free transfers and bank it now has and the expected points for that deadline, and again makes the first gameweek's transfers. That is how a plan would be used. The policies:

| Policy | What it does at each deadline |
| --- | --- |
| Six | The plan over six gameweeks (the longer search, `LONG_HORIZON_WEIGHTS`) |
| Three | The plan over three gameweeks (the exact search, as on the site today) |
| One | The plan for the next gameweek alone (the earlier test's best setting, to be tried again) |
| None | No transfer, ever |
| The manager | The squads the manager really had in those six gameweeks, less the points their real transfers cost. A window in which they played a Wildcard or Free Hit is left out of this comparison only |
| Six with a Wildcard | The plan over six gameweeks with a Wildcard at the first deadline; from the second deadline on, the plan over six gameweeks without it |

**The score** of a policy over a window is what its squads really scored in the six gameweeks, with the line-up and captain the expected points at each deadline would pick, FPL's automatic substitutions and vice-captain rule (the vice-captain is the second-highest expected), less 4 points for each paid transfer. Every policy is scored the same way, so only the transfers differ. Windows start at Gameweeks 5 to 11, so that all six gameweeks are settled (to Gameweek 16): at most 7 × 28 squad-windows.

**The comparison** is the mean difference between two policies over the same squad-windows, with a 95% interval from resampling the starting gameweeks (squads in one gameweek rise and fall together). The windows overlap, so the intervals are, if anything, too narrow.

**The rule for what ships**, on Six minus Three over the six gameweeks:

1. If the whole interval is below zero, six gameweeks is clearly worse: it is built, and left off the page behind a constant (`LONG_PLAN_SHOWN = false`), as the chip planner's searched figures are.
2. Otherwise, if the mean is below zero, six doesn't match three: three stays the default and six is offered as a labelled longer look.
3. Otherwise (the mean is zero or above), six gameweeks becomes the default.

**The rule for words.** The page may say a plan gains points over making no transfer only if that policy's interval against None is wholly above zero. If not, it says the test didn't show it, with the figures. The page never gives a chance of anything.

**The rule for the Wildcard.** The same replay, Six with a Wildcard minus Six. If the whole interval is below zero, the Wildcard option is built and left off behind a constant. Otherwise it is shown as a squad and a plan, with what the test found beside it. Whatever the result, the page gives no figure for what a Wildcard "is worth": the chip planner's version of that figure promised 6.2 points and delivered −8.1 ([chip-planner.md](chip-planner.md)), and six weeks of one season can't overturn that. Six gameweeks is also still little of what a Wildcard is for.

**Also reported**, without a rule attached: each policy against None and against the manager; Three and One over the same windows; the same comparisons over the first gameweek and the first three of each window; how often Six and Three made a different first move; and what the plans promised beside what happened.

**What the test can't say** is listed with the results.

## Six gameweeks and a Wildcard: what happened

Run on 24 December 2026, after the section above was committed: `scripts/eval-long-plan.ts`, 196 squad-windows (28 managers, starting Gameweeks 5 to 11 of 2026/27), about 6.9 transfers a window for each planning policy. Points over the six gameweeks, on average: Six 320.6, Three 322.8, One 328.4, None 310.5, Six with a Wildcard 320.3; the managers themselves 329.8 over the 114 windows in which they played no Wildcard or Free Hit. Brackets are 95% intervals from resampling starting gameweeks.

| Comparison | Squad-windows | First gameweek | First three | All six |
| --- | --- | --- | --- | --- |
| **Six minus Three** | 196 | −0.5 (−1.5 to 0.7) | −1.0 (−3.3 to 1.2) | **−2.2 (−5.8 to 0.6)** |
| Six minus None | 196 | +0.7 (−1.0 to 2.3) | +4.8 (0.1 to 9.2) | +10.1 (6.4 to 13.2) |
| Three minus None | 196 | +1.1 (−0.6 to 2.9) | +5.7 (−0.8 to 12.2) | +12.3 (7.0 to 18.4) |
| One minus None | 196 | +2.0 (−0.3 to 4.1) | +7.3 (0.4 to 13.9) | +17.9 (11.3 to 24.5) |
| Six minus One | 196 | −1.3 (−2.9 to 0.4) | −2.5 (−5.5 to 0.4) | −7.9 (−13.6 to −2.0) |
| One minus Three | 196 | +0.8 (0.0 to 1.7) | +1.6 (−0.1 to 3.2) | +5.6 (0.5 to 10.8) |
| The manager minus None | 114 | +0.7 (−0.6 to 3.0) | +8.1 (2.6 to 13.1) | +14.5 (7.4 to 19.9) |
| Six minus the manager | 114 | −0.9 (−3.7 to 1.5) | −4.8 (−8.6 to 0.2) | −7.5 (−13.1 to −2.5) |
| Three minus the manager | 114 | −0.2 (−2.6 to 2.3) | −3.8 (−10.1 to 3.2) | −5.0 (−11.3 to 0.2) |
| One minus the manager | 114 | +0.4 (−1.8 to 2.9) | −2.3 (−8.5 to 5.5) | −0.2 (−10.6 to 8.8) |
| **Six with a Wildcard minus Six** | 196 | +0.1 (−7.9 to 7.9) | −2.9 (−16.4 to 11.2) | **−0.3 (−15.7 to 14.8)** |
| Six with a Wildcard minus None | 196 | +0.7 (−8.6 to 9.3) | +1.8 (−15.8 to 20.0) | +9.8 (−5.6 to 24.2) |

- Six minus Three by starting gameweek: +1.3, −1.5, +1.0, −5.4, −12.0, −0.9, +1.9. Six scored more than Three in 68 squad-windows, the same in 29 and less in 99. The two made a different first move in 47% of them.
- Six with a Wildcard minus Six by starting gameweek: −26.5, −30.0, −0.3, +2.9, +17.1, +32.7, +2.1. Whether a Wildcard squad picked from these estimates paid depended almost entirely on the week it was played.
- At the first deadline the plans expected to add, over making no transfer (the weighted sum the search maximises): Six 16.6, Three 7.8, Six with a Wildcard 25.2. Those are for the first plan held to, not for planning again each week, so they aren't the same thing as the table's columns; still, the Wildcard's promise of 8.6 more than Six came to −0.3.

**What the rule decided.**

1. **Six gameweeks doesn't match three** (−2.2, and the interval includes zero): rule 2. Three stays the default (`DEFAULT_PLAN_OPTIONS.horizon`), and four to six gameweeks are offered as a longer look, labelled as that (`LONG_PLAN_SHOWN = true`). Nothing was changed after seeing this to make six look better.
2. **Words.** Six, Three and One each beat never making a transfer over six gameweeks, with intervals clear of zero, so the page may say that, and does, in those words: against making no transfer for six gameweeks, which is a low bar. It says in the same breath that the managers' own transfers did better than the six-gameweek plans (−7.5, clear of zero) and that looking further ahead did worse, not better.
3. **The Wildcard** made no difference that could be told from zero (−0.3, between −15.7 and +14.8): shown as a squad and a plan (`WILDCARD_PLAN_SHOWN = true`), with that result beside it and no figure for what the chip is worth. The panel leaves the totals off the two plans' buttons when one of them has a Wildcard.

**What else it found.**

- **Looking one gameweek ahead did best again**: 5.6 more than Three over six gameweeks (0.5 to 10.8) and 7.9 more than Six. The first test found the same on the same season, with another design. Two tests on one set of gameweeks are not two pieces of evidence, so the default stays at three here, but the next test should be set up to decide this, with the rule written first: if one gameweek wins again on gameweeks neither test has seen, make it the default. (It didn't: "One gameweek or three: what happened".)
- **Why would looking further do worse?** The test can't say. What fits: the estimates for later gameweeks are worth less than the weights give them credit for when they are used to choose (the players a search picks are the ones whose figures are most likely too high), and a plan made again every week never gets to the later gameweeks it planned for anyway.
- **Planning again every week is not the first test.** There, one move was made and the squad left alone, and nothing was shown against making no transfer. Here every policy gets about seven transfers in six gameweeks and None gets none; that any sensible use of seven free transfers beats none is no surprise.

**What the test can't say.**

- One season, seven starting gameweeks whose windows overlap, no doubles or blanks, and 28 good managers whose squads are alike. The intervals are probably too narrow.
- FPL keeps no history of injury flags: the plans could keep an injured player the managers knew about, which is one reason the managers' own transfers may look better than they would against the live site.
- The bank is assumed (£0.5m), prices are each deadline's list prices both ways, and the minutes model was fitted on earlier seasons while the priors are from before 2026/27.
- The line-up is the expected points' pick for everyone, managers included, so the managers' own captains and benches aren't in it.
- The longer search isn't exact, so "Six" is the plan the site would show, not the best six-gameweek plan there is.
- Six gameweeks is little of what a Wildcard is for, and a Wildcard here is always played at the window's first deadline.

Run it again: `npx tsx scripts/eval-long-plan.ts --start <gameweek> --rows <file>` for each starting gameweek (about two minutes each), then `--summarise <files> --json evals/long-plan/summary.json`. The figures on the page are `LONG_EVIDENCE` in `src/lib/stats/best-plan.ts`; a unit test fails when they differ from that file.

## One gameweek or three: the test, written before it was run

This section was committed on 24 December 2026 before any score below existed. Both earlier tests found plans for the next gameweek alone ahead of plans over three, but on the same Gameweeks 5 to 16 of 2026/27, so they are one piece of evidence. This one uses only gameweeks neither has seen: **2023/24, 2024/25 and 2025/26**. The question is what the panel's "Look ahead" should start on; the visitor can choose any length either way.

**The data** is the public vaastav archive of those seasons in the snapshot's shape: every player's minutes, points, xG, price, ownership and net transfers in each gameweek, and every match with the gameweek it was finally played in.

**What would leak, and what is done about it.**

| | |
| --- | --- |
| The minutes trees were fitted on these seasons | Fitted again for each season without it, with the same inputs, settings and table (`evals/one-vs-three/fit.py`). A season's trees may have seen later seasons, never the season itself |
| The priors by position and price are averages over these seasons | Worked out again without the season too. Defensive contributions exist from 2025/26 only, so that season's own prior for them comes from 2026/27 |
| The assist and clean-sheet factors (two numbers), the half-lives and prior weights | Kept: they are the same for every length of plan |
| The weights 1, 0.85, 0.8 | Set on 2026/27. Clean here |
| Matches moved during the season | The archive has only the final gameweek of each match, so a plan sees every double and blank as soon as it comes into view, even one made by a late postponement. **This favours the longer plans**, slightly |
| Injury flags | FPL keeps no history of them. As before: a player who didn't play in his club's last match isn't bought |
| A club's blank | The earlier replays had no blanks. Here players whose club has no match stay in the data with 0 for that gameweek and their later matches, or every plan would sell them |

**Rule differences between the seasons.** Every policy in every season follows today's transfer rules: one free transfer a gameweek, five kept at most (it was two in 2023/24), none paid for, no chips (nor 2024/25's assistant manager, nor the extra transfers FPL gave out in December 2025). Points are what FPL gave that season. Nobody got points for defensive contributions before 2025/26, so in those two seasons they are taken out of the expected points as well.

**Starting squads.** There are none of real managers for these seasons, so they are drawn by a fixed rule with a fixed seed: for each position, players one after another with chances in proportion to their ownership at the deadline before; drawn again until the squad has three a club at most and costs £98.5m to £100.0m at the starting deadline. The rest of £100m is the bank. Every other squad starts with two free transfers, the others with one. Twelve squads for each starting gameweek, a number set from a timing run that printed no points. These are ordinary squads, not the elite managers' of the earlier tests.

**What is followed.** From every starting gameweek from 5 to 33 (29 a season, 87 in all, 1,044 squad-windows), for six gameweeks, planning again at every deadline and making the plan's first-gameweek transfers, exactly as in the test above: **One**, **Two** and **Three** gameweeks ahead (the exact search, default options) and **None** (never a transfer). Near the season's end a plan covers the gameweeks that are left. The score is the same as above: the XI and captain the expected points pick, automatic substitutions, the vice-captain rule.

**Is that fair to Three?** In one way not quite. A plan over three gameweeks can keep a transfer for later or buy for a run of matches, and the count stops after the sixth gameweek, before the last of that pays. So there is a second count, the **run-on**: for three more gameweeks One and Three *both* follow the three-gameweek plan, each from the squad, the bank and the free transfers it has by then, and all nine gameweeks are counted. Whatever Three had saved up or set up is then used, by the method that knows how to. (Starting gameweeks 5 to 30.) Something neither count can give Three is a value for a free transfer kept past the plan's end: the planner itself gives none, so that is the planner being tested, not the replay.

**The comparison** is One minus Three over the six gameweeks, the mean over all starting gameweeks of all three seasons. Neighbouring starting gameweeks share five of six gameweeks, so resampling them one at a time, as the earlier tests did, makes the interval too narrow. Here the 95% interval resamples **runs of six neighbouring starting gameweeks within each season**. The one-at-a-time interval is reported beside it.

**The rule.** One gameweek becomes the default if

1. the whole run-of-six interval of One minus Three over six gameweeks is above zero, **and**
2. One minus Three over the nine gameweeks of the run-on is above zero on average (if it isn't, One's lead was only the count stopping early).

Otherwise three stays. Two gameweeks is reported and can't become the default from this test.

**Also reported**, with no rule attached: Two and None; each season alone; each gameweek of the window; how many transfers each makes and how often it makes none; the free transfers left at the end; the captain's share of the difference; windows with a double or blank in them and windows without; and, for the transfers each policy made, what the players bought were expected to score over the players sold in that gameweek and the two after, beside what they did. That last one is where the cause should show:

- *Why One could win.* The search picks the players whose figures are most likely too high, and a plan over three gameweeks chooses on three uncertain figures, the later ones worse than the first. It gives up points now for points later that shrink on arrival; and planning again each week, it never gets to the later moves it counted on.
- *Why Three could win.* It sees a run of fixtures, a double or a blank coming, and it doesn't use a transfer on a player who is only good for one match.

## One gameweek or three: what happened

Run on 24 December 2026, after the section above was committed: 1,044 squad-windows from 87 starting gameweeks. Points over the six gameweeks, on average: One 340.7, Two 342.5, Three 343.4, None 301.2. The brackets are 95% intervals from resampling runs of six neighbouring starting gameweeks; "one at a time" is the earlier tests' interval.

| Comparison | First gameweek | First three | All six | All six, one at a time |
| --- | --- | --- | --- | --- |
| **One minus Three** | +0.9 (0.3 to 1.4) | −0.8 (−2.8 to 1.4) | **−2.8 (−7.2 to 1.4)** | −2.8 (−5.7 to 0.2) |
| One minus Two | +1.1 (0.5 to 1.7) | −0.3 (−2.3 to 1.8) | −1.8 (−5.5 to 1.8) | −1.8 (−4.5 to 0.8) |
| Two minus Three | −0.2 (−0.7 to 0.3) | −0.5 (−1.3 to 0.3) | −1.0 (−2.5 to 0.5) | −1.0 (−2.7 to 0.7) |
| One minus None | +5.2 (4.4 to 6.0) | +17.1 (14.0 to 20.3) | +39.5 (32.7 to 46.6) | +39.5 (35.5 to 43.5) |
| Two minus None | +4.1 (3.4 to 4.7) | +17.4 (14.5 to 20.2) | +41.3 (35.9 to 47.3) | +41.3 (37.6 to 45.1) |
| Three minus None | +4.3 (3.5 to 5.1) | +17.9 (14.7 to 21.0) | +42.3 (36.2 to 48.4) | +42.3 (38.1 to 46.4) |

| One minus Three | Starting gameweeks | |
| --- | --- | --- |
| **The run-on**: three more gameweeks, both following the three-gameweek plan, all nine counted | 78 | **−6.6 (−12.4 to −0.9)** |
| The same 78, the first six only | 78 | −3.5 (−8.4 to 1.1) |
| 2023/24 | 29 | +1.4 (−2.1 to 5.6) |
| 2024/25 | 29 | −5.7 (−18.0 to 5.8) |
| 2025/26 | 29 | −4.0 (−7.7 to 0.0) |
| Windows with a double or a blank in them | 58 | −1.5 (−6.7 to 3.9) |
| Windows without | 29 | −5.3 (−8.9 to −1.7) |

**What the rule decided: three stays the default.** Neither part of the rule is met: the interval isn't above zero, and in the run-on One is behind. Nothing says one gameweek is clearly worse over six gameweeks either, so it stays on offer like the others. The Mini-league hub's catch-up plan and the chip planner share the default and are unchanged.

**Where the difference comes from.** For each transfer made, the players bought minus the players sold:

| | Transfers in six gameweeks | That gameweek: expected, scored | The next | The one after |
| --- | --- | --- | --- | --- |
| One | 6.50 | 3.75, **3.51** | 2.11, **1.57** | 2.26, **1.16** |
| Two | 6.48 | 3.47, **3.01** | 3.02, **2.52** | 2.28, **1.04** |
| Three | 6.47 | 3.39, **3.02** | 2.89, **2.20** | 2.85, **1.65** |

- **The later figures do shrink, as feared, and are still worth using.** Three's transfers delivered 89% of what they were expected to add at once, 76% a gameweek later and 58% two later (the plan counts those at 85% and 80%). But they gave up only 0.5 of a point in the first gameweek for 0.6 and 0.5 more in the two after. One leads in the window's first gameweek (+0.9) and is behind on average in each of the other five.
- **Not from saving transfers.** All three make the same number, and Three leaves a transfer unused in only 0.13 of six gameweeks. The run-on's bigger gap is the squads Three has built, not transfers in hand (1.03 left against 1.00).
- **Not only from doubles and blanks**, where a longer look has the most to see and this replay knows them too early: Three did better in the windows without any.
- About a third of it is the armband (−0.9 of the −2.8, −2.8 to 0.8).

**Beside the earlier tests.** On Gameweeks 5 to 16 of 2026/27 One was 5.6 ahead (0.5 to 10.8); on these three seasons it was 2.8 behind. The earlier result was one season's seven overlapping starts, with an interval that took them as separate; single stretches here swing further than that either way (seven neighbouring starts of 2024/25 average 28 points behind, six others 19 ahead). Taken together there is no good sign that one gameweek is better.

**What the test can't say.**

- Drawn squads are weaker than real managers'. That is why every plan is about 40 points ahead of None here against 10 to 18 before: a first transfer mends a hole. A squad with fewer holes may gain differently from looking ahead.
- Three seasons are few, and they disagree: 2023/24 alone has One slightly ahead. The run-on's windows are nine gameweeks long, so runs of six starts still leave its interval a little narrow.
- Every double and blank was known as soon as it came into view, and there were no injury flags, list prices both ways, no paid transfers and no chips. A held player whose move made a fourth from one club was counted for his old club (the solver refused such squads then).
- The minutes trees were fitted without the season tested, but on seasons after it as well as before.

**Run it again.** The seasons' files and the fits come from `evals/one-vs-three/` (its README says what each needs). Then `npx tsx scripts/eval-horizon.ts --prepare <season file> --fit <fit file> --work <folder>` for each season, `--season <season> --work <folder>` until it says nothing is left (it stops after `--minutes` and carries on where it was), and `--summarise --work <folder> --json evals/one-vs-three/summary.json`. The run used a working copy of the exact search with a quicker inner loop and earlier splitting for all but the first eight starting gameweeks; on 18 other squad-windows it gave the same squad at every one of 432 deadlines. The figures on the page are `HORIZON_EVIDENCE` in `src/lib/stats/best-plan.ts`; a unit test holds them, and the default, to the summary.
