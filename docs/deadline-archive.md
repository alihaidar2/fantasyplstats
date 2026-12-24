# Deadline archive

What FPL showed just before each gameweek's deadline, kept so that forward-looking figures (expected points, start chances, price pressure) can be tested later against what was really known at the time.

## Why

FPL's API only holds today's figures. `ep_next`, `form`, `chance_of_playing_next_round`, `status`, `news`, `now_cost`, `selected_by_percent`, the transfers made since the last deadline, set-piece orders, team strengths and fixture difficulty are all overwritten as the season moves on. Nothing else in this repository keeps them: the deploy keeps one snapshot, and the recap eval's recordings are taken after the matches. A deadline that passes without a capture can never be backtested.

The first gameweek kept is Gameweek 17 of 2026/27.

## What is kept

Two files per gameweek, written together from the same read of FPL:

- `deadlines/<season>/gw<NN>.json`, for example `deadlines/2026-27/gw17.json`: the record described below. About 200 to 250 KB as written, 62 to 80 KB gzipped.
- `deadlines/<season>/gw<NN>-tools.json`: the site's own `/tools/data.json` as a build at that moment would have written it. About 70 KB as written, 24 KB gzipped. See [The site's tools data](#the-sites-tools-data).

```mermaid
flowchart LR
  FPL["FPL API<br>bootstrap-static, fixtures"] --> S["npm run archive:deadline"]
  M[".data/managers.json<br>(deploy's cache)"] -.-> S
  C["content/creator-calls<br>(master)"] -.-> S
  P[".data/snapshot.json<br>(deploy's cache)"] -.-> S
  S -->|"before the deadline only"| D["data branch<br>deadlines/2026-27/gw17.json<br>deadlines/2026-27/gw17-tools.json"]
  D --> R["loadDeadlineArchive(season, gameweek)<br>loadDeadlineToolsData(season, gameweek)"]
```

| Part | Contents |
| --- | --- |
| `season`, `gameweek`, `deadline` | Which deadline this is the view before. |
| `generatedAt` | When FPL was read for the tables below: the last capture before the deadline, normally about 4 minutes before it. |
| `game` | `totalManagers` (turns an ownership percentage into a count), and for this gameweek so far `transfersMade` and `chipPlays`. |
| `playerFields`, `players` | One row per player in `bootstrap-static` (56 columns, listed below). The last four are the site's own projection for the gameweek. |
| `teamFields`, `teams` | Each club's `strength_*` ratings. |
| `fixtureFields`, `fixtures` | Every fixture not yet started, this gameweek's first: gameweek, kickoff, clubs and FPL's difficulty rating for each side. Every later gameweek to the end of the season is kept too, because FPL revises those ratings and dates as well (45 of the 200 ratings of gameweeks 1 to 10 were changed within a month). This is what the fixture pages, the swings and a double or blank looked like at the time. |
| `managers` | The tracked managers' squads, counted per player, from the last gameweek played (their teams for the coming gameweek aren't public before its deadline). `null` when no teams file was at hand. |
| `creators` | How many captured creators bought, sold and captained each player for this gameweek, from the calls file on master. `null` when there was none. |
| `seriesFields`, `series` | Earlier captures of the fast-moving figures: see below. |
| `projections` | Which model made the players' projection columns (`model`) and when the match histories it read were fetched (`historyAt`). `null` when the capture has none; absent in records from before they were added. |

Player columns: `id`, `code`, `webName`, `team`, `position`, `status`, `news`, `newsAdded`, `chanceThis`, `chanceNext`, `nowCost`, `costChangeEvent`, `costChangeStart`, `selectedByPercent`, `transfersIn`, `transfersOut`, `transfersInEvent`, `transfersOutEvent`, `priceChangePercent`, `priceChangeHourlyRate`, `priceChangeProjections`, `priceChangeLockedUntil`, `epThis`, `epNext`, `form`, `pointsPerGame`, `totalPoints`, `eventPoints`, `minutes`, `starts`, `goals`, `assists`, `cleanSheets`, `goalsConceded`, `yellowCards`, `redCards`, `saves`, `bonus`, `bps`, `defensiveContribution`, `influence`, `creativity`, `threat`, `ictIndex`, `xg`, `xa`, `xgi`, `xgc`, `penaltiesOrder`, `directFreekicksOrder`, `cornersOrder`, `risks`, `startChance`, `xMins`, `xPts`, `xPts3`.

Values are FPL's own, with decimals as numbers (`epNext: 4.2`, not `"4.2"`). Prices stay in FPL's unit, tenths of a million (`nowCost: 62` is £6.2m). `priceChangeProjections` is FPL's `price_change_projections` in `offset` order, each `[projected_percent, likelihood]`; FPL doesn't document these, so they are kept as sent to be studied. `epNext` is the expected points for the gameweek the record is for.

### The site's projections

`startChance` (0 to 1; null when the club has no match), `xMins`, `xPts` and `xPts3` are the site's own start chance, expected minutes, expected points and three-gameweek figure for the gameweek, worked out at each capture by the code the build runs ([projections.md](projections.md)). They are here so that what the site said before a deadline can't be changed afterwards: `/projections/` grades them against what happened, beside `epNext` and `form` from the same record.

They are made from the players and fixtures just read from FPL and the match histories in the deploy's last snapshot (restored from its cache). When there is no snapshot, or it is missing a finished match of an earlier gameweek, the four columns are null in that capture and the run logs why; the rest of the record is written as usual. Records from before these columns existed read them as null.

### The series

Transfers, price, ownership, status, `chanceNext`, `epNext` and `priceChangePercent` move all week, and how fast they move is itself useful (a price rise follows the transfer curve, not its end point). So the first capture at or inside each of **72, 24 and 6 hours** before the deadline is kept in `series`, as nine values a player. With the record's own tables, which are the last capture, that gives four points on each player's curve.

Each kept capture adds about 8 KB gzipped to a record of about 62 KB, which is why there are three and not ten. Nothing is lost by that: every capture is a commit on the data branch, so each of the final stretch's captures can still be read from its history (`git log -- deadlines/2026-27/gw17.json`).

### The site's tools data

`gw<NN>-tools.json` is what the squad planner and the comparison load: every player's form, starts, minutes, status, chance and news, price and ownership, each club's fixtures and difficulty for the next 6 gameweeks, matches played, and the tracked managers' ownership (`elite`). It is kept whole, in the site's own format, so the planner's rules can be run again exactly as a visitor would have seen them:

```ts
import { loadDeadlineToolsData } from "./scripts/deadline-archive-store";
import { transferIdeas } from "./src/lib/stats/transfer-ideas";

const tools = loadDeadlineToolsData("2026-27", 17); // decoded as the planner decodes it
const ideas = tools && transferIdeas({ squad: fifteenPlayerIds, bank: 5 }, tools);
```

It is made by the site's own `buildToolsData` (`src/lib/stats/tools-data.ts`), not by a copy of its field list, so a field added to the tools data is in the next capture with no change here. The players and fixtures are the ones just read from FPL. Anything else `buildToolsData` comes to read from a snapshot (players' match histories, say) is taken from the deploy's last snapshot, restored from its cache; that part can be up to two hours older than the rest, and is empty if no cached snapshot is at hand. Today the tools data reads only players and fixtures.

It overlaps the record on purpose. The record is the long-term, self-describing copy; the tools file is the faithful copy of what the site showed. If `TOOLS_DATA_VERSION` is ever raised, files written before need the decoder of their own version: keep it.

The fixture pages and swings need nothing more than the record's `fixtures`; the injury and price pages read player columns that are all in `players`.

## When it is captured

`.github/workflows/deadline-archive.yml` runs every hour and makes one FPL request to see how far the next deadline is.

```mermaid
flowchart LR
  A["more than 72 h<br>nothing"] --> B["72 h mark<br>capture"] --> C["24 h mark<br>capture"] --> E["6 h mark<br>capture"] --> F["last 3 hours<br>every 20 minutes"] --> G["4 minutes before<br>last capture"] --> H["deadline<br>nothing is written again"]
```

GitHub's schedule is often late and sometimes skips a run. So a run that starts within 4 hours of the deadline doesn't end: it waits, captures every 20 minutes through the last 3 hours, and aims its last capture 4 minutes before the deadline (`bootstrap-static` is cached for 5 minutes, so closer gains nothing). One late or missed hourly run doesn't matter; it would take four in a row to miss the final stretch, and even then the 6-hour capture is the record.

Each capture replaces the gameweek's two files and carries the series over. The rules that protect a record (`planDeadlineCapture` and `buildDeadlineArchive` in `src/lib/fpl/deadline-archive.ts`):

- only the gameweek FPL calls next (`is_next`) is ever written;
- never at or after its deadline, by the clock read again after FPL has answered;
- never when one of its matches has started;
- `--force` skips the marks, not these rules.

If a deadline passes with no record, the next runs (for a day) log a warning saying so and write nothing. The Data jobs check opens a GitHub issue for that, and for a capture that is overdue, too early or incomplete: see [data-branch.md](data-branch.md#when-a-job-fails-quietly).

## Where it lives

On the `data` branch, which shares no history with `master` and holds only data. The workflow commits to it directly with its own `GITHUB_TOKEN`.

Why there:

- **Not `master`**: every push to master deploys the site.
- **Not a pull request a gameweek**: the last capture lands minutes before the deadline, with nobody to merge it.
- **Not an Actions cache or artifact**: they expire (7 and 90 days).
- **Not release assets**: they work, but they have no history, and reading them needs the API instead of `git`.

Pushing to `data` starts nothing: the deploy workflow reacts only to master, CI only to pull requests, and a push made with `GITHUB_TOKEN` never starts a workflow. If the push is ever refused (a ruleset on the branch, or reduced token permissions), the run fails and says why; the site doesn't read this branch, so nothing else is affected.

Don't edit the files by hand, and don't rewrite the branch's history.

## Reading it

```sh
git fetch origin data
git worktree add .data/deadline-archive origin/data   # once; later: git -C .data/deadline-archive pull
```

```ts
import { loadDeadlineArchive, listDeadlineArchives } from "./scripts/deadline-archive-store";

const archive = loadDeadlineArchive("2026-27", 17); // null when that gameweek wasn't kept
const salah = archive?.players.find((p) => p.webName === "M.Salah");
salah?.epNext; // what FPL expected of him before the deadline
listDeadlineArchives("2026-27"); // [17, 18, ...]
```

The folder is `DEADLINE_ARCHIVE_DIR`, or `.data/deadline-archive`. Rows come back as objects, whatever order the file's columns are in. `parseDeadlineArchive` (in `src/lib/fpl/`, no file access) does the same from parsed JSON.

To capture by hand: `npm run archive:deadline -- --force --dry-run --show 1,430` prints what would be kept and writes nothing.

## Adding a field

Each file lists its own columns (`playerFields` and the like), and the reader finds columns by name. So:

1. Add the column **at the end** of its table in `src/lib/fpl/deadline-archive.ts` and make it **nullable**. Older records then read it as `null`; nothing else changes and `DEADLINE_ARCHIVE_VERSION` stays.
2. If FPL's field isn't in `archiveElementSchema` yet, add it there as optional, so a record is still written the day FPL drops it.
3. Fill it in `toArchivedPlayer` and add it to the list above.

Never reuse a column's name for a different meaning, and never remove a column or change its unit without raising `DEADLINE_ARCHIVE_VERSION` and keeping a reader for the old version. A field that FPL stops sending is null in later records, and the capture logs a warning that names it.

## Known gaps

- The two files of a full gameweek come to about 105 KB gzipped (80 + 24), a little over the 100 KB first aimed at; the tools copy is the part that was added for replaying the planner.
- Club `strength_attack_*` and `strength_defence_*` were 0 for every club, and `strength` was null, when this was built (December 2026). They are kept as sent.
- The tracked managers' counts are a gameweek behind by nature, and are only present when the deploy's cached teams file is available to the run.
- Nothing is kept here between deadlines beyond the marks above. Each night's price changes have their own record on the same branch: [data-branch.md](data-branch.md).
