# Production-readiness plan

Goal: make fantasyplstats.com reliable, secure and low-maintenance again, then ready for search traffic. The predictive model is out of scope for now.

Work through the steps in order, one step per branch and pull request. Every push to `master` deploys to production, so nothing goes to `master` without a PR.

## Decisions

- **Keep the stack:** Next.js (upgrade to 16), React 19, TypeScript, Tailwind 4, shadcn/Radix, TanStack Table. Charts are hand-drawn SVG (Recharts was removed in #106).
- **Change the architecture:** stop calling the FPL API on every visit. Fetch FPL data at build time and publish the whole site as static files (`output: "export"`).
- **Rebuild on a schedule:** GitHub Actions rebuilds and redeploys every 30 minutes on days with Premier League matches, every 2 hours on other days, and once shortly after the nightly price change (01:40 UK time). Match-day runs refetch `element-summary` only for players whose teams have played and reuse the rest from the previous snapshot. If FPL is down or its data fails validation, the build fails and the last good version stays live.
- **Reusable data layer:** `src/lib/fpl/` (client, zod schemas, transforms) has no Next.js or React imports, so a future Azure Function can reuse it for a live match-day mode.
- **Hosting:** keep the existing Azure Static Web App, but deploy plain static files instead of using SWA's hybrid Next.js mode, which is still in preview.

## Findings (November 2026)

### User-facing bugs

- `src/hooks/use-fixture-matrix.ts`: `currentGW` defaults to 1 and `fixture-matrix.tsx` never passes the real gameweek, so the matrix always opens on GW1–6.
- `src/lib/utils.ts` (`buildFixtureMatrix`): in a double gameweek the cell keeps only the last fixture's difficulty, and the average in `use-fixture-matrix.ts` counts both games as one.
- `/players` and `/players/[id]` both download the full `bootstrap-static` payload. The player page does it just to find one player.

### Fragility

- Every visit goes browser → `/api/*` → FPL API, with a one-hour cache. When FPL is down or updating, users see an error.
- Nothing validates FPL responses, so a renamed field breaks the UI silently.
- `src/app/api/player-summary/[id]/route.ts` has no caching, no id validation, and reads `params` synchronously.
- The deploy uses SWA's hybrid Next.js mode (preview).

### Security and maintenance

- `next@15.3.4`: `npm audit` reports 5 vulnerabilities (1 critical, 4 high).
- `next.config.ts` sends `Access-Control-Allow-Origin: *` with POST/PUT/DELETE on `/api/*`, which makes the site an open FPL proxy.
- No tests. The deploy workflow doesn't run lint or type checks, and its actions are on old major versions (`checkout@v3`, `cache@v3`).
- The workflow has no job that closes PR preview environments, so they pile up until SWA's preview-environment cap blocks new ones.
- The build downloads Geist from Google Fonts, so it fails anywhere Google Fonts is unreachable.

### Code health

- `usePlayers` has sorting logic nothing uses (TanStack Table does the sorting). `API_ENDPOINTS.teams` and `APP_CONFIG.version` are unused.
- Data fetching is hand-rolled `useEffect` code in hooks.
- The README describes Vercel and React Query, neither of which is used. The `package.json` repository URL points at `ahaidar/` instead of `alihaidar2/`.

## Step 1: Upgrade and secure

- Require Node 20.9+: add `engines` and `.nvmrc`, and run CI on Node 22 LTS.
- Run `npx @next/codemod@canary upgrade latest` to move to Next.js 16 and the matching React version.
- Replace the `next lint` script with `eslint .`, since `next lint` is removed in Next.js 16. Add a `typecheck` script (`tsc --noEmit`).
- Make `params` async in the player-summary route.
- Load fonts from the `geist` npm package instead of Google Fonts.
- Remove the CORS headers from `next.config.ts`.
- Bring `npm audit --omit=dev` to zero high or critical findings.
- Deploy workflow: update action versions, run lint and typecheck before the build, and add the job that closes PR preview environments.
- Fix the README and `package.json` metadata.

Done when lint, typecheck and build pass locally, the site behaves the same in `npm run dev`, and the PR preview deploy works.

**Done** (#4): Next.js 16, Node 22, async params, local Geist fonts, no CORS headers, a clean `npm audit`, updated actions, and the job that closes PR previews.

## Step 2: Static architecture

Static export changes what Azure deploys, so this step also moves the deploy to `out/` and adds the scheduled rebuilds. Without them, merging would either break production or freeze the data.

### Data layer

- `scripts/fetch-fpl.ts` runs before `next build`. It fetches `bootstrap-static`, `fixtures`, and `element-summary` for each player, with at most about 5 requests at once, timeouts, and retries with backoff. It validates everything with zod and writes a snapshot with a `generatedAt` timestamp to `.data/` (gitignored). Any failure exits non-zero.
- `src/lib/fpl/` holds the throttled client, the zod schemas, types inferred from them, and transforms into slim view models (player row, player detail, fixture matrix). Pages read only these view models. It has no Next.js, React or `@/` imports (an ESLint rule enforces this), so a future Azure Function can reuse it for a live match-day mode.
- On match days, the fetch refetches `element-summary` only for players whose teams have kicked off since the previous snapshot (plus new players and players who changed team) and reuses the rest. Otherwise, or without a usable previous snapshot (missing, invalid, over 24 hours old or from another season), it refetches every player.

### Pages

- `next.config.ts`: set `output: "export"` and use unoptimized images (or plain `<img>`).
- `/fixtures`: a server component builds the matrix and passes it to the client matrix component. The default range starts at the next gameweek (`events[].is_next`, falling back to `is_current`, then the last gameweek).
- Double gameweeks: a cell holds all of that week's fixtures with their difficulties, and averages count every fixture.
- `/players`: send only the columns the table uses.
- `/players/[id]`: `generateStaticParams` for every player, and `generateMetadata` with the player's name.
- The footer shows "Data updated …" from `generatedAt`. Also publish `/health.json` with `generatedAt` and the current gameweek.
- Delete `src/app/api/*` and the `useEffect` fetching hooks.

### Deploy and schedule (moved from step 3)

- The workflow fetches, builds `out/` and deploys it to SWA with `skip_app_build: true`.
- Triggers: push to `master`, pull requests, `workflow_dispatch` (with an option to refetch every player), and four UTC crons. `scripts/plan-run.ts` gates each scheduled run using the previous snapshot's fixtures, in UK time:
  - `5,35 * * * *` and `20 */2 * * *`: every 30 minutes and every 2 hours. Both build only when the previous snapshot's `generatedAt` is older than the day's limit (`MAX_DATA_AGE_MINUTES`: 20 minutes on UK match days, 110 minutes otherwise), not according to which cron fired. (Fix for issue #55: GitHub delayed and dropped runs, and the old rule, keyed on the cron, let the match-day cron skip on a non-match day while the two-hourly runs didn't fire, leaving the data over 6 hours old.)
  - `40 0 * * *` and `40 1 * * *`: 01:40 UK time after the nightly price change. Only the one matching the current GMT or BST offset deploys.
- The previous snapshot persists between runs in the Actions cache. It is saved only after a successful fetch and build.
- A `concurrency` group queues production deploys so they never overlap.
- The deploy job has `pull-requests: write` so the deploy action can comment the preview URL. The rest of the workflow is read-only.

### Tests

- Vitest unit tests for the transforms (matrix building, current gameweek, double and blank gameweeks), the schedule rules, incremental refresh, and the client's retries and throttling. Use small recorded FPL responses in `test/fixtures/` so tests never call FPL.

### Housekeeping

- Commit `AGENTS.md` (written by Next.js) and import it from `CLAUDE.md` with `@AGENTS.md`.
- Drop Node 20 from `engines`: Azure no longer builds the app, and CI uses Node 22.

Done when `npm run build` produces `out/` with every page prerendered, pages show data with JavaScript disabled, tests pass, and the PR preview serves the static site.

**Done** (#5): the site is a static export built from a validated snapshot, deployed to Azure as plain files on push, on PRs and on the UK-time schedule.

## Step 3: Automation

- Deploying `out/`, the schedule, `workflow_dispatch` and the `concurrency` group moved to step 2.
- PR workflow: lint, typecheck, tests, and a build against a small recorded snapshot so PRs don't depend on FPL.
- Keep-alive: GitHub disables scheduled workflows in public repos after 60 days without repository activity. Add a keep-alive step so the schedule survives the off-season.
- Freshness check: a scheduled job reads `https://fantasyplstats.com/health.json` and, if `generatedAt` is more than 6 hours old, first requests a rebuild and, if the data is still stale 90 minutes later, alerts through the "Site data is stale" issue (opened once, edited quietly, commented on only when the reason changes or once a day, closed on recovery) without failing the run; an unreachable site alerts at once, and a daily job opens a "Domain expires soon" issue 30 days before the domain expires.
- Dependabot: npm weekly with minor and patch updates grouped, GitHub Actions monthly.
- `staticwebapp.config.json`: 404 page, cache headers for static assets, basic security headers.

Done when a scheduled run deploys on its own, and pointing the fetch at a bad FPL URL (`FPL_BASE_URL`) makes the run fail while the live site keeps the last good data.

**Done** (#6, #12, #13): CI on PRs from a recorded snapshot, the hourly freshness check (alerting through a "Site data is stale" issue), keep-alive through the GitHub API, Dependabot with auto-merge for minor and patch updates, and `staticwebapp.config.json`. A bad `FPL_BASE_URL` makes the fetch exit 1 and leaves the previous snapshot untouched. Not yet seen: neither scheduled workflow had fired by 22 November 2026, 22:00 UTC, about 1.5 hours after the schedules reached master. Confirm the first scheduled deploy and freshness run in the Actions tab.

## Step 4: Search readiness

- Per-player titles, descriptions and canonical URLs.
- `app/sitemap.ts` and `app/robots.ts`.
- Open Graph images for player pages. Check that they work with static export.
- Lightweight analytics, so traffic can be measured before any decision about ads.

**Done.**
- Every page has its own title, description and canonical URL (with the trailing slash the site serves), from `src/lib/metadata.ts`. Player pages use the player's name, team and position.
- `sitemap.xml` (home, fixtures, players and every player page) and `robots.txt` are prerendered into `out/`.
- Open Graph: one site-wide image, written to `out/opengraph-image/og.png` so Azure serves it as a PNG. Per-player images were measured and dropped: they added about 53 MB to `out/` (94 → 150 MB) for about 2.5 seconds of build time.
- Analytics: Cloudflare Web Analytics (cookieless). The beacon is only in production builds, and only when the `CF_ANALYTICS_TOKEN` Actions secret is set.

## Step 5: Features (more stats, then the AI gameweek recap)

Goal: give people a reason to come back every gameweek. The home page becomes the latest recap, with the free tools around it. The mini-league page and any paid tier come later.

`docs/fpl-api.md` describes every FPL endpoint and field this step relies on. Read it first.

### 5a: More stats (one PR, no AI)

- Widen the zod schemas to keep fields FPL already sends that the site drops. No new endpoints.
  - Players (`bootstrap-static`): `expected_goal_involvements`, the `_per_90` versions of the expected stats, `defensive_contribution` (+ per 90), `clearances_blocks_interceptions`, `tackles`, `recoveries`, `saves_per_90`, `starts`, `chance_of_playing_next_round`, `transfers_in_event`, `transfers_out_event`, `cost_change_event`, `cost_change_start`, and the set-piece order fields.
  - Per-gameweek history (`element-summary`): `goals_scored`, `assists`, `bonus`, `bps`, `defensive_contribution`, `value` (price), `selected` (ownership count), `transfers_balance`.
  - Gameweeks (`events`): `data_checked`, `average_entry_score`, `highest_score`, `most_captained`, `most_transferred_in`, `top_element_info`, `chip_plays`.
- Players table: keep today's columns as the "Overview" view and add switchable views:
  - Attack: xG, xA, xGI (each also per 90), goals minus xG, set-piece badges.
  - Defence: defensive contribution (+ per 90), CBI, tackles, recoveries, xGC per 90, saves per 90.
  - Transfers and price: transfers in and out this gameweek, price change this gameweek and since the start.
  - Minutes and bonus: minutes, starts, bonus, BPS.
  - An availability badge from `chance_of_playing_next_round` on every view.
- Player pages: a price and ownership chart over the season, xG and xA added to the points chart, per-gameweek bonus, BPS and defensive contribution, and set-piece duties.
- Not included: FPL's price-change projection fields (undocumented; watch them first), FPL's own expected points (`ep_next`), and the rank fields.
- Measure `out/` before and after (about 94 MB now; the Free plan allows 250 MB), and keep page data slim.

Done when the new views and charts render from a recorded snapshot and from live data on the PR preview, tests cover the new transforms, and the `out/` size change is in the PR description.

**Done** (#18):
- The schemas keep the listed fields, and the snapshot is now version 2, so a cached version 1 snapshot fails validation and the next fetch refetches every player. The `_per_90` fields arrive as numbers, not strings.
- Transforms in `src/lib/fpl/transforms.ts` add availability (from `status` and `chance_of_playing_next_round`), set-piece duties, goals minus xG, net transfers, price changes in £m, and per-gameweek rows for the player page (a double gameweek's matches added together).
- Players table: Overview, Attack, Defence, Transfers and price, and Minutes and bonus tabs over one TanStack column list. The view is linkable (`/players/#attack`), and the availability badge shows on every view.
- Player pages: set-piece duties, new season stats, and three charts (points with xG and xA, price and ownership, BPS, bonus and defensive contribution). Each chart stacks panels on a shared gameweek axis instead of using two y-axes, and a gameweek-by-gameweek table is built in the browser on demand. The history reaches the browser once, through one client component.
- `out/` grew from 90.8 MB to 105.8 MB (97 → 118 MB on disk) with live data at GW11, mostly in player pages (about 20 KB each). The per-gameweek history grows through the season, adding roughly another 10–15 MB by GW38.
- Follow-up (#19): the table shows FPL's short names with the full name as a tooltip, search matches short, first, second and full names (ignoring case and accents), column widths are fixed, and pages no longer scroll sideways on phones.

### 5b: AI gameweek recap (several PRs, in this order)

An agent investigates each finished gameweek through tools over verified data, writes a short recap, and a deterministic checker verifies every claim before a person approves it.

1. **Tools and checker** (plain code, no AI calls). In `src/lib/recap/`, with no Next.js, React or `@/` imports.
   - Fetch and validate the gameweek: `event/{gw}/live/`, `event-status/`, `dream-team/{gw}/`, `fixtures/?event={gw}`, plus the snapshot. Add zod schemas for the new endpoints.
   - Story-shaped tools that return readable results with season context: `gameweek_summary`, `top_performers`, `player_story`, `find_players`, `ownership_outcomes`, `expected_vs_actual`, `defensive_contributions`, `team_story`, `discipline_and_availability`, `price_changes`, `season_records`, and `submit_recap`. This list is a starting point: the evals decide what to merge, split or drop.
   - Every tool result gets an id and goes into an evidence log.
   - Checker: every number and every player or club name in the recap must appear in tool results the agent received; each claim's numbers must appear in the results it cites; length limits; nothing about betting or odds, no links, no managers' real names. The recap can only cover what the data shows (no team news, quotes or tactics).
   - Tests: tools against recorded data (including double and blank gameweeks), and a set of deliberately broken recaps the checker must reject.

   **Done** (#21): `src/lib/recap/` has the gameweek context (cut off at the gameweek, so replaying a past one sees no later data), the 12 tools with zod inputs exported as JSON Schema, the evidence log, the saved-recap schema with a hand-written sample (`test/fixtures/recap/sample-recap.json`), and the checker. `src/lib/fpl/` fetches and validates the four gameweek endpoints, and the snapshot is version 3 (it now keeps fixture scores, `known_name` and `ranked_count`). The checker also ties each number to its stat ("three assists" needs an assists figure of 3), to the player, club or match it belongs to, and to this gameweek rather than the season unless the sentence says so. Its known gaps are listed at the top of `checker.ts`.
2. **Eval harness.** Record GW1–12 of 2026/27 into `test/fixtures/`. For each gameweek, a reference list of its 3–5 biggest stories (drafted from the data, corrected by hand). A script runs the agent on every recorded gameweek and reports: checker pass rate, story coverage against the references, tool calls, tokens, cost and time.
   - **Done, data half** (#20): `scripts/record-gameweeks.ts` records settled gameweeks into `test/fixtures/gameweeks/` (raw `fixtures/?event=N`, `event/N/live/` and `dream-team/N/`, the `events` array, identity-only teams and players, and trimmed `element-summary` history for everyone who played). GW1–10 are recorded (3.9 MB); GW11–12 hadn't settled on 23 Nov 2026, so re-run the script once they have. Draft reference stories for GW1–10 are in `evals/references/2026-27/` and still need a human review. The scoring script waits for the agent (item 3).
3. **The agent.** Claude API tool use, with limits on tool calls, tokens and time. On a checker failure: one retry with the errors, then a template recap built from the top tool results. Choose between Haiku and Sonnet with the evals. Score writing quality with a different, stronger model (Opus) against a written rubric. Log every run (tool calls, tokens, cost, check results) next to the recap.

   **Done (partial)** (#22): built and tested offline. `src/lib/recap/agent.ts` runs the tool loop behind a small model interface (the Claude API through `@anthropic-ai/sdk`, or a scripted model in tests), with one retry and the template fallback, and saves attempts, tokens, cost and timing with the recap. `npm run recap:eval` runs it over the recorded gameweeks with an Opus judge for story coverage and the quality rubric. No live model call has been made yet: the live evals, and the choice between Haiku and Sonnet, are still to do.

   - **Eval workflow**: `.github/workflows/recap-eval.yml` (Actions → Recap eval → Run workflow) runs `npm run recap:eval` on demand against the real Claude API, signed in with Workload Identity Federation (no API key stored anywhere), and uploads `evals/results/` as an artifact with the summary on the run page. Inputs: writer and judge models, gameweeks, a `ref` to evaluate a tuning branch's code (the run itself must start from master, the only branch the federation rule trusts), and `fake` to test the plumbing without API calls.
   - **Tuning round 1** (recap-tuning PR, 23 Nov 2026): four new tools (`story_candidates`, a ranked shortlist by managers affected and surprise, with season highs; `captaincy`; `transfer_story`; plus runs, week-by-week ownership and transfers in `player_story`, chips, transfers and defensive records in `season_records`, and a match count in `gameweek_summary`), checker fixes for false rejections (shared club nicknames, thresholds, chip words, counts a cited list proves), and a writer prompt that starts from the shortlist. Live evals on GW1–10: Sonnet 5.5 writer with an Opus 5.5 judge went from 76% to 85% story coverage (insight 3.1 to 3.7, story selection 3.3 to 3.7, readability 3.0 unchanged); Opus 5.5 writer with a Fable 5.2 judge from 83% to 91% (3.7 / 3.7 / 2.8 to 4.0 / 4.3 / 3.7), with no template fallbacks. GW8–10 were held out until the final runs. Still open: a `match_moments` tool, counts of named players in the checker ("four hauls: A, B, C and D"), readability with Sonnet, the Haiku re-run, and the choice of model.
4. **Publishing.** A scheduled workflow runs once a gameweek is settled (`finished` and `data_checked` on the event, bonus added and points final in `event-status/`) and no recap exists for it yet. It writes `content/recaps/<season>/gw<N>.json` and opens a PR. A person reads it on the preview and merges it to publish. Recap PRs never auto-merge. (Changed on 30 Dec 2026: a second model reads each recap against the same results, and one that passes both checks publishes itself through the `data` branch. See `docs/recap-checks.md`.) No API key: the workflow signs in with Workload Identity Federation like the eval workflow (`id-token: write`, GitHub's OIDC token exchanged for a short-lived Anthropic token by the SDK, IDs from repository variables), so it must run from master. Spend is capped by the organization's prepaid API credits (no auto-reload).

   **Done** (recap-publisher PR): `npm run recap:publish` (`scripts/publish-recap.ts`, logic in `scripts/recap-publisher.ts`) picks the latest finished gameweek once it is settled and has no recap (never an older one, so a scheduled run can't backfill the season; `--gameweek N` asks for one), builds its no-hindsight context from live FPL data (a full snapshot plus the gameweek's `event/{gw}/live/`, `fixtures/?event={gw}`, `dream-team/{gw}/` and `event-status/`), runs the agent (writer `--model`, default `claude-opus-5-5`) and writes the file only when the model's recap passed the checker: a template fallback exits non-zero and publishes nothing. `--dry-run` writes nothing, `--select-only` only says which gameweek is due, and `--fake --recorded --dry-run` runs offline. `.github/workflows/recap.yml` (Actions → Recap → Run workflow, from master; also every day, every 6 hours, so a midweek gameweek isn't left until Monday) does that, then commits the file as the owner on `recap/<season>-gw<NN>`, opens a "Recap: Gameweek N" PR with the whole recap, model, cost and checker result in its description, and never opens a second one while its PR is open (a branch left by a merged or closed PR is deleted first; a branch with no PR is left for a person). A PR opened with `GITHUB_TOKEN` triggers no `pull_request` workflows, so the workflow then dispatches `ci.yml` on the recap branch (`gh workflow run ci.yml --ref recap/...`), whose job reports the required "Lint, Test and Build" check on the branch's head commit. It never starts the deploy workflow: for an Azure preview, close and reopen the PR. Needs "Allow GitHub Actions to create and approve pull requests" (Settings → Actions → General).
5. **Site.** The home page shows the latest recap with a gameweek stats box, the next deadline, easiest upcoming fixtures, price risers and fallers, most transferred in, and links to Fixtures and Players. Each recap has a permanent page at `/recap/<season>/gw<N>/`, plus an archive. With no recap yet, the home page falls back to the deadline and fixtures view.

   **Done** (#23): `src/lib/recaps.ts` loads and validates `content/recaps/<season>/gw<NN>.json` at build time (`RECAP_CONTENT_DIR` overrides the folder); a misplaced, invalid or unchecked recap fails the build. `/recap/<season>/gw<N>/` pages (stats box from the snapshot's `events`, an AI-and-review note with the model, previous and next links), the `/recap/` archive, metadata and sitemap entries. The home page leads with the latest recap, then the next deadline, easiest fixtures, price risers and fallers and most transferred in, then the tools and a "Mini-league (coming soon)" card; with no recap it opens on the deadline. CI builds once with no recaps and once with the sample from `test/fixtures/recaps/`.

   **Story cards** (recap-story-cards PR, 24 Nov 2026): the GW10 recap read as too verbose, so a recap is now a headline and 4 to 7 typed cards (`src/lib/recap/cards.ts`: numbers, captaincy, players, matches, transfers, notes) with at most a sentence or two of text each, drawn on the recap page and the home page as data graphics (ownership bars, run blocks, scores with club badges; no player photos). Every figure and name is a field, and every card cites its tool results: the checker reads each card as one sentence per figure naming its player, so invented or misattributed numbers are rejected, and a player's ref must be that player. Saved recaps are version 2; version 1 (paragraphs, like the published GW10) still loads and renders until regenerated. `recapToText` renders the cards as text for the judge, the PR body and the page description. Numbers get thousands separators everywhere, and the publisher names the matches or match days an unsettled gameweek is waiting on. Live evals (Opus 5.5 writer, Fable 5.2 judge, GW1–10), against 91% coverage, insight 4.0, selection 4.3, readability 3.7 and 7/10 first-try passes after tuning: run 1 92%, 3.9 / 4.0 / 2.0, 5/10 first try (badges over the word limit); run 2 (longer badges, stricter headline guidance, sentence-style text rendering) 88%, 3.6 / 3.8 / 2.0, 6/10 first try and one template fallback (GW7: the checker misread "4 wins in a row" as a count of wins, fixed afterwards). The judge's readability rubric expects flowing prose, so it marks the terser card text down. After merging, regenerate GW10 (delete `content/recaps/2026-27/gw10.json`, then Actions → Recap → Run workflow with gameweek 10).

   **Card eval** (same PR): the eval judge now reads a card recap card by card (`recapJudgeView` in `text.ts`: type, title, labelled figures, text) and scores readability with a criterion written for cards, with score anchors (`READABILITY_RUBRICS["cards-v1"]` in `judge.ts`: quick to scan, one point per card, the headline lands, labelled numbers, no stat dump or jargon, plain correct text). Paragraph recaps keep `paragraphs-v1`. The report records `readabilityRubric` and the summary prints the judge's readability reasons; readability is not comparable across rubric versions (coverage, insight and story selection are unchanged). The checker also accepts a club's own figure straight after the club in a sentence that goes on to name players, and a match's goals written as "the eight-goal thriller"; both were false rejections in the card eval runs.

Done when a real gameweek has gone through generate, check, PR and merge end to end, a recap with an invented number is rejected by the checker, and the eval report is in the PR that introduces the agent.

### After step 5

- Mini-league page and league recaps: needs an Azure Function that reuses `src/lib/fpl/` and `src/lib/recap/`, with caching per league per gameweek and a league size cap, and App Insights monitoring.
- Paid tier: only after checking FPL's terms, the trademark and tax.

## Step 6: Free toolkit (every FPL dataset gets a home)

Goal: a complete free FPL stats site built only from the FPL data the site already fetches and validates. Rule: if a feature can be calculated from FPL's API data, build it; if it needs another data source or constant model tuning (points predictions, solvers, team news), skip it.

- 6a. Data layer: the snapshot keeps per-match stats, team of the week for settled gameweeks, and live points for the current gameweek (snapshot v4).

  **Done** (#24): snapshot version 4 keeps every fixture's per-player `stats` (the 11 identifiers FPL sends; a new one is kept with a warning), `finished_provisional` and `minutes`; `dreamTeams` for settled gameweeks (fetched once, then reused from the previous snapshot, however old, unless `--full`, a new season, or a player's points for that round no longer match their history); and `live`, the current gameweek's `event/{gw}/live/` (16 stats plus the points breakdown, players with all-zero stats dropped) with `event-status/`, refetched on every build. A cached version 3 snapshot is ignored, so the first v4 run refetches everything. `checkConsistency` warns when a player in match stats, teams of the week or live data is missing from the bootstrap (kept, shown with a placeholder). Typed accessors for the feature steps are in `src/lib/fpl/accessors.ts`. The live snapshot grew from about 3.0 MB to 3.4 MB at GW11 (match stats 245 KB, live 110 KB, teams of the week 5 KB); the new parts reach roughly 1 MB by GW38, when all 380 fixtures have match stats; `out/` is unchanged, since no page reads the new data yet. The CI snapshot now has the recorded match stats, GW1–2 teams of the week and GW3 live data, and the 436 players they name.
- 6b. Players hub: injuries and availability, price changes (this gameweek and season), value rankings (points and xGI per £m), set-piece takers, template team (most-owned XI). Added later (#93): `/players/suspensions/`, suspension watch: players one booking from a ban (and the 15 most-owned two away) with the matches left before their club's cut-off, counted from the club's finished league matches, and everyone FPL marks as suspended.

  **Done** (#25): `/players/availability/` (flagged players grouped by status, most-owned first, with FPL's news and `news_added`), `/players/prices/` (this gameweek's and the season's risers and fallers, net transfers), `/players/value/` (points, xGI and form per £m by position, above a minutes threshold of `max(90, 45 × finished gameweeks)`), `/players/set-pieces/` (every club's takers in FPL's order) and `/players/template/` (the most-owned valid 15 by an exact min-cost flow, its XI, and why ownership isn't effective ownership). Logic in `src/lib/stats/players-hub/`.
- 6c. Teams: league table built from results; a page per club (results, form, goals for and against, clean sheets, xGC, fixtures, top players).

  **Done** (#26): `/teams/` (the table from confirmed and provisional results, with the Premier League's tie-breakers, form, clean sheets and xGC from the goalkeepers' totals when they add up) and `/teams/<slug>/` for all 20 clubs (slugs keyed on the club's stable `code`). Logic in `src/lib/stats/teams.ts`.
- 6d. Matches and gameweeks: results per gameweek, a page per match (scorers, assists, bonus, BPS, cards), team of the week, season dashboard (average and highest scores, captaincy, chips, transfers), double and blank gameweek planner.

  **Done** (#28): `/gameweeks/` (season chart and a row per started gameweek), `/gameweeks/<n>/` (numbers, results and the team of the week on a pitch), `/matches/<id>/` for every match that has kicked off (scorers, stat table, BPS and defensive contributions, provisional bonus while FPL hasn't added it) and `/fixtures/schedule/` (doubles, blanks and postponed matches). Three optional `events` fields added to the schema. Logic in `src/lib/stats/matches/`.
- 6e. Interactive tools (in the browser, from static data): squad and transfer planner (budget, 3 per club, fixtures ahead), player comparison. **Transfer ideas** (#95): for a full squad, the planner suggests up to five single transfers, worst problem first (unavailable or doubtful, hard fixtures, poor form, few starts), with replacements ranked by form, fixtures, starts and points per million, the figures behind each, two alternatives and an Apply button. Elite ownership is shown as a reason and doesn't affect the ranking. **Fixture swings** (#94, `/fixtures/swings/`): done. It lists runs turning easier or harder, the gameweek each turns, and every club's best run in the next 8 gameweeks.

  **Done** (#29): `/tools/planner/` (build a squad within FPL's rules, XI and captain, transfers with hits, chips and the bank, saved in the URL and localStorage) and `/tools/compare/` (2 to 4 players, best values highlighted), both reading `/tools/data.json` (about 40 KB for 436 players, players as tuples), plus a `/tools/` hub. Logic in `src/lib/stats/tools.ts` and `tools-data.ts`.
- 6f. Live: live gameweek points with provisional bonus from BPS; a "how FPL points work" page built from the points FPL actually awarded.

  **Done** (#27): `/live/` (freshness banner, top scorers, a searchable table of everyone who has played, match cards with FPL's or provisional bonus) and `/points/` (the scoring rules per position worked out from the live breakdowns and settled gameweeks, with what the data can't pin down yet). The bonus rule matches FPL's bonus in all 100 recorded GW1–10 matches. Logic in `src/lib/stats/live.ts` and `live-points.ts`.
- 6g. Integration: navigation for the new pages, sitemap, home page tool cards.

  **Done** (#30, which merges #24–#29): a grouped header (Fixtures, Players, Gameweeks and Tools menus plus Teams and Recap; one Menu panel on phones; current section and page marked), cross-links (club names to club pages, results to match pages, live match cards to match pages, the recap stats box to its gameweek page), the sitemap with every new page (clubs, gameweeks and matches; settled gameweeks dated from the next deadline), twelve tool cards on the home page, `PATHS` in `src/lib/site.ts` for every page, one provisional bonus rule for the live and match pages, and `src/lib/stats/` under the framework-free lint rule. To stay under the 250 MB limit, `npm run build` now deletes each page's `__next._full.txt` (an unused copy of `index.txt`; `scripts/prune-export.ts`, which also reports the size and warns from 200 MB) and player pages send their history as number rows: a synthetic GW38 build (780 players, 380 matches) is 147 MB instead of 207 MB.

Not in step 6: price-change predictions (FPL's projection fields are undocumented), and anything needing a manager's team ID or league (built later as rival analysis, step 7g, with a small API).

## Step 7: Creator calls (what the experts say they're doing)

Goal: something no other FPL site has: a record of what well-known FPL creators say they're doing before each deadline, then (later) which of them are actually right. Sources are free podcast RSS feeds only, which are published to be downloaded. Paid sites' team reveals (Fantasy Football Hub, Scout's written reveals, Fix's Elite XI) and YouTube are out: their terms forbid scraping or downloading. Several PRs, in this order.

- 7a. **Capture** (creator-calls-capture PR). `src/lib/creators/` (framework-free, under the same lint rule as `src/lib/fpl/`): the creators and how to spot their team episodes (`sources.ts`), a small RSS reader that also unwraps analytics redirects to the audio file (`feed.ts`), the capture window (from the previous deadline to the next, `window.ts`), the saved file's schema (`calls.ts`) and the extraction (`extract.ts`). A model reads one creator's moves from the transcript and calls `submit_calls`; the checker then requires every player to resolve to exactly one FPL player (a club settles a shared surname) and every pick to quote words that are really in the transcript, rejects a player both bought and sold or a sold captain, and dates each quote from its transcript line. One retry with the errors, then the call is dropped. `npm run creators:capture` (`scripts/capture-creator-calls.ts`) picks each creator's newest team episode since the previous deadline (a final episode over an early-week one), downloads it, transcribes it with `scripts/transcribe.py` (faster-whisper `base.en`, about 16x real time on two CPU cores) and writes `content/creator-calls/<season>/gw<NN>.json`. A call from an early-week episode stays provisional. FPL Harry's calls come from his own podcast (team selection is final, transfer plans are provisional), and FPL Chai's from Scout's feed (always provisional) (#102). Tested with synthetic feeds and transcripts (no real transcripts are committed: they're the creators' content). The site doesn't read the files yet.
- 7b. **Workflow** (creator-calls-workflow PR). `.github/workflows/creator-calls.yml` runs every 6 hours and does nothing until the next deadline is within 96 hours (`--select-only --due-within-hours`). It then captures new team episodes and opens "Creator calls: Gameweek N" on `creator-calls/<season>-gw<NN>`; later runs push to that branch while its PR is open, so the PR grows as creators publish (a branch from a merged or closed PR is deleted and the next run starts from master). The PR body is `callsToText` (`src/lib/creators/text.ts`): the consensus, a table and the quotes. Signs in with Workload Identity Federation like the recap; installs ffmpeg and faster-whisper in a venv and caches pip and the whisper model. `fake` (manual runs) is a plumbing check with no token, no writes and no PR. Transcripts are restored from and saved to an Actions cache around the capture step (`creator-transcripts-…`, saved even when the capture fails part-way), so `force` and retries skip the download and transcription of episodes already transcribed; they stay out of commits, PRs, artifacts and the job summary.
- 7b2. **No person needed**. Built: two models read each episode (`claude-sonnet-5-5`, then `claude-opus-5-5`) and `src/lib/creators/agree.ts` keeps a call only when neither had to guess, they agree on the voice, transfers, captain and chip, and each player bought or sold sounds like a word in a quote. A chip needs a quote too. Notes with misheard names, quotes or remarks about the transcript are left out, and so is any sentence naming someone only one reader wrote. The calls go to the `data` branch and a deploy starts (a pull request opened by a workflow can't pass master's required check, so it could never merge itself). Prompted by Gameweek 18, where the reader had noted its own doubts and nothing acted on them.
- 7c. **Scoring**. Built (`src/lib/creators/score.ts`, pure): once a gameweek settles, each call's captain is graded against the consensus captain (the most-named one that week, never picked with hindsight) and its transfers by points bought minus sold over 1, 3 and 6 gameweeks, each horizon only once settled. Wildcard and Free Hit weeks and uneven moves aren't graded, and hits aren't known. Records per creator count final teams only and carry their sample sizes; there is no overall ranking. Scores are worked out at build time from the snapshot's player histories, so nothing is saved, and only the current season is graded. Later: uncertainty ranges once there are enough gameweeks.
- 7d. **Site**: `/creators/`. Built: the newest gameweek's calls (one card per creator, final teams first), the consensus (most bought, most sold, captaincy split) and a line per earlier gameweek, read at build time from `content/creator-calls/` (`src/lib/creator-calls.ts`, `src/lib/creator-pages.ts`). It is in the menu and the sitemap only once calls are published. Transcript quotes stay in the pull request and never reach the page. It also shows how the newest settled gameweek's calls went and each creator's record (7c). Still to come, once there are enough gameweeks: an accuracy-weighted consensus. Link creators' episodes; never republish transcripts or audio.

- 7e. **Elite teams** (`/creators/teams/`). Built: the real teams of the tracked managers (`src/lib/creators/managers.ts`: the creators with a known FPL entry, plus other well-known managers; every entry id checked against the team it opens) after each deadline. `npm run fetch:managers` (`scripts/fetch-managers.ts`, `src/lib/creators/teams.ts`) reads `entry/{id}/event/{gw}/picks/` for every gameweek of the season, reusing the settled ones from the previous file, into `.data/managers.json`, which is separate from the snapshot and optional: the site builds without it. The deploy workflow fetches it before each build (its own cache; the step can fail without stopping a deploy). It is reused while fresh (110 minutes during a gameweek, for good once settled). The page (`src/lib/manager-pages.ts`, stats in `src/lib/creators/team-stats.ts`) shows captains, what they bought and sold, players they own far more or far less than everyone, the full ownership table, each manager's week, and "said and did": a creator's podcast call beside the team they fielded. It never reads `entry/{id}/` (real names and regions). 28 managers are tracked (#102). New ones need at least two top-10k finishes in FPL's own history. A creator below that has no `fplEntryId`, because setting one adds them to the elite group.

- 7f. **Elite ownership across the site**. Built: with the teams file present, each player page's Owned tile says how many of the tracked managers have the player, and the home page gets an "Elite moves" panel (their three most bought and sold, linking to `/creators/teams/`). Without the file both are left out.
- 7f2. **Your squad against the elite**. Built: a panel on `/creators/teams/` that compares the squad saved in the visitor's squad planner with the tracked managers' ownership: who most of them have that the squad lacks, squad players at most one of them owns, what is in common, and the captain. It runs in the browser (`src/lib/stats/squad-vs-elite.ts`, `src/components/features/creators/squad-vs-elite.tsx`) on ownership tuples the page ships and the planner's own `/tools/data.json`, loaded only when the visitor presses the button. FPL is never called. It is the part of rival analysis that needs no server.
- 7f3. **The season so far**. Built: `fetch:managers` also reads `entry/{id}/history/` (one more request per manager; the teams file is now version 2) and the page gains a table per manager: overall rank and places gained over the last four gameweeks, points, score against the game's average per gameweek, gameweeks above it, best gameweek, hits, chips played, and their record before this season (seasons, top-10k finishes, best rank). A failed history leaves the manager's team in place without a season row.
- 7f4. **Their template team**. Built: the valid 15 the tracked managers own most between them (the same exact squad picker as the Template team page, weighted by how many of them own each player), its XI and the most-captained player, as a pitch on `/creators/teams/`.
- 7f5. **A page per manager** (`/creators/teams/<id>/`). Built: their team as they set it (XI by line, bench, captain and vice, with how many of the tracked managers own each player), this gameweek's transfers, chips played, the season gameweek by gameweek against the average, earlier seasons' finishes, and for a creator their call beside what they did. One page per manager with a team in the file; without the file the route has a single placeholder that renders not-found. The Elite teams tables link to them.
- 7f6. **Elite history** (#92). Built: the teams file (version 3) keeps every gameweek's picks as compact tuples, and `/creators/teams/` has 'Moving in and out': the biggest ownership changes over four gameweeks and who moved first. A Free Hit counts as the squad held before it. `ownershipTrend` on the page's view model has counts by gameweek.
- 7f7. **Trends, ranks and chips** (#98). Built: ownership sparklines for the biggest risers, fallers and most-owned players, every manager's overall rank on a log scale, and a chip tracker (played, still to play, and when) under the two-sets rule, with a 'Chips left' line on each manager's page.
- 7f8. **Season records** (#96). Built: each tracked manager's captaincy record (points not doubled, settled gameweeks only, vice-captain counted when the captain didn't play) and each creator's said-and-did record, which grows as call files are published (GW16 is the first).
- 7f9. **Deadline briefing and RSS** (#97). Built: `/briefing/` pulls the next gameweek's essentials onto one page, and `/feed.xml` (RSS 2.0) lists each recap and each gameweek's creator calls, dated no later than their deadline. Email is still to do.
- 7f10. **A page per creator** (#104, `/creators/<id>/`). Built: their record, every gameweek's call with how it did, and a link to their real team when they are a tracked manager. Transcript quotes still never reach the site. The same PR added structured data (JSON-LD): `WebSite` and `Organization` on the home page, `Article` on recaps, and breadcrumbs on the deep pages.
- 7g. **Rival analysis**. Built (#105): `/tools/rivals/`. Enter your team id and see what your mini-league rivals own that you don't, and where you differ from the elite teams. A visitor's team and league are fetched on demand, and the FPL API must never be called from the browser, so the page calls two managed Azure Functions in `api/` on the Static Web App's Free plan, which reuse `src/lib/fpl/`. The comparison is `src/lib/stats/rivals.ts`. Not monitored. Checked against the real API on the live site on 23 December 2026.
- 7h. **Top managers as groups**. Built (#136): `/creators/teams/top-managers/`. Tested, not shown to predict points (`docs/top-managers-evidence.md`); run again when the season ends.

Rules: only creators who publish under their own name; FPL entry ids change every season, so refresh `fplEntryId` each August (Scout's "Great and the Good" articles link the current ones).

## Step 8: Forward-looking figures, honestly graded

Goal: say something about the next gameweek, and publish how right it turned out to be. Step 6's rule (nothing that needs a model) gives way here on one condition: every forward-looking figure is frozen before the deadline and graded in public afterwards, good weeks and bad.

- 8a. **Deadline archive**. Built (#118): `npm run archive:deadline` and `.github/workflows/deadline-archive.yml` keep what FPL shows before each deadline (expected points, flags, prices, ownership, transfers, fixture difficulty) and the site's tools data on the `data` branch, which is never merged or deployed. GW17 of 2026/27 is the first gameweek kept. It is the input for any backtest of forward-looking figures. See `docs/deadline-archive.md`.
- 8b. **Expected points**. Built (#126): the model in `src/lib/stats/projections/` (start chance and minutes, team strength, xG and xA shares, FPL's scoring; no machine learning), `/projections.json`, and the scorecard at `/projections/`: the next gameweek's 50 highest expected points, the backtest over 130 gameweeks, this season's walk-forward test, and the graded record beside FPL's own expected points and form, from the archive. The archive freezes the site's figures with FPL's. Wording is expected points and start chance, never tips, and there is no captaincy claim. See `docs/projections.md`.
- 8c. **Next**, in this order:
  1. Use the projections where decisions are made. Built: player pages (under the next fixtures), the planner (the lineup's expected points, the figures on the pitch, the player list's sort) and Transfer ideas (the expected gain as a reason and in the cost line, marked when negative). The backtest of the gain in the ranking didn't support it, so the ideas' order is unchanged (`docs/transfer-ideas-evidence.md`). Also built (#134): the home page and the player comparison. Left: testing "leave out ideas with a negative expected gain" again once the archive has more gameweeks.
  2. An in-browser solver over several gameweeks. Built (#139, the planner's Best plan panel): exact, but one move from it wasn't shown to beat making no transfer over Gameweeks 5 to 15 (`docs/transfer-solver.md`). A longer look to six gameweeks and a Wildcard in the plan are built (#168). Planning again every week for six gameweeks beat never making a transfer by 12.3 points, and didn't beat the managers' own; six gameweeks came out 2.2 behind three (−5.8 to 0.6), so three stays the default. One gameweek ahead did better in both tests on 2026/27, but on 87 starting gameweeks of 2023/24 to 2025/26 it came out 2.8 points behind three (−7.2 to 1.4), so three stays (#173). Left: a Free Hit; sets of three transfers in the longer search when paid ones are allowed. The visitor's own estimates are built (#140, "Your view"); later, publish each player's expected points if he starts, so raising a start chance follows the model's own figures. Importing a team is built (#142): the planner loads a squad by FPL team id or pasted link, as it was at the last deadline; still to do, use it in the comparison with the elite.
  3. Grade against other public models, where their terms allow their figures to be kept.
  4. Carry last season's rates and team ratings into August, and grade starts from real `starts` using consecutive archive records.
- 8d. **Second opinions**. Built (#132): `/players/opinions/`, the sources side by side and where they disagree. Later: once the deadline archive has enough gameweeks, test whether agreement or disagreement between sources says anything about points.
- 8e. **Data safety**. Built (#133): alerts for missed data jobs and a daily price record. See `docs/data-branch.md`.
- 8f. **Live match-day mode**. Built (#138): `/api/live` and the pages that follow it. Not yet watched during a real match. See `docs/live-data.md`.
- 8g. **Season-safe addresses**. Built (#135): players by FPL's `code`, matches and gameweeks by season, pages at every old address, and a rehearsal of next August. See `docs/new-season.md`.
- 8h. **Minutes model rebuilt** (#158, `rules-2`, 24 December 2026): start Brier −0.0036 and points rank correlation +0.018 on two held-out seasons. Congestion, competition, return from absence and rotation were tested from league data and added nothing.
- 8i. **Tools and pages of 24 December 2026**: the clock (#144), Mini-league hub stage 1 (#145), deadline calendar (#146), site search (#147), one rule for blanks (#148), watchlist (#149), league simulator, tested and not shown (#150), the saved squad across the site (#151), chip planner (#152), news since the build (#153), rotation planner (#154), differentials (#156) and season leaders (#157); fixes to the planner and hub (#162) and to match-day predictions and jobs (#164), the hub's weekly recap (#163) and catch-up plan (#166), Your season (#167) and its picture to share (#171), the six-gameweek look (#168), the captain comparison (#170), and small fixes with a new README (#172). 25 and 26 December: the mini-league live table and who to cheer for (#165), planning after the deadline (#177), a stricter recap checker (#178, #186) with elite teams and creators' calls in the recap (#99), speaker labels in the podcast transcripts (#113), the site in Safari and Firefox (#181), pictures and descriptions for shared links (#180), news on the remaining lists (#179), squads with four from a club (#182), the chip planner's and differentials' retest (#184) and the accessibility pass (#185). Also: phone install and the privacy page (#191), the site's name and plain answers for searches (#190), fixes from a first visit (#192), and who to cheer for from the deadline on, against one rival, and as a picture (#193). On 27 December: the Experts menu (#195), FPL's scoring rules in one table (#196), deadlines in the visitor's own time and the tools first for visitors with no saved squad (#197), and a home page about the gameweek being played (#198).

## Redesign: Matchday (done)

The owner first chose a "dark data dashboard" look (a sidebar, Space Grotesk and JetBrains Mono, a 1600 px left-aligned container), which shipped for the shell, home, player, recap archive, players hub, comparison, tools index and planner pages. In December 2026 the owner replaced it with **Matchday**, which is now on every page: a green band at the top of each page holding its one h1 and its main thing, white rounded cards on a pale canvas, Geist as the only typeface, pill buttons, generic club shirts instead of badges, a top bar with menus instead of the sidebar (a top bar, menu and floating tab bar on phones), light and dark themes, and nothing set under 12 px. It was built on the integration branch `redesign-matchday` and merged to master in one pull request:

- #116 and #117: the design's tokens and shared classes, Geist, the top-bar shell, `<Band>` and `<Shirt>`.
- #119: home. #120: Creators and Elite teams. #121: the players table and the players hub. #122: fixtures, gameweeks, matches, clubs, live and points. #124: player pages. #125: recaps and the tools (the planner as a pitch with select-then-act, the comparison, rival analysis, the tools index).
- #127: a whole-site QA pass (one figure strip, fixture cell, availability flag and position classes shared across the site; "Teams" renamed "Clubs"; smoke tests for text size, shirt size and requests to other hosts).
- The final branch brought it up to date with master and put `/projections/` on the design.

`CLAUDE.md` describes the design system; the mockups it was built from are not in the repository.

## Later

Left from the Matchday redesign:

- Checks nobody has done yet: a real iPhone, a real screen reader, and the share pictures in WhatsApp. Safari and Firefox are tested by `cross-browser.yml` (#181), and an automatic accessibility check runs on every kind of page (#185). Also the installed site on a real iPhone and Android phone.

Deferred from steps 7 and 8:

- Transfer ideas: the most-bought player in a position still beats the ideas in the backtest (`docs/transfer-ideas-evidence.md`); re-run it once the deadline archive holds a few gameweeks of real pre-deadline transfers, flags and fixture ratings, and revisit the crowd weight and whether hard-run-only ideas earn their place.
- Data jobs: start the deadline archive when none is running near a deadline; move its push onto `commitToDataBranch`; a late-evening price read; watch Top managers too; add `recap.yml` and `creator-calls.yml` to the keep-alive lists.
- Top managers: test the top 1,000 once there are enough lists taken before deadlines, and the proven managers again when the season ends.
- Creator calls by email (RSS is built).
- After two or three match weekends, compare the clock with its replay (docs/clock.md): how many windows it covered from the start, its hours a week and the data's age before deadlines. To cut its hours, lower `waitHours`; to cut FPL requests, raise `CLOCK_DATA_AGE_MINUTES.matchWindow`.
- Live gameweek pages. News since the build is on the players table, prices page, home page and watchlist (#179).
- Transfer ideas: re-run the backtest once a blank gameweek is in the data, and check the live table's per-match figures at the first real double.
- League simulator: test again on Gameweeks 17 onwards with the numbers unchanged, and on some ordinary mini-leagues, before showing it (`docs/league-simulator.md`).
- Mini-league hub: the live table and who to cheer for are built (#165) and matched FPL on their first match day. At under 390 px, the home page's scores line grows by a line while the live feed is failing. A "goal against" line needs the feed to say who is on the pitch.
- Your season: read `entry/{id}/transfers/` once its fields are confirmed; a best-line-up hindsight figure for the bench; try the picture's Share button on real phones.
- Captain comparison: run its test again at the season's end (`docs/captain-picker.md`).
- Chip planner: redone on `rules-2` (#184). The Free Hit and Wildcard figures held up on 102 past gameweeks with drawn squads (13.8 points gained of 16.3 said, and 16.7 of 22.9) but not on the tracked managers' real squads, so they stay hidden until they are tested on ordinary managers' real teams, grouped by the size of the figure. Check Bench Boost again: it said 1.8 points too few (0.2 to 3.8).
- Minutes: European and cup matches and the news text were tested and added nothing (`docs/team-news-evidence.md`). Left: record who creators expect to start, as facts and never shown, and test it after about 15 gameweeks; and test halving the doubt for the second and third gameweeks. With the next `PROJECTION_MODEL`, correct `GOAL_POINTS` for goalkeepers (6, should be 10).
- Rotation planner: use `runAverage` and `BLANK_DIFFICULTY` in place of its own copy in `figuresOf`; test threes.
- Watchlist: tonight's transfers (needs the price record's nightly counts in the browser).
- A picture per recap for shared links.
- The planner's 12% badge can cover the vice-captain badge beside it on narrow phones.

Deferred from steps 1–4:

- Reference stories for GW11 to GW16, so the recap eval's judge can score them. `/players/availability/` (434 KB raw) is the next size target.
- Migrate to TanStack Table v9 (Dependabot's v9 PR broke the build; major updates are ignored for now).
- TypeScript 7: wait until typescript-eslint and Next.js support it (its Dependabot PR failed lint; majors are ignored for now).
- Per-player Open Graph images: dropped for size (about 53 MB more in `out/`). They would also need a route handler, since Next gives a dynamic `opengraph-image` no file extension.

Deferred from step 6:

- CI covers doubles, blanks, postponements, live matches and the end of the season with made-up scenarios (`test/scenarios.ts`). Record a real double gameweek and an in-progress match day when they happen, and compare.
- `out/` growth: about 61 MB at GW16 after the size pass (#101: menu links prefetch on intent, prefetch files of repeated pages pruned, compact props) and the hand-drawn charts (#106), down from 86.9 MB. The older 150 MB estimate for GW38 is out of date. December 2026: five advisories in transitive packages fixed in the lockfile (#103); `npm audit` is clean. Before that: about 150 MB at GW38 by the synthetic estimate (match pages about 32 MB, player pages about 104 MB, gameweek pages about 7 MB). Next levers if it gets tight: trim the player page's markup (most of each payload is server-rendered cards and class strings) and the shared layout's weight (the theme toggle and badge classes ship on every page).
- Verify `event-status`'s `"r"` value ("points confirmed") once FPL sends one.
- The gameweeks dashboard's chip columns only cover the wildcard, free hit, bench boost and triple captain; other chips in `chip_plays` aren't shown.
- The CI fixture snapshot is internally inconsistent (GW3 is current, but GW4–6 fixtures are finished); re-record it from the GW1–10 recordings.
- Azure's free plan caps all environments together at 500 MB, so keep at most 2 PR previews open late in the season.

## Risks to check early

- A new season: `docs/new-season.md` lists the summer jobs. Two don't hide themselves when out of date: the FA's yellow-card thresholds, and FPL's squad and transfer rules in `src/lib/stats/tools.ts`.
- Whether FPL's API accepts requests from GitHub-hosted runners. Test this first in step 2. If it's blocked, move the fetch into an Azure Function that hands the snapshot to the build.
- Request volume: about 700 `element-summary` calls per full build (about 15 seconds at 5 at once). Match-day runs refetch only players whose teams have played.
- Players FPL adds mid-season appear after the next scheduled rebuild.
- Output size: `out/` was about 118 MB at GW11 before step 6, mostly the RSC payload files Next.js writes next to each of the ~670 player pages. Step 6 adds a page per match, gameweek and club; with the duplicate payloads pruned, the estimate for GW38 is about 150 MB. The SWA Free plan allows 250 MB per app, and the build warns from 200 MB.
- Off-season (done, #109): the freshness check stays quiet while FPL is down after the last gameweek (70 days at most) and recovers with the new season's data; failed deploy runs still show in Actions. Sitemap `lastmod` dates now follow each page's content (#109).
