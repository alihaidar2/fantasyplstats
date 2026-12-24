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
  D["Data jobs check<br>after every other workflow"] -->|"needed and not running"| K
  K["Clock: one run"] --> Q{"What is due?<br>src/lib/fpl/clock.ts"}
  Q -->|"something"| S["Start it<br>(workflow_dispatch)"] --> W
  Q -->|"nothing yet"| W{"Anything timed<br>in the next 4 hours?"}
  W -->|"yes: sleep, 10 minutes at most"| Q
  W -->|"no"| E["End"]
  W -->|"5 hours are up"| H["Start the next run, end"] --> K
```

The timetable is one pure function, `dueNow(game, state, now)`: the fixtures and deadlines, when the site's data was fetched (`/health.json`), and the workflows' recent runs. A run made by a cron or by hand counts just as much, so nothing is done twice. All times are UK times.

| Job | Due | Waited for |
| --- | --- | --- |
| Deploy | every 30 minutes from 3 hours before a deadline, or 2 hours before the day's first kickoff, until 3 hours after its last | yes |
| | every 2 hours, 12:00 to 22:00, on the day before a deadline | yes |
| | every 2 hours, 07:00 to 23:00, on other days | no |
| | at 01:40, after the price change, and again when the night's prices are recorded | yes |
| Price record | 03:02 | yes |
| Top managers | 45, 90 and 180 minutes after a deadline | yes |
| | 20 and 4 hours before one | no |
| Creator calls | 08:23, 14:23 and 20:23 in the last 96 hours before a deadline, if none ran in the 3 hours before | no |
| Recap | 07:37, 13:37 and 19:37 for three days, once the gameweek has settled | no |
| Data jobs check | 3 hours 24 minutes before a deadline and 15 minutes after | yes |
| Deadline archive | **off**, see below | yes |

"Waited for" is what keeps the clock running. The rest is started when the clock is up anyway, and otherwise by its own cron. On a quiet day the clock is up for a few hours around the night's price change, and in the summer not at all.

Creator calls and recaps call a paid model, so a failed one isn't tried again before its next slot. A failed price record is, three times, half an hour apart. Deploys that keep failing (FPL is down) are asked for every two hours instead of every 30 minutes.

**Every cron still works** and is the fallback. The deploy decides for itself: the clock sends `only_if_older_than`, and `scripts/plan-run.ts` builds only if the data is older than the day's limit, or than the moment named. A person's run leaves it empty and always builds.

## What keeps it in bounds

- **One at a time.** The workflow's concurrency group lets one run and one wait. Later arrivals replace the one waiting and show as cancelled. That is expected.
- **60 requested runs in any 24 hours**, of all these workflows and the clock itself, whoever asked. Then it stops. The busiest day in the replay below had 42.
- **It hands over only when its time was up and its last look worked.** A run that fails starts nothing.
- **The data jobs check starts it again** when it is needed and isn't running, but not after three failures in six hours, not within 30 minutes of a normal end, and not after someone cancelled it. It opens one issue, "The clock has stopped", only when the clock keeps failing or has reached its daily limit. A clock that is off, or has nothing to wait for, is not a problem.
- No pull request, push or fork can start it, and from another branch it is a three-minute dry run. It uses the run's own `GITHUB_TOKEN` and no secret.

The limits are `CLOCK_LIMITS` (when) and `RUNNER_LIMITS` (how much).

## To stop it

**Actions → Clock → ⋯ → Disable workflow.** A run under way ends at its next look, within ten minutes. The daily keep-alive leaves a clock that was disabled by hand alone. Enable it there to start again.

Or set the repository variable `CLOCK` to `off`. No run starts from then on, but one under way can't see the change: cancel it.

## What it costs

A replay of 24 November to 22 December, with the fixtures of those weeks and the moments GitHub's scheduled runs really arrived:

| | As it was | With the clock |
| --- | --- | --- |
| Age of the data around matches: median, 9 in 10 under | 150 min, 377 min | 18 min, 28 min |
| First build after the price change | 3 min to 17 h, median 3 h | within 3 min on 25 of 28 nights, at worst 3 h |
| Builds a week | 36 | 109 |
| Runs the clock starts a week | | about 120, 82 of them deploys |
| The clock's own time a week | | 77 h, nearly all asleep; 0 to 20 h a day |
| FPL requests by the builds a week (estimate) | 1,800 | 10,000 |

It is a replay, not a measurement: it assumes the crons go on arriving as they did, and has no slow or failed runs. If only the clock's own cron brought it back, and not the data jobs check, the same weeks give 57 hours and 9 in 10 under 123 minutes. The FPL requests are what the 30-minute schedule always meant to make (it asked for more). A build late on a full match day refetches about 350 players. To halve them, raise `CLOCK_DATA_AGE_MINUTES.matchWindow` from 28 to 58.

GitHub-hosted runners are free for public repositories. A sleeping run still holds a machine, which is why the clock ends when nothing is near instead of staying up all week.

## The other ways

- **More cron entries, at quieter minutes.** The deploy already asks 62 times a day and gets 7. More entries can't be relied on to help, and none would be on time.
- **Longer runs of each workflow**, as the deadline archive does for its last four hours. Good for one job with one moment. For all of them it is several machines asleep instead of one, and a deploy that waits would block the production queue.
- **An environment with a wait timer**, so that GitHub holds the wait and no machine does. The timer has to be set up by hand in the repository's settings, and if it were ever missing the clock would spin. Worth a look if the hours above ever matter.
- **An outside scheduler** would be the most punctual. It needs an account and a token that can start workflows.

## Turning on the deadline archive

The clock can also start the deadline archive at 72, 24, 6 and 4 hours before a deadline, when no run is under way and none has come since the mark. The slots are written and tested but switched off, so that Gameweek 17's capture on Saturday 26 December ran exactly as before.

After 26 December 2026, 12:00 UTC: set `CLOCK_STARTS_DEADLINE_ARCHIVE` to `true` in `src/lib/fpl/clock.ts`, and change the test "is left alone for now" and the table above with it. Nothing else is needed. The archive ignores a run with nothing to capture, and its own cron carries on.

## Trying it

`npx vitest run test/clock.test.ts` runs whole days of it in a second: a match day, a week without matches, both clock changes, the summer, FPL and GitHub down, a runner that dies, an arrival every ten minutes. To see what it would do now, run the workflow with `dry_run` ticked: it starts nothing and ends after three minutes.
