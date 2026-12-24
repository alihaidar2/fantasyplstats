# The clock

`.github/workflows/clock.yml` starts the site's other workflows when they are due, because GitHub's own schedule doesn't. It builds, deploys and writes nothing itself.

## Why

What GitHub did with this repository's schedules from 23 November to 24 December 2026 (383 scheduled runs, read from the Actions API):

| Schedule | Asked for | Came | Gap between runs: median, 9 in 10 under, longest |
| --- | --- | --- | --- |
| Deploy, four crons | 62 a day | 7.1 a day | 2.8 h, 7.3 h, 12.3 h |
| Site freshness, hourly and one daily | 25 a day | 3.6 a day | 6.0 h, 11.5 h, 18.3 h |
| Recap, every 6 hours | 4 a day | 1.6 a day | 12.3 h, 22.5 h, 108 h |

One cron can be told apart from the rest, the deploy's daily 01:40 UTC. It came on 30 of 31 days, **between 5 and 22 hours late**. So runs aren't only dropped: they wait for most of a day. Between 24 November and 22 December the site's data was typically 2½ hours old around matches (limit: 20 minutes), and the first build after the nightly price change came 3 minutes to 17 hours after it, typically 3 hours.

## How it works

```mermaid
flowchart TD
  C["Cron, hourly<br>(arrives hours late)"] --> K
  D["Data jobs check<br>after every other workflow"] -->|"in those hours, and not running"| K
  K["Clock: one run"] --> Q{"What is due?<br>src/lib/fpl/clock.ts"}
  Q -->|"something"| S["Start it<br>(workflow_dispatch)"] --> W
  Q -->|"nothing yet"| W{"In a deadline's or matches'<br>hours, with more to come?"}
  W -->|"yes: sleep, 10 minutes at most"| Q
  W -->|"no"| E["End"]
  W -->|"5 hours are up"| H["Start the next run, end"] --> K
```

The timetable is one pure function, `dueNow(game, state, now)`: the fixtures and deadlines, when the site's data was fetched (`/health.json`), and the workflows' recent runs. A run made by a cron or by hand counts just as much, so nothing is done twice. All times are UK times.

**When it is up.** From 3 hours before a deadline until that day's last match is over. On other match days, from 1 hour before the first kickoff. It goes off after the day's last build, at most 2 hours 50 minutes after the last kickoff. It is never up overnight, on a day without a match, or to bridge the time to the next window. Over the 2026/27 fixtures as they stand that is 19 hours in the middle week, and 37 in the busiest, with two rounds of matches.

**What it starts then:**

| Job | Due |
| --- | --- |
| Deploy | every 30 minutes in the last 2 hours before a deadline, when injuries and prices matter most |
| | every hour in the rest of the window |
| | once 2 hours 20 minutes after the day's last kickoff; the hourly ones make way for it in the half hour before |
| Top managers | 45, 90 and 180 minutes after a deadline |
| Data jobs check | as a deadline's window opens, and 15 minutes after the deadline |

**What it starts if it is due when a clock happens to run**, in a window or because its cron came by at another time. It never waits for these. Their own crons are what they rely on:

| Job | Due |
| --- | --- |
| Deploy | after the nightly price change, 01:40 to 07:00 |
| Price record | from 03:02 until midnight, if the day isn't recorded. Any time before the next change will do |
| Top managers | 20 and 4 hours before a deadline |
| Creator calls | 08:23, 14:23 and 20:23 in the last 96 hours before a deadline, if none ran in the 3 hours before |
| Recap | 07:37, 13:37 and 19:37 for three days, once the gameweek has settled |
| Deadline archive | **off**, see below |

Creator calls and recaps call a paid model, so a failed one isn't tried again before its next slot. A failed price record is, three times, half an hour apart. Deploys that keep failing (FPL is down) are asked for every two hours.

**Every cron still works** and is the fallback. The deploy decides for itself: the clock sends `only_if_older_than`, and `scripts/plan-run.ts` builds only if the data is older than the day's limit, or than the moment named. A person's run leaves it empty and always builds.

## What keeps it in bounds

- **One at a time.** The workflow's concurrency group lets one run and one wait. Later arrivals replace the one waiting and show as cancelled. That is expected.
- **40 requested runs in any 24 hours**, of all these workflows and the clock itself, whoever asked. Then it stops. The busiest 24 hours in the replay below had 27, and a simulated 26 December, up from its first minute, 27.
- **It hands over only when its time was up and its last look worked.** A run that fails starts nothing.
- **The data jobs check starts it again** in those hours when it isn't running, but not after three failures in six hours, not within 10 minutes of a normal end, and not after someone cancelled it. It opens one issue, "The clock has stopped", only when the clock keeps failing or has reached its daily limit. A clock that is off, or has nothing to do, is not a problem.
- No pull request, push or fork can start it, and from another branch it is a three-minute dry run. It uses the run's own `GITHUB_TOKEN` and no secret.

The limits are `CLOCK_LIMITS` (when) and `RUNNER_LIMITS` (how much).

## To stop it

**Actions → Clock → ⋯ → Disable workflow.** A run under way ends at its next look, within ten minutes. The daily keep-alive leaves a clock that was disabled by hand alone. Enable it there to start again.

Or set the repository variable `CLOCK` to `off`. No run starts from then on, but one under way can't see the change: cancel it.

## What it costs, and what it doesn't fix

A replay of 24 November to 22 December, with the fixtures of those weeks and the moments GitHub's scheduled runs really arrived. Ages are the median and what 9 in 10 were under.

| | As it was | With the clock |
| --- | --- | --- |
| Age of the data in the window | 149 min, 377 min | 34 min, 188 min |
| ... in the last 2 hours before a deadline | 169 min, 14 h | 28 min, 197 min |
| First build after the day's last match | median about 1½ h after it was due, longest 18 h | within 7 min of it on 13 of 14 days, once 3 h |
| Clock hours a week | | 16, 26, 15 and 16 |
| Builds a week | 36 | 57 |
| Requests to FPL by the builds a week (estimate) | 14,200 | 17,600 |

**It still starts late, and that is the weak point.** Nothing starts a clock on the minute: it takes one of GitHub's late runs, the clock's own cron or any workflow the data jobs check follows, to arrive inside the window. In the replay's 14 windows:

- one was missed altogether (an evening with one match);
- the other 13 began between 6 and 262 minutes in; 6 of the 14 were under way within the first hour;
- of the 5 deadlines, 2 had passed before the clock came, and only one had it for the whole of its last 2 hours. A deadline's window opens 3 hours before to give those 2 hours a first chance;
- with the clock's cron alone, and no data jobs check, 3 would have been missed.

So the data around matches is much newer on a typical day and still hours old on a bad one. Letting an early arrival wait for up to 2 hours before a window would have had 10 of the 14 begin on time and none missed, for about 8 more hours a week. It was left out to keep the clock modest.

It is a replay, not a measurement: it assumes the crons go on arriving as they did, and has no slow or failed runs. Pushes and runs by hand would bring the check more often than it had here.

**Why no more than this.** A sleeping run holds a machine at GitHub's expense, and Actions is meant for building and publishing a project, not for running as its server. So the clock is up only in the hours when a late build is worst. Scores and live points don't need it: the browser reads them from `/api/live`. What a build adds in the window is prices, injuries, ownership, expected points and match pages, and an hour is soon enough for those except just before a deadline.

On a day without matches a build asks FPL for every player, about 690 requests, which is why the clock leaves those days to the crons. On a match day it asks only for the teams that have played: about 350 late on a full Saturday.

## The other ways

- **More cron entries, at quieter minutes.** The deploy already asks 62 times a day and gets 7. More entries can't be relied on to help, and none would be on time.
- **Longer runs of each workflow**, as the deadline archive does for its last four hours. Good for one job with one moment. For all of them it is several machines asleep instead of one, and a deploy that waits would block the production queue.
- **An environment with a wait timer**, so that GitHub holds the wait and no machine does. The timer has to be set up by hand in the repository's settings, and if it were ever missing the clock would spin. Worth a look if the hours above ever matter.
- **An outside scheduler** would be the most punctual. It needs an account and a token that can start workflows.

## Turning on the deadline archive

The clock can also start the deadline archive at 72, 24, 6 and 4 hours before a deadline, when no run is under way and none has come since the mark. It wouldn't stay up for them outside its own hours. The slots are written and tested but switched off, so that Gameweek 17's capture on Saturday 26 December ran exactly as before.

After 26 December 2026, 12:00 UTC: set `CLOCK_STARTS_DEADLINE_ARCHIVE` to `true` in `src/lib/fpl/clock.ts`, and change the test "is left alone for now" and the table above with it. Nothing else is needed. The archive ignores a run with nothing to capture, and its own cron carries on.

## Trying it

`npx vitest run test/clock.test.ts` runs whole days of it in a second: a match day, a week without matches, the clock changes, the summer, FPL and GitHub down, a runner that dies, an arrival every ten minutes. To see what it would do now, run the workflow with `dry_run` ticked: it starts nothing and ends after three minutes.
