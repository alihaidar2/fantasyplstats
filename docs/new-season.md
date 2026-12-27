# A new season: what to do each summer

FPL starts again every August. Players, matches, clubs and managers' teams all get new ids, so the same number means something else. The site is built so that nothing goes wrong if nobody does anything: old links stay true, last season's pages say what they were, and anything that needs checking hides itself and says it is waiting. This list is what brings those parts back.

```mermaid
flowchart LR
  A["Late May<br>last match settled"] -->|"1. save the season's ids"| B["June to July<br>FPL is down<br>the site keeps its last data"]
  B -->|"FPL opens the new game"| C["The site switches by itself<br>at the next build"]
  C -->|"3 to 12. check rules and ids"| D["Gameweek 1"]
  D --> E["Gameweek 4<br>expected points can start"]
```

## In May or June, before FPL takes the season down

1. **Save what this season's ids meant.** `npm run fetch`, then `npm run season:archive`, and commit `content/seasons/<season>.json`. From Gameweek 34 the build warns while it is missing or out of date. It holds each player's code and name and each match's clubs and score; last season's addresses are built from it. If it is late, the site still works: players who joined since the file was last written get no goodbye page if they leave, and matches with no score on file are shown as "Arsenal v Leeds" with no gameweek. If FPL has already switched, use the last snapshot in the deploy's cache or the `data` branch, whose records have every player's `code`.
2. **Keep the expected-points record.** The page grades the current season only. Put the output of `npm run projections:grade -- --dir <a checkout of the data branch>` in `docs/projections.md`.

## When the new game opens (July)

Nothing has to be pressed: the next scheduled build finds the new season. FPL is often down for days first; the site then keeps its last data, and the freshness check stays quiet for 70 days (`OFF_SEASON_LIMIT_DAYS` in `scripts/freshness.ts`).

| # | Check | File | Until it is done |
| --- | --- | --- | --- |
| 3 | FPL's chip rules: which chips, and the gameweeks of each set. Then change the season. | `CHIP_SETS`, `CHIP_RULES_SEASON` in `src/lib/creators/chips.ts` | The chip tracker is hidden |
| 4 | Every tracked manager's new entry id, checked by opening the team. Then change the season. | the list and `MANAGER_IDS_SEASON` in `src/lib/creators/managers.ts`; `fplEntryId` in `src/lib/creators/sources.ts` | No manager's team is fetched: Elite teams is a short note, and each manager's page says the team isn't here yet |
| 5 | The FA's yellow-card thresholds and cut-offs. | `BOOKING_THRESHOLDS` in `src/lib/stats/players-hub/suspensions.ts` | **Last season's numbers are shown.** They rarely change, but nothing hides them |
| 6 | FPL's scoring, then the model's constants, as [projections.md](projections.md#fitting-the-minutes-model-again) describes. Then change the season, and `PROJECTION_MODEL` if a number changed. | `PROJECTIONS_SEASON` and the tables in `src/lib/stats/projections/constants.ts` | Expected points are hidden everywhere, and `/projections/` says it is waiting. They start at Gameweek 4 in any case |
| 7 | Promoted clubs: a proper name and address, and a shirt. | `CLUB_OVERRIDES` in `src/lib/stats/teams.ts`; `src/lib/shirts.ts` | FPL's short name makes the address (which should then never change), and the shirt is plain |
| 8 | Creators' podcast feeds still work. | `src/lib/creators/sources.ts` | Calls that can't be read are missing |
| 9 | FPL's squad and transfer rules: budget, three per club, five saved free transfers, 4 points a hit. | `BUDGET`, `MAX_PER_CLUB`, `MAX_FREE_TRANSFERS`, `TRANSFER_HIT` in `src/lib/stats/tools.ts` | **Last season's rules are used** by the planner and the Best plan panel; nothing hides them |
| 10 | New fields or stats in FPL's data: read the fetch's warnings. | `docs/fpl-api.md`, `src/lib/fpl/schemas.ts` | A stat the site doesn't know is kept and logged; a missing field stops the build, and the old site stays up |
| 11 | The transfer ideas' weights, once there are ten gameweeks. | `docs/transfer-ideas-evidence.md` | The panel says which season its check was on |
| 12 | FPL's scoring rules, from the Premier League's own scoring guide (`SCORING_RULES_SOURCE`; check its date) and the note on defensive contributions. Then change the season. `test/scoring-rules.test.ts` compares them with the recorded gameweeks, which are 2026/27's, so if a rule changed, record new ones for it. The two notes on red cards rest on those points, not the guide. | `SCORING_RULES`, the labels in `ROWS` and `SCORING_RULES_SEASON` in `src/lib/stats/scoring-rules.ts` | How points work leaves the rules table out and shows only what the points awarded show |

Rehearse any of it first (below), and look at the preview of the pull request.

## What the site does by itself

- **Addresses.** `/players/<code>/`, `/teams/<name>/`, `/matches/<season>/<id>/`, `/gameweeks/<season>/<n>/` and `/recap/<season>/gw<n>/` never mean something else (`src/lib/site.ts`). A match has its page from 36 hours before kick-off, and its old address leads there only while it does. `scripts/old-addresses.ts` runs in every build and writes a small page at each old one: the addresses made of bare ids, from before December 2026, lead to the right player, match or gameweek of 2026/27 for good (`BARE_ID_SEASON`; never change it); a match or gameweek of an earlier season, a player who has left and a relegated club each get a page that says so.
- **Saved squads and links.** Each carries its season. The planner, the comparison and the squad check on Elite teams say that a squad or link is from another season and don't load it. A link with no season is one from 2026/27. The rival page forgets last season's team id.
- **Recaps and creator calls** keep last season's files, with names but no links or shirts, because their ids mean other players now. The home page heads the recap "From last season", and Creator calls has the season in its title, until there is a new one.
- **Live data.** The API's answer and `/live/names.json` carry their season (`src/lib/season.ts`). A page uses them only when they are from its own season (`stateFor` in `src/lib/stats/live-poller.ts`), so a tab left open since May, or a site not rebuilt yet, says updates aren't getting through instead of naming the wrong players. The API drops an old fixture list by itself.
- **Top managers' counts** are kept by season on the `data` branch. The page and the player pages show nothing until a gameweek of the new season is counted, and the proven group is found again from the new entry ids.
- **Totals.** Until the first match kicks off, FPL may still send last season's points for each player. The fetch sets them to nothing (`withoutLastSeasonsTotals` in `src/lib/fpl/snapshot.ts`).
- **The deadline archive** starts a folder for the season on its own.

## Rehearsing it

`scripts/rehearse-season.ts` turns this season's snapshot into next August's and answers as FPL would, so the real scripts and a real build run on it. It never calls FPL.

```sh
cp .data/snapshot.json /tmp/this-season.json
npx tsx scripts/rehearse-season.ts --state new --snapshot /tmp/this-season.json --port 4405 &
export FPL_BASE_URL=http://localhost:4405/api
npm run fetch && npm run fetch:managers && npm run build
unset FPL_BASE_URL; cp /tmp/this-season.json .data/snapshot.json   # put this season back
```

`--state playing` is the same with the first match of Gameweek 1 on. `--state updating` answers with FPL's "being updated" page, and `--state over --out .data/snapshot.json` writes the day after the last match. `test/new-season.ts` makes the data, and `test/new-season.test.ts` checks the pages' figures on it in every test run.

When you add a page or a tool, ask: does it hold an FPL id anywhere that outlives the season (an address, a link, the browser's storage, a committed file)? If so, keep the season beside it, or use `code`.

- Optional: add promoted clubs' nicknames to `CLUB_NICKNAMES` in `src/lib/search.ts`; their names and codes work without them.
