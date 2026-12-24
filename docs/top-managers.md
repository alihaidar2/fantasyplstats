# Top managers as groups

What two large groups of FPL managers own, captain, bench, buy and sell each gameweek, counted, with nobody named. Shown at `/creators/teams/top-managers/` and as one line on player pages. Whether it predicts points is a separate question, answered in [top-managers-evidence.md](top-managers-evidence.md).

## The groups

| Group | Who | Read again |
| --- | --- | --- |
| **Top 1,000** (`top1000`) | Ranked 1 to 1,000 in FPL's Overall league (id 314), going into the gameweek | Every gameweek |
| **Proven** (`proven`) | Three or more finishes in the top 10,000 in earlier seasons, among the first 2,500 teams registered this season | Once a season |

The top 1,000 are the usual "elite" figure, but they are there *because* their picks have scored this season. That makes them a poor test of anything about this season's points.

The proven group is built so that this season can't affect who is in it:

- **The rule looks at earlier seasons only.**
- **The pool is chosen before the season.** FPL numbers teams in the order they register. Entries 1 to 2,500 registered within a minute or so of the game opening on 23 July 2026, four weeks before the first match. Taking the pool from this season's leaders instead would have picked managers who happen to be doing well now.
- **It is a rich pool.** Keen managers register first. In a probe of 35 teams a band, teams with two or more top-10k finishes were 8 of the 70 below id 10,000 and 2 of the 140 above it.

**Why three finishes and not two.** All 2,500 histories were read on 23 December 2026. One finish in 16 was in the top 10,000, over 9.3 earlier seasons each on average. If every one of those managers were equally good, chance alone would hand many of them two:

| Top-10k finishes | Managers | Expected by chance | Median overall rank now (Gameweek 16) |
| --- | --- | --- | --- |
| None | 1,703 | | 519,534 |
| One | 454 | | 266,289 |
| Two or more | 343 | 298 | 225,033 |
| **Three or more** | **148** | **67** | **159,868** |

Two or more is hardly above chance; three or more is over twice it. The last column played no part in the choice, and says the rule finds managers who are still better than their neighbours. It also says "proven" is not "certain": nearly half could be there by luck.

Limits: people who register in the first minute aren't typical even of good managers, and someone running several teams is counted once for each.

## What is kept

One file per gameweek on the `data` branch, `top-managers/<season>/gw<NN>.json`, beside the [deadline archive](deadline-archive.md). **Counts only: no names, team names or entry ids.** A file is about 3 KB for the proven group and 6 to 7 KB with both, about 2 KB gzipped.

| Field | Contents |
| --- | --- |
| `season`, `gameweek`, `deadline`, `capturedAt` | Which gameweek, and when it was counted |
| `fields` | The columns of each player row: `id`, `owned`, `started`, `captained` (Triple Captains included), `tripled`, `benched`, `bought`, `sold` |
| `groups[].teams`, `missing` | Teams counted, and members whose team wasn't there |
| `groups[].ranked` | Top 1,000: `before` when the ranks were read before the gameweek's first match, `after` when later, so partly a result of it. Proven: `past` |
| `groups[].movers` | Teams whose transfers are in `bought` and `sold`: all but Free Hits and teams with no earlier squad. `null` when transfers weren't looked up |
| `groups[].chips` | Teams playing each chip |
| `groups[].points` | Average points before (`gross`) and after (`net`) transfer costs. `null` until the gameweek settles; the next gameweek's run fills it in |

Teams are counted **as picked at the deadline**. FPL's answer changes once matches are over (substitutes come on, an armband moves), so `asPicked` undoes that, and a late count gives the same figures as a prompt one. The Elite teams page counts teams after substitutions, so the two can differ slightly.

**Effective ownership** is the share starting a player plus the share captaining him, with a Triple Captain counting twice.

The entry ids are needed while counting. They stay in a members file (`.data/top-managers-members.json`, git-ignored) that the workflow keeps in an Actions cache, never in the repository, on the data branch or on the site.

## The workflow

`.github/workflows/top-managers.yml` runs every hour and makes one request to see if anything is due. The site's own builds never fetch any of this.

```mermaid
flowchart LR
  A["Gameweek settles"] -->|"20 requests"| B["Note the top 1,000<br>(before the next deadline)"]
  B --> C["Deadline + 40 min"]
  C -->|"about 2,700 requests, once"| D["Count both groups"]
  D --> E["data branch<br>top-managers/2026-27/gw17.json"]
  E --> F["Next site build"]
```

| Step | Requests |
| --- | --- |
| Anything due? | 1 |
| Note the top 1,000 for the next gameweek | 20 |
| Find the proven managers (once a season, or if the cache is lost) | 2,500 |
| Count a gameweek: this team and the one before, for each manager; a few more for Free Hits; and the final scores of anyone who has left the top 1,000 since last week | about 2,700 |

Requests start at most 5 a second and at most 5 are open at once, so a count takes about 10 minutes. Three refusals (403 or 429) end the run. A gameweek is written only if 95% of each group could be read. If the result can't be kept (a refused push, say), the next try is six hours later, not an hour.

Any failure is harmless: the page keeps showing the last gameweek counted. A gameweek can be counted late, up to the next deadline.

By hand: Actions → Top managers → Run workflow, from master. Put 25 in `sample` for a dry run of about 85 requests that pushes nothing. Locally:

```sh
npm run fetch:top-managers -- --sample 25          # writes nothing
npm run top-managers:eval                          # the test, on the files in .data/deadline-archive
```

## Each August

Nothing to change: the season comes from FPL's first deadline, and the proven list is found again for a new season. Check that league 314 is still "Overall" (the run fails loudly if not).
