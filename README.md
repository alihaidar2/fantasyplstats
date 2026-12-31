# FPL Stats

[fantasyplstats.com](https://fantasyplstats.com) is a free Fantasy Premier League site: expected points with a public record of how they did, planning tools, a hub for your mini-league, and a recap of every gameweek. There is no account to make. Your squad, watchlist and settings are kept in your own browser.

## What it does

**Plan your team**

- **Squad planner**: load your team by its FPL id, then plan transfers on a pitch. **Best plan** finds the transfers, line-ups and captains with the most expected points over 1 to 6 gameweeks: exactly for up to three, as a longer look beyond that or with a Wildcard.
- **Chip planner**: what a Bench Boost or Triple Captain is worth to your squad in each of the next three gameweeks, and the doubles and blanks ahead.
- **Captain comparison**: what is known about each likely captain in your squad, side by side.
- **Rotation planner**: pairs of clubs whose fixtures fit together, for two cheap goalkeepers or defenders.
- **Fixtures**: difficulty for any range of gameweeks, doubles and blanks, and runs about to turn.
- **Deadlines**: a briefing for the next one, and a calendar of the rest to subscribe to.

**Follow your season**

- **Mini-league hub**: the title race, who owns what, the chips left, a head to head with any rival, a catch-up plan with the transfers to weigh, and a weekly recap to paste into the group chat.
- **Your season**: where your points were won and lost, by captains, transfers, bench, hits and chips, with a picture of it to share.
- **Live points**: scores and provisional bonus, updated about once a minute during matches.

**Choose players**

- **Expected points** and start chances for every player, with a [public scorecard](https://fantasyplstats.com/projections/): each forecast is saved before the deadline and graded afterwards, beside FPL's own.
- **What others do**: the real teams of well-known top managers, what larger groups of proven managers own and captain, and creators' calls taken from their podcasts and scored later.
- **Every player, club, gameweek and match** has a page. There are also lists of injuries, bans, price changes, set-piece takers, differentials and season leaders, a comparison, a watchlist and a search across the site.

## How it is built

The pages are static, so they are quick and cheap to serve. Only what must be fresh goes through a small API.

```mermaid
flowchart LR
  F["FPL's API"] -- "fetched and validated<br>at build time" --> B["Static build<br>Next.js"]
  B --> S["Azure Static Web Apps"]
  F -- "cached, rate-limited" --> A["Azure Functions<br>live scores, news, teams, leagues"]
  S --> V["Browser"]
  A --> V
```

- **Site**: Next.js 16 (static export), React 19, TypeScript and Tailwind CSS 4. The browser never calls FPL. The charts are hand-drawn SVG and HTML.
- **API**: Azure Functions in [`api/`](api/src/). All visitors share one [live feed](docs/live-data.md), so more visitors don't mean more requests to FPL.
- **Transfer solver**: written for this problem, and runs in a Web Worker in your browser. Up to three gameweeks its answers are proven best; they matched a general-purpose solver in 300 of 300 random cases ([how](docs/transfer-solver.md)).
- **Expected points**: a model of minutes, team strength and scoring rates in plain TypeScript, with no machine-learning library at run time ([the model and its record](docs/projections.md)).
- **AI, checked**: Claude writes the gameweek recaps and picks out creators' calls. Code checks every figure and name in a recap against the data, and a second model reads it for mistakes before it is published.

**Claims are tested.** Before the site says that something helps, it is tried on past gameweeks, and the page gives the result even when it is dull: [low-owned picks](docs/differentials.md) scored no better than popular ones at the same price, and [following the planner](docs/transfer-solver.md#does-following-it-help) didn't beat good managers' own transfers. For newer work the pass mark is [written down before the test is run](docs/minutes-model-plan.md).

**Every change is checked.** A pull request has to pass lint, type checks, unit tests and a build from recorded data. Playwright then opens the built site and fails on a console error, a broken request or a layout that doesn't fit a phone. It does the same for a week with doubles and blanks, and for the last gameweek of a season.

## Run it yourself

You need Node.js 22 (`.nvmrc`).

```bash
git clone https://github.com/alihaidar2/fantasyplstats.git
cd fantasyplstats
npm install
npm run fetch   # FPL's data, into .data/
npm run dev     # http://localhost:3000
```

No keys or environment variables are needed. Offline, use `npm run fetch:fixtures` in place of `npm run fetch`: it makes the same file from recorded answers.

`npm run dev` has no API. To try the mini-league hub or live scores, run `npm run build && npm run serve:api` and open `http://localhost:4316`.

| Command | What it does |
| --- | --- |
| `npm run build` | Every page, as static files in `out/` |
| `npm run lint`, `npm run typecheck`, `npm test` | The checks to run before a pull request |
| `npm run test:smoke` | The browser tests, on a build from recorded data ([how](smoke/README.md)) |

Most of the code is in `src/lib/`: `fpl/` fetches and validates, `stats/` does the sums, `recap/` and `creators/` hold the AI work. None of those four uses React or Next.js. Pages are in `src/app/` and `src/components/`.

## Running the site

Merging to `master` deploys. Scheduled GitHub Actions rebuild the site as FPL's data changes, [save what was known at each deadline](docs/deadline-archive.md), write and publish the recaps, and open an issue if the data goes stale. GitHub runs schedules hours late, so [a clock workflow](docs/clock.md) starts the ones that matter on time. If FPL is down, the last good version stays up.

More: [FPL's API, as far as it is known](docs/fpl-api.md), [what to do each new season](docs/new-season.md) and [the plan and its history](PLAN.md).

## Data and licence

The data comes from the [Fantasy Premier League](https://fantasy.premierleague.com/) API, which is unofficial and can change without notice. This is a fan site, not affiliated with the Premier League or Fantasy Premier League.

The code is under the [MIT licence](LICENSE).
