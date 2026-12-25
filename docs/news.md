# News since the build

The pages are static, and builds can be hours apart. Injuries, chances of playing and prices change in between, and matter most just before a deadline. So the pages below ask the site's own API what FPL says now and mark what differs from what they were built with. FPL is never called from the browser.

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
| `src/lib/stats/table-news.ts` | The players table's rows with the news in them, whether their order is from before it, and every price since a build. |
| `src/components/features/news/news-figures.tsx` | The marks, and a flag, a price and a price move that keep themselves up to date in a page the server drew. |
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

## On each page

A new price is bold with ▲ or ▼ before it, and a new flag has a ring round it ("✓" when FPL has taken it away). Beside them the page says when its own figures are from and, apart from that, when the flags and prices were read: "Estimates from 23 Dec, 00:28. Injury news updated 6 minutes ago." It never says only "updated", because expected points, form, transfers and ownership are still the build's. Without an answer it says the first sentence alone; `AsOf` keeps the room for the second.

| Page | What changes |
| --- | --- |
| Player, availability, briefing, planner, captain comparison | As above. The briefing's new prices say what they were |
| Players table | Flags, prices and what they have moved, in every row at once. **No row moves by itself**: the order and the filters use the prices there were when the visitor last sorted or filtered, and if those are old and matter (sorted or filtered by price) the line over the table says so and offers the new ones. Sorting, filtering or changing view takes them too; turning a page doesn't |
| Prices page | Flags, prices and moves in its lists, whose members, order and counts are the build's. A line at the top counts every change since the build and opens a list of them; the names come from `/live/names.json`, fetched only then |
| Home page | The prices, the saved squad's card, and "Highest expected points": a player whose flag has changed has FPL's news in place of his fixture and "before the news" in place of his start chance |
| Watchlist | Everything, compared with the day he was added. It waits up to 0.8 seconds for the news, like the planner; later news moves no card to another place. It isn't asked for with an empty list |

A price keeps adding up from "the Gameweek 17 deadline" when another deadline has passed, because the page names the gameweek. The players table's "± GW" says only "this gameweek", so after a deadline it keeps the build's figure.

A player starred on the players table or his own page is kept with the price and flag on the page, so the watchlist doesn't call them changes later.

## Requests to FPL

Per running instance of the API: at most 12 an hour in a deadline's last 3 hours, 4 an hour otherwise, and none without visitors. If FPL failed every other time it could reach 20 an hour. Never two in the same minute. It shares the live feed's client, which makes one request at a time, so an instance still makes at most five at once; the scores can wait a second or so for it, four times an hour.

## What it costs

Measured on 23 December 2026, with 686 players of whom 214 were flagged: the answer is 11.9 KB, 3.8 KB gzipped. Whether Azure compresses API answers hasn't been checked. A visitor who reads pages for an hour asks about four times, so 1,000 visitors a day are at most a few thousand requests and about 50 MB. Since the home page and the players table ask too, most visits ask once; that adds requests to the API, not to FPL, whose limit above doesn't depend on how many ask. The API keeps only the packed answer between requests, not FPL's 1.8 MB.

## Not covered

- Suspension watch, the comparison, the projections table, value, template and club pages show the build's figures.
- A player FPL has added since the build is in no list until the next one.
- "Prices on the move" in the briefing updates the players it lists; it doesn't add new ones.
- The counts in the availability page's band, and its lists, are the build's: a newly flagged player is in "Latest news" only.
