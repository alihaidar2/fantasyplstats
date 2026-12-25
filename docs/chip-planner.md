# The chip planner

`/tools/chips/` shows what is known about each chip (Bench Boost, Triple Captain, Free Hit, Wildcard) for a visitor's own squad, and about the gameweeks ahead. Bench Boost and Triple Captain have a value in expected points. **Free Hit and Wildcard have none on the page**: the site can work one out, but it didn't hold up when tested ("Do the figures hold up?"), and a figure goes on the site only if it did. Their cards show what is known instead. The page never says when to play a chip.

```mermaid
flowchart LR
  P["Squad planner's squad<br>(link or this browser)"] --> I["planInput<br>best-plan.ts"]
  T["Team import<br>GET /api/team/{id}"] --> I
  E["Example: most-owned 15"] -.->|"no squad"| I
  D["/tools/data.json<br>expected points, 3 gameweeks"] --> I
  I --> Q["chip-planner.ts<br>Bench Boost, Triple Captain"]
  I -.->|"off: CHIP_SEARCH_SHOWN"| W["Web Worker<br>chip-search.ts"]
  W -.-> F["Free Hit, Wildcard<br>in points"]
  D --> K["squadConcerns, runDifficulty<br>Free Hit, Wildcard: what is known"]
  C["The page's calendar<br>every gameweek left"] --> O["chipOutlook<br>doubles, blanks, difficulty"]
  M[".data/managers.json"] --> R["chip-record.ts<br>tracked managers' chips"]
```

| File | What it does |
| --- | --- |
| `src/lib/stats/chip-planner.ts` | The two sums, which chips are left, and the gameweeks ahead. Loaded with the page. |
| `src/lib/stats/chip-search.ts`, `chip-squad.ts` | Free Hit and Wildcard in points, found exactly. Not on the page while `CHIP_SEARCH_SHOWN` is off; kept, with their tests, for the next run of the test. |
| `src/lib/stats/chip-benchmarks.ts` | `CHIP_SEARCH_SHOWN`, and the figures on the page that come from recorded data: `CHIP_VALUE_TEST` and `CHIP_BENCHMARKS`. |
| `src/lib/creators/chip-record.ts` | What the tracked managers got from the chips they played. |
| `src/lib/chip-pages.ts` | What the build hands the page: the calendar, the example squad, the managers' record. |
| `src/components/features/tools/chip-planner.tsx`, `chip-cards.tsx`, `chip-context.tsx` | The page. |
| `src/components/features/tools/chip-search-cards.tsx`, `use-chip-search.ts`, `chips.worker.ts` | The two cards with a searched figure and their Web Worker. Loaded only when `CHIP_SEARCH_SHOWN` is on. |
| `scripts/eval-chip-planner.ts` | The test of the values. |

## What can be known

| | Known | Not known |
| --- | --- | --- |
| Expected points | The next three gameweeks ([projections.md](projections.md)) | Anything later. No value in points is given past the third gameweek. |
| Doubles and blanks | Those in FPL's fixture list today, and matches with no gameweek yet | Any FPL hasn't announced. A gameweek with none reads "None announced. Not yet known", never "none". |
| Chip rules | This season's two sets and their last gameweeks (`CHIP_SETS`, `CHIP_RULES_SEASON` in `src/lib/creators/chips.ts`) | Another season's. Then chips left, deadlines and sets are all hidden, and the values stay. |
| The visitor's chips | Played chips, when the team was imported (FPL's history lists them) | Otherwise the visitor ticks them; ticks are kept in the browser with the season. |

## What each card shows

| Chip | On the page |
| --- | --- |
| Bench Boost | The bench's expected points in each of the three gameweeks, who is on it, and how the figure did in the test |
| Triple Captain | The best starter's expected points in each of the three gameweeks, the next best, and how the figure did |
| Free Hit | For each of the three gameweeks, how many of the 15 have no match (and how many have two); for the next gameweek, who FPL has flagged and whose start chance is under 60% (`squadConcerns`); why there is no figure; how the chip has done for others |
| Wildcard | How many of the 15 are flagged now, the mean fixture difficulty of the squad's next 3 and next 6 gameweeks (`runDifficulty`), the doubles and blanks announced before the set runs out; why there is no figure; how the chip has done for others |

All four cards carry the set's last deadline, and the table under them compares every gameweek left on what FPL's fixture list says. Flags and start chances are about the next gameweek only, and the cards say so.

## Turning the searched figures on

`CHIP_SEARCH_SHOWN` in `src/lib/stats/chip-benchmarks.ts` is the one switch. While it is `false`, `chip-planner.tsx` never imports `chip-search-cards.tsx`, so neither those cards nor the search's worker are in the page's scripts (checked in `out/` after a build: the worker's chunk isn't written, and a unit test and the smoke test both fail if the page reaches for it). The search code and its tests stay in the repository and keep running.

Set it to `true` only when a new run of `npx tsx scripts/eval-chip-planner.ts` meets all of these, and update `CHIP_VALUE_TEST` and this page with it:

1. At least 20 settled gameweeks, with at least one double or blank gameweek among them.
2. For the chip in question, the 95% interval of "what happened" is wholly above zero.
3. What happened is at least half of what the figure promised, on average.
4. Ideally on squads other than the tracked managers' as well (the top-managers picks on the `data` branch would do).

The switch turns both chips on. If only one meets the condition, split it first.

## The values

All four are for the squad as it stands, each gameweek on its own, in the site's expected points. Only the first two are on the page.

| Chip | Figure | Gameweeks |
| --- | --- | --- |
| Bench Boost | The four substitutes' expected points, with the line-up that expects the most | Each of the three |
| Triple Captain | The expected points of the starter who expects the most | Each of the three |
| Free Hit | The best squad the budget allows for that gameweek, minus the present squad, both counted as the transfer solver counts a gameweek: the XI, the captain again, a tenth of each outfield substitute | Each of the three |
| Wildcard | The best squad the budget allows, held for all three gameweeks, minus the best plan without a chip (the visitor's free transfers, none paid for). Later gameweeks count ×0.85 and ×0.8, as in Best plan | The next deadline only |

Decisions worth knowing:

- **A Wildcard has a figure for the next deadline only.** Played a gameweek later it would be judged on two gameweeks, then one, and look worse for no reason but the horizon. The page says so in the empty tiles.
- **Nothing is planned after a Wildcard** (`WILDCARD_LATER_TRANSFERS = 0`). Letting its plan use the free transfers that follow took over a minute on some squads. On the tracked managers' squads allowing two more transfers would have added 0.5 points (0.3 to 0.7; 221 squad-weeks, Gameweeks 5 to 14, measured with `rules-1`) to the Wildcard's sum, so the figure is slightly low, never high. Free transfers are kept through a Wildcard or Free Hit and none is added for that gameweek (FPL's rule since 2024/25); `solveWildcard(input, later)` follows that when `later` is raised.
- **The comparison differs by chip.** A Free Hit is set against the squad unchanged; a Wildcard against the best plan with normal transfers, because the squad it leaves behind stays.
- **Prices are list prices**, as everywhere in the planner. The budget is the squad's value today plus the bank.
- **Nobody FPL has flagged is bought.** He can be kept.
- **The squad** is the planner's after the transfers planned there, which count as made.
- **A played chip** has no figure in the gameweeks of its set. Its second-set twin does from Gameweek 20.
- **Bench Boost's figure is the whole bench.** Without the chip about a tenth of it arrives anyway through automatic substitutions ([transfer-solver.md](transfer-solver.md)); the card says so and the figure is left plain.
- **No captaincy claim.** Triple Captain's figure is the highest expected points in the XI. The site's test found no evidence that it picks a better captain than the most-captained player.

## Is the search right?

The Wildcard reuses `transfer-search.ts` with the first gameweek's transfers free and unlimited. The Free Hit has a search of its own, `chip-squad.ts`: the transfer solver's search answers one gameweek exactly too, but took 2 to 60 seconds on 16 of 300 squads. The new one fills a table over money for each position (which is exact without the club limit), prices the club limit, and splits the problem only where a club still has more than three; its comments have the detail. If it ever gave up (`MAX_PARTS`), the solver's search would answer instead.

A squad with more than three from a club, which a real-life transfer can leave, is valued like any other: the Bench Boost and the Triple Captain only add up its players. The squad a Free Hit or a Wildcard picks has to meet the limit, so for these two the squad as it stands is no floor, and the value can be negative ([transfer-solver.md](transfer-solver.md#more-than-three-from-a-club)).

Three checks, on 300 random cases from the live data of 24 December 2026: a third the tracked managers' real squads, a third drawn by ownership, a third at random; £0.0m to £4.5m in the bank, 0 to 5 free transfers, one to three gameweeks, players made unbuyable, and made-up doubles and blanks.

| Check | Result |
| --- | --- |
| Free Hit: `chip-squad.ts` against the transfer solver's search, every gameweek of all 300 cases | 724 of 724 the same value and the same number of changes |
| Free Hit, Wildcard and the plan without a chip against an independent model in Python (its own formulation, every player in the game, solved by HiGHS; not kept in the repository), 125 of the cases (the Free Hit answers checked this way are the solver's search's, which `chip-squad.ts` matches on every case) | 303 Free Hits, 125 Wildcards and 125 plans without a chip the same (largest gap under 0.000001 points) |
| Every squad returned in those cases, through a rules checker written separately | all legal, all values right |

The Python model takes about half a minute a case, which is why it stops at 125. `test/chip-planner.test.ts` adds cases worked out by hand, 105 small random worlds solved by trying every squad, and 30 more on which the two Free Hit searches are compared.

## How long it takes

Processor time on a shared two-core server, the same 300 cases:

| | Median | 90% within | Slowest |
| --- | --- | --- | --- |
| Free Hit, all three gameweeks | 0.15 s | 0.34 s | 0.88 s |
| Wildcard and the plan without it | 0.30 s | 0.50 s | 0.78 s |

A mid-range phone is perhaps four times slower (not measured): about two seconds for everything, typically. When the searches are on they run in a Web Worker loaded only when the button is pressed, answer a gameweek at a time and can be cancelled; the worker is 51 KB of script (20 KB gzipped), 43 KB of it the transfer solver's search that the planner's Best plan already loads. While they are off none of that is loaded.

## Do the figures hold up?

The test (`npx tsx scripts/eval-chip-planner.ts`): before each deadline from Gameweek 5 to 16 of 2026/27, each chip was valued for the 28 tracked managers' real squads from only what was known then (the expected points worked out walk-forward, £0.5m in the bank, one free transfer). "Happened" is what the same players then scored: the bench's points, the best starter's points, and for the two searches the found squad's XI and captain minus the comparison's, with no automatic substitutions. Brackets are 95% intervals from resampling gameweeks.

| Chip | Squad-weeks (gameweeks) | The page's figure, on average | What happened | Half of the results within | Eight in ten between |
| --- | --- | --- | --- | --- | --- |
| Bench Boost | 320 (12) | 9.7 (9.3 to 10.2) | 11.6 (10.0 to 13.6) | 3.6 points of the figure | −5.0 and +10.2 of it |
| Triple Captain | 320 (12) | 5.9 (5.7 to 6.1) | 5.8 (3.6 to 8.1) | see below | see below |
| Free Hit | 320 (12) | +4.8 (4.1 to 5.5) | −1.0 (−8.1 to +5.0) | 9.0 | −25.0 and +10.9 |
| Wildcard | 265 (10) | +5.7 (4.6 to 7.0) | −2.9 (−13.9 to +8.1) | 16.5 | −42.3 and +21.0 |

Run on 25 December 2026 with `rules-2`, the model the site uses. The first run, with `rules-1`, is under "Tested again on rules-2".

**Triple Captain's figure held up, Bench Boost's was too low, and the two searches did not hold up.**

- **Bench Boost.** Benches scored 1.8 more than expected (0.2 to 3.8). The interval is only just clear of zero and rests on twelve gameweeks, so it says the figure was low in this test, not by how much it is low in general. One bench in one gameweek is very uncertain: half were more than 3.6 points off.
- **Triple Captain.** Nearly every squad had the same best starter (93% of squad-weeks had their gameweek's most common one), so the 320 squad-weeks are really 12 results: he scored between 1 and 13. The average matched (−0.1, −2.1 to 2.1); twelve results can't say more, and nothing here is a claim about who to captain.
- **Free Hit.** The squads the search found were expected to beat the managers' own by 4.8 points and scored 1.0 fewer, with an interval that includes zero. In 49% of squad-weeks the found squad scored less than the manager's own.
- **Wildcard.** The found squad, held for three gameweeks, was expected to beat the best plan without a chip by 5.7 and scored 2.9 fewer. That interval includes zero and so, now, does the gap between promise and result (−8.6, −20.4 to 2.9): the test doesn't prove the figure wrong, it gives no support for it. It scored less in 52% of squad-weeks.

Why the searches fall short: they pick, out of 700 players, the ones whose estimates are highest, and those are the estimates most likely to be too high (the same effect as in [transfer-solver.md](transfer-solver.md), and stronger here because 10 or more players change at once). The comparison is also with some of the best managers in the game, whose squads already hold what they know and the model doesn't. A squad with injured or blanking players has more to gain than theirs did, and on drawn squads the figures did come through ("More gameweeks and ordinary squads" below).

So the page doesn't show the Free Hit and Wildcard figures. Each of those cards says in two sentences that a value was tested and didn't hold up, with what it promised and what happened, and links to the method section. "Turning the searched figures on" above has the condition for showing them.

Buying anyone at all, flagged or not (`--anyone`, run with `rules-1` only), gave the same picture as buying under the table's rule: Free Hit +0.7 (−5.7 to +7.0) against +0.7, Wildcard −7.7 (−17.4 to +1.5) against −8.1. The table's run buys only players who played in their club's last match, the nearest thing to FPL's flags that is known for a past deadline.

What the test can't say:

- One season, twelve gameweeks, no doubles or blanks, and 28 good managers whose squads are alike. Chips are usually saved for doubles and blanks, which the test has none of.
- FPL keeps no history of injury flags. The searches bought only players who played in their club's last match, but could still buy one everyone knew had been hurt in it. The live page uses FPL's flags.
- The Wildcard is scored over three gameweeks, which is most of what the page counts and little of what a Wildcard is for.
- The bank and free transfers are assumed.

The figures are `CHIP_VALUE_TEST` in `src/lib/stats/chip-benchmarks.ts`. They are copied from `evals/chips/this-season.json`, and a unit test fails when they differ or when the page's words no longer fit them. Update both when the test is run again (`--json` writes the summary with every row; the file keeps the summary).

## Tested again on rules-2: the plan

Written and committed on 25 December 2026, before any `rules-2` figure was looked at. The test had been run with the linear minutes model (`rules-1`); the site has used the trees (`rules-2`) since 24 December.

**First, the old figures again.** `npx tsx scripts/eval-chip-planner.ts --linear` gives every figure of the first run's table (it is in the result below) to the decimal shown, on the same 320 and 265 squad-weeks. Two published figures it doesn't give: the Free Hit's "scored less in 45% of squad-weeks" is 46% (45.6%; the 45% belonged to the first run, which bought anyone), and that first run's Free Hit (`--anyone`) is +0.7 (−5.7 to +7.0), not +0.8 (−5.6 to +7.0).

**What is held out.** All of it, for `rules-2`: the trees and the priors were fitted on 2022/23 to 2025/26, the test is 2026/27. That wasn't true of the first run: the linear model's last fit had seen Gameweeks 1 to 12 of this season. What isn't new is the season itself: these twelve gameweeks have been looked at for the captain page and the transfer solver, both on `rules-2`, so roughly how the best starter did is already known.

**The run.** The same script without `--linear`: the same squads, bank, free transfer, gameweeks, scoring and intervals (gameweeks resampled).

**What decides each thing the page says:**

| The page says | It stays if | Otherwise |
| --- | --- | --- |
| The figures in `CHIP_VALUE_TEST` and `CAPTAIN_RESULTS` | They are the same at the decimals shown | Replaced by the new ones: the page describes the model it uses |
| Bench Boost and Triple Captain "held up on average" | For each, the 95% interval of happened minus expected includes zero | The page says which one didn't, and in which direction |
| "Nearly every squad had the same best starter" | At least 85% of squad-weeks have their gameweek's most common best starter | The page gives the share, and the spread like the other chips' |
| Free Hit and Wildcard "did not hold up" | For each, the interval of what happened reaches zero or below, or what happened is under half of what was promised | The page says the test is too short to show a figure |
| No figure for either | Always, here: twelve gameweeks without a double or blank can't meet the condition for the switch | |

The change from `rules-1` to `rules-2` on the same squad-weeks is reported and decides nothing.

**Not run again:** the 0.5 points that later transfers would add to a Wildcard (over a minute a squad; that the figure can only be low doesn't depend on the model), and the two sections on exactness and time, which are about the search and not the model.

### What happened

The left column is the first run, the right the new one, on the same squad-weeks.

| | `rules-1` | `rules-2` |
| --- | --- | --- |
| **Bench Boost**: the figure | 10.0 (9.5 to 10.4) | 9.7 (9.3 to 10.2) |
| what happened | 11.3 (9.5 to 13.5) | 11.6 (10.0 to 13.6) |
| happened minus the figure | +1.3 (−0.6 to 3.6) | **+1.8 (0.2 to 3.8)** |
| **Triple Captain**: the figure | 6.2 (6.0 to 6.5) | 5.9 (5.7 to 6.1) |
| what happened | 5.9 (4.1 to 7.8) | 5.8 (3.6 to 8.1) |
| happened minus the figure | −0.3 (−2.0 to 1.4) | −0.1 (−2.1 to 2.1) |
| **Free Hit**: the figure | 5.1 (4.4 to 5.9) | 4.8 (4.1 to 5.5) |
| what happened | +0.7 (−5.9 to 7.0) | −1.0 (−8.1 to 5.0) |
| happened minus the figure | −4.4 (−11.3 to 2.2) | −5.8 (−13.2 to 0.4) |
| scored less than the squad it was set against | 46% | 49% |
| **Wildcard**: the figure | 6.2 (5.1 to 7.5) | 5.7 (4.6 to 7.0) |
| what happened | −8.1 (−17.8 to 1.2) | −2.9 (−13.9 to 8.1) |
| happened minus the figure | −14.3 (−24.6 to −4.4) | −8.6 (−20.4 to 2.9) |
| scored less than the plan it was set against | 61% | 52% |

What the rules decided:

- **Every figure on the page was replaced.** `CAPTAIN_RESULTS` came out the same.
- **Bench Boost no longer "held up on average"**: its interval is clear of zero, so the page now says the figure was too low in this test. Triple Captain's words stand.
- **"Nearly every squad had the same best starter" stands** (93%).
- **Free Hit and Wildcard "did not hold up" stands**, and neither has a figure.

What happened, `rules-2` minus `rules-1` on the same squad-weeks: Bench Boost +0.3 (−0.2 to 0.9), Triple Captain −0.1 (−1.4 to 1.1), Free Hit −1.7 (−4.1 to 1.0), Wildcard +5.2 (0.4 to 9.8). This decides nothing. The Wildcard's is what the new model did for the searched squad against the plan without a chip, on ten overlapping gameweeks.

### More gameweeks and ordinary squads: the plan

The same two searched values on 102 gameweeks: 5 to 38 of 2023/24, 2024/25 and 2025/26, doubles and blanks included (`scripts/eval-chips-past.ts`). Expected points are `rules-2` with trees and priors fitted again without the season tested, as prepared for [transfer-solver.md](transfer-solver.md) ("One gameweek or three"); that section lists what still leaks, chiefly that a season's trees have seen *later* seasons and that every double and blank is known as soon as it is in view. Twelve squads a gameweek, drawn by ownership at the deadline before (£98.5m to £100.0m, the rest in the bank), one free transfer. The Free Hit is scored on Gameweeks 5 to 38 and the Wildcard on 5 to 36. The Wildcard's interval resamples runs of three neighbouring gameweeks within a season, because its windows overlap.

It is held to conditions 1 to 3 of "Turning the searched figures on", each chip by itself. Seasons, and gameweeks with and without a double or blank, are reported and decide nothing. **Whatever comes out, nothing is switched on**: drawn squads are nobody's, and the condition asks for the real squads' test as well. The page keeps describing the test on real squads.

### More gameweeks and ordinary squads: what happened

1,224 drawn squads (`evals/chips/past-seasons.json`). 95% intervals from resampling gameweeks (Free Hit) or runs of three (Wildcard).

| | Squads (gameweeks) | The figure | What happened | Happened minus the figure | Scored less |
| --- | --- | --- | --- | --- | --- |
| **Free Hit** | 1,224 (102) | +16.3 (15.0 to 17.7) | **+13.8 (11.2 to 16.5)** | −2.6 (−4.9 to −0.2) | 21% |
| 2023/24 | 408 (34) | +18.1 | +13.6 (8.7 to 18.7) | −4.6 (−8.9 to −0.2) | 24% |
| 2024/25 | 408 (34) | +15.5 | +16.1 (12.1 to 20.3) | +0.7 (−2.7 to 3.9) | 14% |
| 2025/26 | 408 (34) | +15.4 | +11.6 (7.1 to 16.2) | −3.8 (−8.4 to 0.8) | 26% |
| A double or blank that gameweek | 264 (22) | +27.1 | +22.3 (15.2 to 29.4) | −4.8 (−10.6 to 0.6) | 14% |
| Neither | 960 (80) | +13.4 | +11.4 (8.8 to 14.1) | −2.0 (−4.6 to 0.7) | 24% |
| **Wildcard** | 1,152 (96) | +22.9 (21.1 to 24.7) | **+16.7 (12.7 to 21.4)** | −6.2 (−10.2 to −1.4) | 25% |
| 2023/24 | 384 (32) | +24.9 | +16.9 (7.5 to 26.4) | −8.1 (−17.8 to 1.9) | 28% |
| 2024/25 | 384 (32) | +21.9 | +19.7 (12.9 to 27.8) | −2.2 (−8.5 to 5.5) | 23% |
| 2025/26 | 384 (32) | +21.8 | +13.6 (8.9 to 20.2) | −8.2 (−12.6 to −1.9) | 25% |
| A double or blank that gameweek | 252 (21) | +29.3 | +17.3 (11.6 to 21.1) | −12.1 (−18.3 to −6.1) | 26% |
| Neither | 900 (75) | +21.0 | +16.5 (11.8 to 21.6) | −4.5 (−8.9 to 0.5) | 25% |

**On these squads both chips meet conditions 1 to 3.** Both figures were still too high: 84% of the Free Hit's came through and 73% of the Wildcard's. **Nothing is switched on**, as decided beforehand, and the page's words, which are about real squads, stay.

Why this doesn't settle it:

- **The gain depends on the squad.** The figure is about 16 points for a drawn squad and 5 for a good manager's. A drawn squad has holes nobody would leave (players long out of their team, no match that gameweek), and a chip fills them all. On the good managers' squads, with fewer holes, the figure of 5 came to −1.
- **So the figure may mean something for a poor squad and nothing for a good one.** A visitor's own is somewhere between, and there is no test on real squads there. That is the test to run before the switch: ordinary managers' real teams, valued from what was known, grouped by the size of the figure.
- The doubles and blanks were known earlier here than they would have been, there were no injury flags, and each season's trees had seen later seasons.

## What a chip has usually been worth

A yardstick beside the visitor's own figures. From FPL's public histories of the first 2,500 teams registered in 2026/27 (entry ids 1 to 2,500, read on 23 December 2026 for [top-managers.md](top-managers.md)), Gameweeks 1 to 16, so the first set of chips only. **These managers registered within a minute or so of the game opening: keener than most, not the average manager.** "Proven" are the 148 of them with three or more top-10,000 finishes, whose teams were read for every gameweek, so their benches and captains can be added up. No names or ids are kept.

| Chip | Measure | Group | Plays | Average (95% interval by gameweek) | By manager only | Mostly played |
| --- | --- | --- | --- | --- | --- | --- |
| Bench Boost | Points the four substitutes scored | Proven | 143 | 14.8 (13.8 to 18.9) | 13.9 to 15.8 | Gameweek 1 (102), Gameweek 2 (21) |
| Triple Captain | The tripled player's points | Proven | 144 | 9.0 (6.3 to 13.0) | 8.5 to 9.5 | Gameweeks 3 (58), 4 (42), 7 (23), 16 (19) |
| Free Hit | Gameweek's points against the pool's no-chip managers that week, less the manager's usual margin over them | First 2,500 | 1,680 | +4.9 (−3.8 to +10.4) | +4.2 to +5.5 | Gameweeks 14 (450), 3 (377), 15 (201) |
| Wildcard | The same, over the three gameweeks from the Wildcard (no other chip in them) | First 2,500 | 1,614 | +1.1 (−3.4 to +5.5) | +0.3 to +2.0 | Gameweeks 4 (646), 6 (581), 3 (491) |

For comparison, the proven managers' bench scored 10.5 in their other gameweeks and their captain 7.3.

How to read it:

- **The interval by gameweek is the honest one.** Everyone who played a chip in the same gameweek got the same matches, so 1,680 Free Hits are nearer 9 gameweeks than 1,680 trials. Free Hits in Gameweek 14 beat the no-chip managers by 13.9 on average; those in Gameweek 15 lost by 15.6.
- **Only Bench Boost and Triple Captain are measured directly.** What a manager would have scored without a Free Hit or Wildcard isn't recorded, so those rows compare with other managers and can't separate the chip from the week.
- **The Wildcard row is hardly a measure at all**: its squad lasts for months and three gameweeks are counted.
- How often each chip was played in the pool by Gameweek 16: Bench Boost 93%, Triple Captain 94%, Wildcard 91%, Free Hit 67%.

The figures are `CHIP_BENCHMARKS` in `src/lib/stats/chip-benchmarks.ts`, with the season and the day they were read. They were worked out offline from the recorded histories and teams; redo them when a set of chips has run its course.

## The tracked managers' chips

Worked out at build time from `.data/managers.json` (`chipRecords`), so it follows the season: who has played each chip of each set and in which gameweek, the bench's points for a Bench Boost and the tripled player's for a Triple Captain, and for every chip the gameweek against the tracked managers who played no chip that week, less the manager's usual margin. A chip counts from its deadline; what it brought is added up once the gameweek has settled. With 28 managers these are small samples, and the page gives the count and the lowest and highest beside every average.

## Each summer

- Check FPL's chip rules and update `CHIP_SETS` and `CHIP_RULES_SEASON` (`src/lib/creators/chips.ts`). Until then the page hides chips left, deadlines and the tracked managers' record.
- Check that free transfers are still kept through a Wildcard and Free Hit (`chip-search.ts`).
- Run the test again once a dozen gameweeks are settled, and redo the yardstick.
