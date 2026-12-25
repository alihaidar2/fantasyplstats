# News since the build

The pages are static, and builds can be hours apart. Injuries, chances of playing and prices change in between, and matter most just before a deadline. So four kinds of page ask the site's own API what FPL says now and mark what differs from what they were built with. FPL is never called from the browser.

```mermaid
flowchart LR
  P["A page, when it is opened"] -- "once" --> A["/api/news"]
  A -- "one answer shared by everyone,<br>kept 15 min, 5 before a deadline" --> A
  A -- "1 request, only when<br>someone asks after that" --> F["FPL<br>bootstrap-static"]
  B["Build"] -- "the page's own figures" --> P
  P --> D["Compares the two<br>and marks what is new"]
```

## The parts

| File | What it does |
| --- | --- |
| `api/src/news.ts` | `GET /api/news`: the shared answer. Reads nothing from the request. |
| `src/lib/fpl/news.ts` | The few fields it reads from FPL's 1.8 MB, checked. |
| `src/lib/stats/news-feed.ts` | The answer's format, and the comparison: `newsChange`, `newPrice`, `mergeNews`. |
| `src/lib/stats/news-store.ts` | When a page asks, and what it may use (`newsFor`). |
| `src/components/features/news/use-news.ts` | The store in React, one per tab: `useNews(season, builtAt)`. |
| `src/lib/stats/planner-news.ts` | The planner's data with the news in it. |

## Why it sends the state, not the changes

The API runs apart from the build and can't know which build a visitor's page is from: a tab can be a day old. So it sends every flag and every price as they are, and the page compares them with its own. One answer then fits every page and can be shared, and a page can't be told of a change it already has. The build makes its rows with the same function (`newsRows`), so the two sides can't disagree about what a change is; a test checks that a page finds nothing new in the data it was built from.

Players who left their club more than 14 days ago (about 100 of the 210 flagged) are sent as ids only.

## When

| | |
| --- | --- |
| A page asks | once when it is opened, and again when its tab is come back to after 15 minutes. Never on a timer. Moving between pages within 15 minutes uses the same answer |
| It doesn't ask | in a hidden tab, or when it was built in the last 6 minutes |
| The API keeps an answer | 15 minutes; 5 in the 3 hours before a deadline |
| After FPL fails | the last answer is sent with its true age for up to 6 hours, and FPL is left alone for 1, 2, 4, 8, then 15 minutes |

## What a page may show

- Only news **from its own season**: ids are other players' every August.
- Only news read **more than 6 minutes after its build**. FPL's own answers are up to 5 minutes old, so one read sooner could be from before the build.
- Only **real differences** in status, chance, news or price. With none, or no answer, a page stays as it was built, apart from the time on the availability page and the briefing.
- **In place.** A player page always has two lines for his availability; "Latest news" always has four rows and the briefing's list its five; old text keeps its room (`InPlace`). The planner waits up to 0.8 seconds for the news before it opens, so that a squad isn't drawn twice. `smoke/news.spec.ts` checks that no heading or table moves.
- **Expected points aren't worked out again.** Where a player's flag has changed, his page and the planner say his are from before the news.

## Requests to FPL

Per running instance of the API: at most 12 an hour in a deadline's last 3 hours, 4 an hour otherwise, and none without visitors. If FPL failed every other time it could reach 20 an hour. Never two in the same minute. It shares the live feed's client, which makes one request at a time, so an instance still makes at most five at once; the scores can wait a second or so for it, four times an hour.

## What it costs

Measured on 23 December 2026, with 686 players of whom 214 were flagged: the answer is 11.9 KB, 3.8 KB gzipped. Whether Azure compresses API answers hasn't been checked. A visitor who reads pages for an hour asks about four times, so 1,000 visitors a day are at most a few thousand requests and about 50 MB. The API keeps only the packed answer between requests, not FPL's 1.8 MB.

## Not covered

- The players table, prices page, suspension watch, comparison and home page show the build's figures.
- "Prices on the move" in the briefing updates the players it lists; it doesn't add new ones.
- The counts in the availability page's band, and its lists, are the build's: a newly flagged player is in "Latest news" only.
