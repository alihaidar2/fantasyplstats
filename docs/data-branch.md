# The data branch

What the site keeps because FPL doesn't, and creator calls and recaps, which their workflows publish here because they can't merge their own pull requests into `master`. A build uses the newer of a gameweek's file here and in `content/`; a file that isn't valid is skipped. The `data` branch shares no history with `master`, is never merged and never deployed; workflows commit to it with their own `GITHUB_TOKEN`, and pushing to it starts nothing. Why a branch and not a cache, a release or `master`: [deadline-archive.md](deadline-archive.md#where-it-lives).

| On the branch | Written by | When | Size |
| --- | --- | --- | --- |
| `deadlines/<season>/gw<NN>.json` and `gw<NN>-tools.json` | Deadline archive ([deadline-archive.md](deadline-archive.md)) | 72, 24 and 6 hours before each deadline, then every 20 minutes for the last 3 hours | about 105 KB gzipped a gameweek |
| `prices/<season>/<YYYY-MM>.json` | Price record (below) | once a day, after 03:00 UK | about 1.2 MB a month as written, 380 KB gzipped |
| `top-managers/<season>/gw<NN>.json` | Top managers ([top-managers.md](top-managers.md)) | once after each deadline | about 2 KB gzipped a gameweek |
| `creator-calls/<season>/gw<NN>.json` | Creator calls (`scripts/content-branch.ts`) | as creators publish, in the last 96 hours before a deadline | about 3 KB a gameweek |
| `recaps/<season>/gw<NN>.json` | Recap (`scripts/content-branch.ts`) | once a gameweek, when it is settled | about 30 KB a gameweek |

```mermaid
flowchart LR
  FPL["FPL API"] --> A["Deadline archive<br>before each deadline"]
  FPL --> P["Price record<br>once a day"]
  A --> D[("data branch")]
  P --> D
  D -->|"shallow fetch"| S["Deploy<br>/projections/, /players/prices/"]
  D --> C["Data jobs<br>the check"]
  M["master: recaps, creator calls"] --> C
  R["Recap, Creator calls<br>publish by themselves"] --> D
  C -->|"one issue per problem"| I["GitHub issues"]
```

To read it locally: `git fetch origin data && git worktree add .data/deadline-archive origin/data`. `DEADLINE_ARCHIVE_DIR` points the build and the scripts at another folder.

## Two jobs, one branch

Git refuses a push that isn't built on the branch's newest commit, and neither job ever forces one. A refused job fetches the new tip and starts again from it, so the worst case is a retry:

- the price record (`scripts/data-branch.ts`) tries 5 times, applying the read it already has to the newest file, so FPL is still asked once;
- the deadline archive (bash in its own workflow file) tries 3 times, capturing again each time.

The price record also writes nothing in the last 10 minutes before a deadline, so it can't cost the archive's last capture a retry. `test/data-branch.test.ts` runs both against a real bare repository, the archive's step exactly as its workflow file has it. A new job should use `commitToDataBranch`.

## The price record

FPL moves prices overnight and shows only today's price and the change since the season or gameweek began. The record keeps each day:

```ts
import { loadPriceDays } from "./scripts/price-record-store";

const days = loadPriceDays("2026-27"); // oldest first
days.at(-1)?.changes; // [{ id, code, from: 62, to: 63 }]: tenths of £1m
days.at(-1)?.players.find((p) => p.id === 430); // price, ownership, transfers and the gauge that morning
```

| Part | Contents |
| --- | --- |
| `version`, `season`, `month` | Which file this is. Player ids are only good within a season. |
| `codes` | `[id, code]` for every player seen that month: `code` stays the same across seasons. |
| `days[].date`, `at` | The UK day whose overnight changes are in these prices, and when FPL was read. |
| `days[].gameweek` | The gameweek the transfers count towards. FPL sets them back to 0 at each deadline. |
| `days[].since`, `changes` | Every price that differs from the last day kept: `id`, `code`, `from`, `to`. `since` is that day: normally the day before, earlier when days were missed, `null` for the first record. |
| `days[].players` | One row for every player: `id`, `price`, `owned` (%), `transfersIn`, `transfersOut` (since the deadline), and FPL's gauge as sent: `percent`, `hourlyRate`, `projections` (`[projected_percent, likelihood]` for each `offset`). |
| `days[].locked`, `calibrating` | Players with a `price_change_locked_until`, with the time; players FPL marks `price_change_calibrating`. |
| `days[].totalManagers` | Turns an ownership percentage into a count. |

**Every player, not the most active few hundred.** On 23 December 530 of the 686 players had at least 100 transfers in the gameweek; keeping only those would save about a quarter and lose the players nobody was watching, which a model needs as much.

**Rules.** A day already written is replaced only by a read that has every figure it has and more, so running again is safe. A read with 10% fewer players than the day before is refused. Nothing is recorded before 03:00 UK or outside the season. Adding a column works as in the deadline archive: at the end, nullable, and never reuse a name.

**When.** `.github/workflows/price-record.yml` has nine times a day and the first that arrives after 03:00 UK does the work; the rest see the day is kept and stop without asking FPL. The deploy handles the clocks with one cron for summer and one for winter. Here the script goes by the UK clock instead, because GitHub's schedule is late by hours anyway. 03:00 is safe on both clock-change weekends: the hour that is skipped or repeated is 01:00 to 02:00, so 03:00 comes exactly once, after any 01:30.

By hand: `npm run record:prices -- --dry-run` prints what would be kept and writes nothing.

**On the site.** `/players/prices/` lists the last seven days' changes by night ("Night by night") once there are two days to compare. Until then, or in a build without the branch, the section isn't there.

### The season before this record

Not back-filled. Each player's history (`element-summary`) has his price at every match he was available for, so weekly steps for the whole season can be rebuilt from FPL at any time until it resets in the summer, and the deploy's snapshot already holds them. A copy here would add no day, and no transfers or gauge from the time. If the weekly steps are wanted beyond the season, save them in May, marked as weekly.

### FPL's own price gauge

FPL added `price_change_*` fields in 2026/27 and documents none of them. What was **seen** in three reads on 23 December 2026 (14:12, 16:05 and 20:54 UTC, 686 players); one afternoon, so none of it is a rule:

- `price_change_percent` ran from about −106 to 99. It moved with net transfers: over the five hours Gomez gained 4,794 net transfers and went from 95.5 to 98.7. Not always: Rudoni's went up by 26.6 points and Mateta's by 3.3 while both were being sold, which nothing here explains.
- The same number of transfers moved some players more than others. Among those with 1,500 or more net transfers in those five hours (and leaving out those two), those whose price hadn't changed this gameweek moved about 0.35 to 0.8 points per 1,000 net transfers; those who had already risen, 0.22 to 0.28; those who had already fallen, 0.11 to 0.23.
- `price_change_hourly_rate` was close to recent net transfers per hour (Gomez: 918, then 774, against an average of 999 an hour between those reads).
- `price_change_projections` has three entries. The second and third were a day's movement apart, in a straight line for 673 of the 686 players. The first fitted the same line at between 00:05 and 00:20 UTC in all three reads. That suggests FPL's own reckoning is for around midnight, not the 01:30 usually quoted; it was winter, so it can't say whether that is UK time or UTC.
- `likelihood` went with the projected percentage in bands: 1 from 0 to 20, 2 from 20 to 40, 3 from 40 to about 95, 4 from about 96 to 100 (only seen on falls), 5 from 100, with the sign giving the direction.
- Players with a `price_change_locked_until` had a rate of 0 and a percentage that didn't move: João Pedro gained 16,747 net transfers between two reads and stayed at 0. The times were days ahead, on players with recent injury news and on newly added ones.
- `price_change_calibrating` was `false` for everyone.

**Not seen:** a price change. Whether passing 100 is what moves a price is the obvious guess and hasn't been checked; the record will show it.

### What an honest price model would need

No page predicts prices, and none should until this has been done:

1. **Days.** Both outcomes for every player: who moved and who didn't. On 23 December 48 of 686 players stood at a different price than at the deadline four nights before, about a dozen a night, so allow two months at least.
2. **A baseline to beat.** FPL's own gauge: "will move if the first projection passes 100". If that is nearly always right, publish it as FPL's figure and build nothing.
3. **The right question.** Each record is read after one night's changes and describes the next night's from up to a day before. A forecast made from it is a morning forecast and must be graded as one. A late-evening one would need a second daily read, which isn't kept today.
4. **A walk-forward test.** Fit on the days before, predict the next, never the other way round. Count rises and falls apart, and count misses as well as false alarms: "nobody moves" is right for about 98% of players on a night like those. Give intervals over nights, not over players, because one night's players move together.
5. **Freeze and grade.** Write the forecast down before the change and publish the record, as `/projections/` does.

Skip records whose `since` isn't the day before: their changes can't be dated.

## When a job fails quietly

`.github/workflows/data-jobs.yml` checks what each job should have done by now and opens a GitHub issue when it hasn't. It works by the freshness check's rules (`scripts/freshness-alert.ts`): one open issue per problem; its text is edited on each check, which notifies nobody; a comment only when the problem changes or, once a day, as a reminder; and it closes itself. The issue names the workflow to run by hand.

It runs hourly, and after every run of the jobs it watches, the deploy and the freshness check, because GitHub started this repository's hourly schedules only every three to seven hours in December 2026.

| Issue | Opens when | Closes when |
| --- | --- | --- |
| Deadline archive needs attention | **Before a deadline:** no capture at all with 48 hours left; none from the last day with 18 hours left; no run under way in the last 3½ hours; the record lacks projections or tools data in the last 24 hours. **After it:** no record, the last capture more than 90 minutes early, or the record incomplete. | Before: the capture is there. After: 48 hours on or when the next gameweek's first capture is due, whichever is later. No reminders, since nothing can be done. |
| Daily price record is missing | Today isn't recorded by 15:00 UK. | A day is recorded, or the season ends. |
| Creator calls are missing before a deadline | 24 hours left, no file on master or this branch and no open pull request. | Either appears, or the deadline passes. |
| The clock has stopped | [The clock](clock.md) failed three times in six hours, or reached its daily limit. | It runs again, isn't needed, or is switched off. |
| Gameweek recap is overdue | The latest settled gameweek has no recap, on master or the data branch, and no open pull request 48 hours after its last kickoff (they have taken 19 to 36). | Either appears, or two weeks after the season. |

Every limit is in `DATA_JOB_LIMITS` in `scripts/data-jobs.ts`. When FPL is down nothing can be judged and no issue changes; the freshness check covers a long outage.

The check also starts the clock when it should be running and isn't. That opens no issue.

**The status page** is the run's summary: Actions → Data jobs, the newest run shows each job, its last successful run, what it last kept and what is due next.

To see what it would say at any moment: `npm run check:data-jobs -- --dry-run --now 2026-12-26T09:00:00Z` (with no `GITHUB_TOKEN` it can't see runs or pull requests).
