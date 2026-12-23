# Best plan: the transfer solver

The squad planner's "Best plan" panel finds the transfers, line-ups and captains over the next one to three gameweeks with the most expected points for your squad, bank and free transfers. The search is exact. The expected points it searches over are estimates ([projections.md](projections.md)), and **following its plans hasn't been shown to help** (see "Does following it help?"). The panel says both.

```mermaid
flowchart LR
  P["Planner: squad, bank,<br>free transfers, options"] --> I["best-plan.ts<br>the solver's input"]
  D["/tools/data.json<br>expected points by gameweek"] --> I
  I -->|"on 'Find the best plan'"| W["Web Worker"]
  W --> S["transfer-solver.ts<br>the problem and the plan"]
  S <--> X["transfer-search.ts<br>the exact search"]
  W --> R["Plan, other first moves,<br>rolling the transfer"]
  R -->|"Apply"| P
```

| File (`src/lib/stats/`) | What it does |
| --- | --- |
| `transfer-plan.ts` | What a plan and an input are, and which inputs can't be planned for. Loaded with the page. |
| `transfer-solver.ts` | The problem written out in full, who is worth buying, and a plan worked out from its squads by FPL's rules. |
| `transfer-search.ts` | The search. |
| `best-plan.ts` | From the planner's state to the solver's input, and from a plan back to the planner. |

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
- **Chips.** A Triple Captain or Bench Boost set in the planner counts in the first gameweek. A Wildcard or Free Hit isn't planned for, and the panel says so.
- **Equal plans.** The fewest transfers win, then the later ones.
- **Other plans** are the best ones with different transfers in the first gameweek, within a point of the best plan, among the players worth buying: a player whom enough others beat on points and price in every gameweek isn't one (`worthBuying` has the proof that the best plan never needs him).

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

Paid transfers did slightly worse, so the default is none. Looking one gameweek ahead did better than three. It is the best of five settings on eleven gameweeks, so it may be luck, and the default hasn't been changed for it; test it again first.

What the test can't say:

- One season, 11 gameweeks, no doubles or blanks, and 28 good managers whose squads are alike.
- FPL keeps no history of injury flags. A regular who missed the last gameweek wasn't bought, but the plan could keep an injured player the managers knew about. The site's live figures use FPL's flags.
- Only the first gameweek's transfers were followed. In use, the plan would be made again each week.
- The bank and selling prices are assumed, and the minutes model was last fitted on data that includes Gameweeks 1 to 12.
- The crowd's transfers used by the expected points include moves made up to the deadline.

The figures in the panel are `EVIDENCE` in `src/components/features/tools/best-plan.tsx`. Update them when the test is run again.
