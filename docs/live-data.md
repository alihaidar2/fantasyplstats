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

## The top of the home page

While a gameweek is being played the home page's band is about it, at the same address. Which gameweek, how far it has got and the words for it are `src/lib/stats/home-round.ts`; the build's part is `src/lib/home-live.ts`; the band is `src/components/features/home/live-top.tsx`, whose `LiveTop` is the page's one `useLive` (the scores read it too).

| State | Title | Below it |
| --- | --- | --- |
| The deadline has passed, no match has started | Gameweek 17 is locked | The first match and its time |
| A match is on | Gameweek 17 is live | How many are on, over and to come |
| Between matches or match days | Gameweek 17 so far | How many are over, and the next kick-off |
| Every match is over, not all confirmed | Gameweek 17 is over | What FPL hasn't done yet |
| Every match is confirmed, the gameweek isn't settled | Gameweek 17 is over | FPL's final check comes next |
| Settled, with or without its recap | Gameweek 17 is settled | The settled page; without a recap it says so |
| Matches should be on and updates fail | Gameweek 17 so far | "At the last update, ..."; what is on now is a dash |

The newest gameweek that anything knows of wins: the feed, or the clock for 12 hours after a deadline (FPL takes about an hour to move on), or the build. Only a build brings a settled gameweek back. The points are the live page's (`buildLivePage`), so provisional bonus is in them; FPL's average, highest score and ranks are left out until the gameweek is settled. Every piece keeps its room in all states, which `smoke/live.spec.ts` and `smoke/scenarios.spec.ts` check: a change to a piece's height has to be made in each.

Before the season's first gameweek the page is the introduction, and only a build moves it on.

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
  T --> C
```

- **Totals** start from each team's league total before the gameweek (`titleRace` on the histories, so a league that began after Gameweek 1 is right), never from FPL's current total, which may already hold some of the gameweek's points.
- **Automatic substitutions and the vice-captain** are projected by `projectTeam` (`src/lib/stats/auto-subs.ts`) and shown as "Projected" until FPL makes them after the gameweek's last match. A starter is out only once his club has no match left in the gameweek (a blank or a match without a date counts as none; a double is waited for). A booking from the bench counts as playing. A substitute who hasn't played yet is taken to come on if he plays. `/api/rivals` sends each team's vice-captain and FPL's own `automatic_subs`; once FPL has made its substitutions (it says so, or the multipliers show it) none are projected on top.
- **Who to cheer for** is described below.
- The saved squad's card on `/live/` does not project substitutions: a saved squad has no reliable bench order or vice-captain for the gameweek.

## Who to cheer for

The box under the live table lists what would help the visitor most and what would hurt most, among the things that can still happen in the gameweek. It is there from the moment the page has the new teams after a deadline, through the matches, until nobody is left to play.

```mermaid
flowchart LR
  A["projectTeam: each team<br>as FPL will count it"] --> L["cheerLines: one line<br>per goal or clean sheet"]
  F["gameweekFacts: who is left,<br>whose clean sheet is still on"] --> L
  T["Live table: totals now"] -- "the visitor's place<br>before and after" --> L
  L --> B["The box: top 3 each way,<br>the league or one rival"]
  L --> P["The picture (cheer-card.ts)"]
```

**The lines.** Each line is one event in a match that isn't at full time:

- A **goal** from a midfielder or forward that somebody's points count: 5 or 4 points (`GOAL_POINTS`).
- A **clean sheet for a club**, as one line: 4 points for its goalkeeper and each defender and 1 for each midfielder (`CLEAN_SHEET_POINTS`), for every one of them that counts in some team. They keep it or lose it together, so a defender and his goalkeeper are never two lines that disagree.

What a line moves the gap to a rival by is the event's points times the visitor's multipliers, less the same for the rival, on the teams as projected: a captain counts twice, a Triple Captain three times, a vice-captain twice once the armband is projected to him, a substitute once he is projected on, a benched player not at all, and all fifteen with a Bench Boost. A Free Hit needs nothing special: the picks are the Free Hit team. A player both teams count the same moves nothing between them.

**The league, or one rival.** By default the lines are ranked by the gaps to every rival added up ("in all"). The visitor can pick one rival, and then they are ranked by the gap to that rival alone, and the box says how far ahead or behind the visitor is in the table.

**The place.** When the table has season totals, a line also says where the event would put the visitor in it as it stands: "That would take you from 3rd to 2nd." It is the live table's own place (teams level on points share one), worked out from the totals and the line's swings, and it is said only when the place changes.

**When a clean sheet is listed.** While it can still be earned: the club has a match in play or to come in which it hasn't conceded, and the line counts only players whose points don't have a clean sheet from that match yet and who can still reach 60 minutes in it (`canKeep` in `gameweekFacts`: the minutes he has plus what is left of 90). FPL adds the points from the 60th minute; from then they are in the live table and the line goes. The box doesn't say what conceding would then cost, because a player already substituted keeps his clean sheet and the feed doesn't say who is still on the pitch.

**Every sentence is checked by brute force.** `test/cheer-brute.test.ts` builds leagues of 2, 5, 14 and 20 teams on a recorded gameweek at five moments (before kick-off, a first match in play, mid-afternoon, between match days, the last day), with chips, absent captains and substitutes. For every line it adds the event to FPL's answers (the goal to the scorer; the clean sheet to the club's players, each given 60 minutes), sends them through the live feed, and reads the gaps and the visitor's place off the live table before and after. The line's figures must be exactly those, and each sentence is read back by a small parser and must account for every rival once with the right figure. The points come only from `liveTeams` on `projectedPoints`.

**What a line doesn't say.** Each is one event on its own. A goal also ends the other club's clean sheet and brings assists and bonus; a clean sheet needs each player to play 60 minutes. The box says so under "How this is worked out". Nothing in it is a chance or a forecast.

**Before, during and after.**

| State | What the hub shows |
| --- | --- |
| The deadline has passed and FPL is still updating | FPL gives no teams: the page says so and asks again every two minutes (30 times). |
| The live feed is on the new gameweek and the teams read are still last week's | The table says so, and the page reads the teams again by itself: after 5 seconds, then every two minutes (45 times), only while the tab is visible. |
| The teams are new and the feed is still on last week | "The points aren't in yet. This page keeps checking." (the poller's `gameweek`). |
| Before the first kick-off | The box and the table sit above the hub's tabs. On a phone the box comes first: the table has no points yet. |
| Matches in play or still to come | The table first, then the box. A line for a club that is playing says so. |
| Every match at full time | No box: nothing is left to play. The picture is the table alone. |
| Confirmed by FPL | The table moves into the League tab, as before. |
| The feed can't be read | The table says so; no box and no picture. |

**The picture.** "Share it with your league" makes a 1080 × 1350 PNG in the browser: the visitor's team name, the two lists, and the table around the visitor (the leader, then the visitor's neighbours, with a mark where teams are left out), or the whole table once the matches are over. It is the season card's way of making a picture, shared and not copied: `picture-maker.tsx` is the one component that draws, shares, downloads and copies, `season-card-draw.ts` the one painter, and `season-card-layout.ts` has the band, the foot, the colours and the text fitting both use. What is on it is `src/lib/stats/cheer-card.ts`, read from the box's lines and the table and never worked out again; where it goes is `cheer-card-layout.ts`. Nothing is uploaded.

- It says when it was true: the time FPL was asked, on the UK's clock ("As it stood Sun 27 Dec, 15:42 UK time"), and that each line is one goal or clean sheet, not a forecast.
- Rivals appear only by the team names FPL shows everyone in the league, which the hub already shows. No manager names, ids or league name are drawn.
- A name is drawn on one line in its own direction: line breaks and control characters become a space, marks that turn text round are dropped (`drawnName`), a name too long is cut with an ellipsis and never a figure, and inside a line of other words a name is isolated so one written from the right can't reorder the figures beside it.
- A line's effect is given in up to four wordings, fullest first; the layout draws the first that fits whole.

**Considered and left out.**

| Idea | Why not |
| --- | --- |
| "Cheer for this side" as a match's summary | It is only ever true of a clean sheet, which is why that is the club-level line. For goals it is false in general: one club's scorers help and hurt at once. |
| Folding the other side's lost clean sheet into a goal's line | It is true only while that clean sheet is still on and for players who would have played 60 minutes, so the figure would change meaning during a match. The lines stay one event each, and the note says what a goal also does. |
| What conceding costs once a clean sheet is in the table | A substituted player keeps his; the feed has minutes but not who is on the pitch, and its two answers can be a minute or two apart. A wrong "you lose 4" was judged worse than saying nothing. |
| "Your vice-captain's goal counts double if your captain doesn't play" | A conditional on every vice-captain row makes the box harder to read. The armband is counted where the table projects it, and the row says "your vice-captain, with the armband" then. |
| A benched player who may come on | Counted from the moment the table projects him on (a starter is out), marked there "if he plays". Before that he counts for nothing, as in the table. |
| Assists, bonus, saves, defensive contributions, goals from defenders | They can't be pinned to one event as cleanly, or are rare. The points table has assists (`EVENT_POINTS`) but no line uses them. |
| Chances, expected points, "most likely to matter" | No forecasts here: the league simulator failed its test, and the box is arithmetic on the table as it stands. |
| Rivals moving against each other in the place figure | The place needs only each rival's gap to the visitor, so it is exact without it. |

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
