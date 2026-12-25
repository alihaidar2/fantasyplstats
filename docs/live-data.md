# Live scores and points

The pages are static and a rebuild reaches the site every hour or more, so during a match the live page (`/live/`), the home page's scores, the pages of matches in play and rival analysis update in the browser from the site's own API. FPL is never called from the browser.

```mermaid
flowchart LR
  P["Pages, in every open tab"] -- "about once a minute,<br>only while a match is on" --> A["/api/live"]
  A -- "one answer shared by everyone,<br>kept 60 s" --> A
  A -- "3 requests, at most once a minute" --> F["FPL"]
  B["Build"] -- "the same figures, older" --> P
```

## The parts

| File | What it does |
| --- | --- |
| `api/src/live.ts` | `GET /api/live`: one shared answer, refreshed when it runs out. Reads nothing from the request. |
| `src/lib/stats/live-feed.ts` | The answer's compact format (packed by the API, unpacked by the browser), and `livePhase`, which says what is on. |
| `src/lib/stats/live-poller.ts` | When the browser asks. |
| `src/components/features/live/use-live.ts` | The poller in React, one per tab, and the names (`/live/names.json`, fetched once: the feed has only ids). |

The browser runs the build's own functions (`buildLivePage`, `buildMatch`) on the feed, so points and bonus follow one set of rules. A test checks that both give the same page. These files, and what they import, must not import `src/lib/fpl/index.ts` for anything but types: it brings zod into the page.

**Bonus is never counted twice.** The fixtures and the points are two FPL answers, and one can be newer than the other just as FPL adds a match's bonus. The points breakdown decides: if it lists bonus for a match, nothing is added for that match.

**Ids belong to a season.** FPL gives them to other players and matches every August, so the answer and the names file say which season they are from, and a page ignores one from another (`stateFor`).

## The Mini-league hub's live table

`/tools/rivals/` re-ranks the visitor's league from the same feed, with no request of its own (`src/lib/stats/league-live.ts`, `src/components/features/tools/league-live.tsx`).

```mermaid
flowchart LR
  H["Each team's history"] -- "league total before this gameweek" --> T["Live table"]
  P["Picks at the deadline"] --> A["projectTeam: automatic<br>substitutions, vice-captain"]
  F["/api/live"] -- "who has played,<br>whose matches are over" --> A
  F -- "projectedPoints" --> L["liveTeams"]
  A --> L --> T
  A --> C["Who to cheer for"]
```

- **Totals** start from each team's league total before the gameweek (`titleRace` on the histories, so a league that began after Gameweek 1 is right), never from FPL's current total, which may already hold some of the gameweek's points.
- **Automatic substitutions and the vice-captain** are projected by `projectTeam` (`src/lib/stats/auto-subs.ts`) and shown as "Projected" until FPL makes them after the gameweek's last match. A starter is out only once his club has no match left in the gameweek (a blank or a match without a date counts as none; a double is waited for). A booking from the bench counts as playing. A substitute who hasn't played yet is taken to come on if he plays. `/api/rivals` sends each team's vice-captain and FPL's own `automatic_subs`; once FPL has made its substitutions (it says so, or the multipliers show it) none are projected on top.
- **Who to cheer for** ranks the players with a match in play or to come by what a goal (a clean sheet for goalkeepers and defenders) does to the gap to every rival: the visitor's multiplier less the rival's, times the points in `src/lib/stats/projections/constants.ts`.
- The saved squad's card on `/live/` does not project substitutions: a saved squad has no reliable bench order or vice-captain for the gameweek.

## How often

| What is on | API keeps an answer | A page asks |
| --- | --- | --- |
| A match, from 5 minutes before kick-off | 60 s | When the answer runs out, plus up to 15 s: about once a minute |
| Full time, bonus to come (up to 12 hours) | 3 min | About every 3 minutes |
| Bonus in, match not confirmed yet (up to 12 hours) | 10 min | About every 10 minutes, for late corrections |
| Nothing | 10 min, or until the next match | Not at all; it sets an alarm for the next kick-off |

A page asks nothing if every match was confirmed when it was built, or while its tab is hidden. After a failure it waits 30 seconds, then twice as long each time, up to 10 minutes. The figures on the page are then the last ones it had, or the build's, and it says how old they are. So figures are normally at most about 75 seconds behind FPL's own (which can be behind the match).

## Requests to FPL

Per running instance of the API: 3 a minute during a match (the gameweek's fixtures, everyone's points, the day's status) and the season's fixture list twice an hour, so about 182 an hour. With nothing on, at most 20 an hour, and none without visitors. After a failure it waits 1, 2, 4 and then 5 minutes. A cap of 8 a minute sits behind all of this. The live feed makes one request at a time and rival analysis at most four, so an instance makes at most five at once. `/api/news` ([news.md](news.md)) shares the live feed's one.

The number of visitors doesn't change this. The number of instances does, and Azure decides that: 5 instances would be 15 a minute.

## What it costs

Measured on a recorded gameweek: the full feed is 12 KB (4 KB gzipped); `/live/names.json` is 27 KB (11 KB gzipped), once per visit and build. Whether Azure compresses API answers hasn't been checked, so this uses 12 KB, plus 1 KB for headers.

Assumptions: a match-day visitor keeps a live page open and visible for 20 minutes while a match is on (about 18 requests), there are 10 match days a month, and nobody asks at other times.

| Visitors per match day | Requests a month | Live feed, a month | Requests a second, all at once |
| --- | --- | --- | --- |
| 100 | 18,000 | 0.2 GB | 2 |
| 1,000 | 180,000 | 2.3 GB | 15 |
| 10,000 | 1.8 million | 23 GB | 150 |

The last column is the worst case, everyone watching in the same minute. The Free plan includes 100 GB of bandwidth a month for the whole subscription, and API requests time out after 45 seconds ([quotas](https://learn.microsoft.com/azure/static-web-apps/quotas), [API constraints](https://learn.microsoft.com/azure/static-web-apps/apis-functions)). The pages themselves come on top. No published request limit for the Free plan's managed functions is known to us, so 10,000 a day needs watching.

## Not known yet

Nobody has recorded FPL's answers during a match. The tests wind a recorded gameweek back to what `docs/fpl-api.md` says they look like. The same goes for the picks answer after FPL has made its automatic substitutions: that the two players swap places, and what multiplier a captain who didn't play keeps, is taken from `deadlineOrder` in `team-import.ts` and not from a recorded answer.
