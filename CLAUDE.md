@AGENTS.md

# fantasyplstats

Fantasy Premier League stats site at fantasyplstats.com: AI gameweek recaps (visual story cards), fixture difficulty and a double and blank planner, a players table and player pages with a players hub (injuries, price changes, value, set pieces, template team), the league table and club pages, gameweek and match pages with the team of the week, live points, how FPL scoring works, and a squad planner and player comparison that run in the browser. Built with Next.js, TypeScript and Tailwind as a static export, using data from the unofficial FPL API.

## Current work

Steps 1–4 of `PLAN.md` (production readiness) are done. Step 5 (more stats, then the AI gameweek recap) is in progress: the recap's publishing workflow is built and published its first real recap (GW10, still paragraphs), and recaps are now story cards (`src/lib/recap/cards.ts`): a headline and 4 to 7 typed cards whose every figure and name the checker verifies. Step 6 (the free toolkit) is done once its integration PR is merged. Step 7 (creator calls) is in progress: 7a, capture, is built (`src/lib/creators/`), 7b, the weekly workflow (`creator-calls.yml`), and 7d, the `/creators/` page (`src/lib/creator-calls.ts` loads the published calls, `src/lib/creator-pages.ts` builds the page), and 7c, scoring (`src/lib/creators/score.ts`, worked out at build time from the snapshot: no saved scores). Page paths are in `PATHS` (`src/lib/site.ts`), the navigation (desktop sidebar, phone menu and tab bar) in `src/lib/nav.ts`, and page calculations in `src/lib/stats/`. The look is the dashboard design: colours are CSS variables in `src/app/globals.css` (use `bg-panel`, `text-subtle`, `text-brand` ... and the shared `panel`, `kicker`, `kpi`, `chip` and `stats` classes, not raw gray or emerald), and the fonts are self-hosted in `src/app/fonts.ts`. Every page sits in one container, the layout's `<main className="page">` (side padding 16/24/32 px, max-width 1600 px, left-aligned): pages add no padding, `mx-auto` or `max-w-*` wrappers of their own, and long paragraphs stop at `max-w-prose`. The home page, the player pages and the shell are redesigned; the other pages inherit the tokens and are redesigned in later PRs. `docs/fpl-api.md` is the reference for FPL endpoints and fields. Read `PLAN.md` before starting, and do one step per branch and pull request. Deferred work is under "Later" in `PLAN.md`.

## Commands

- `npm run fetch`: fetch FPL data into `.data/snapshot.json` (`-- --full` refetches every player and every team of the week). Run it before `dev` or `build`. It logs the snapshot's size by part.
- `npm run fetch:fixtures`: write `.data/snapshot.json` from `test/fixtures/` with no network (what the CI workflow builds PRs from; Azure PR previews still fetch live data).
- `npm run dev`: local dev server
- `npm run build`: static export to `out/`, then `scripts/prune-export.ts` deletes each page's unused `__next._full.txt` and reports the size of `out/` (it warns from 200 MB; the host's limit is 250 MB). It also reads the published recaps in `content/recaps/<season>/gw<NN>.json`; an invalid recap fails the build, and with none the home page leaves out the recap panel and keeps the gameweek's numbers, the deadline and the fixtures.
- `RECAP_CONTENT_DIR=test/fixtures/recaps npm run build`: build with the hand-written sample recap instead (what CI's second build does). Never copy it into `content/recaps/`: everything there is published.
- `CREATOR_CALLS_CONTENT_DIR=test/fixtures/creator-calls npm run build`: build the Creator calls page from the hand-written sample calls (CI's second build sets it too). Never copy them into `content/creator-calls/`: everything there is published. An invalid calls file fails the build; with none, the page is a short noindex explanation and the menu leaves it out.
- `npm run lint`: lint (`eslint .`)
- `npm run typecheck`: generate Next.js route types, then `tsc --noEmit`
- `npm test`: Vitest unit tests (no network; they use `test/fixtures/`)
- `npm run recap:eval`: run the recap agent over the recorded gameweeks and score it (`-- --fake` uses scripted models and no network; `--model`, `--judge-model`, `--gameweeks 3,5`). A real run calls the Claude API with whatever credentials the Anthropic SDK finds. Reports go to `evals/results/` (gitignored).
- Recap eval on GitHub: Actions → Recap eval → Run workflow, from master (`.github/workflows/recap-eval.yml`; tick `fake` for a free plumbing check, put a branch in `ref` to evaluate its code). It signs in with Workload Identity Federation, so no API key is stored; it reads the repository variables `ANTHROPIC_FEDERATION_RULE_ID`, `ANTHROPIC_ORGANIZATION_ID` and `ANTHROPIC_SERVICE_ACCOUNT_ID`, plus optional `ANTHROPIC_WORKSPACE_ID` (rule covers several workspaces) and `ANTHROPIC_OIDC_AUDIENCE` (default `https://api.anthropic.com`). Results are a run artifact, kept 30 days.
- `npm run recap:publish`: write the recap of the latest settled gameweek to `content/recaps/<season>/gw<NN>.json` from live FPL data, only if the checker passed the model's recap (`--gameweek 11`, `--model` (default `claude-opus-5-5`), `--dry-run` writes nothing, `--select-only` just says which gameweek is due; `-- --fake --recorded --dry-run` runs offline with a scripted model and the recorded gameweeks). Exits non-zero when the checker rejected it, or the gameweek isn't settled (it names the unfinished or unconfirmed matches and match days) or already has a recap.
- Recap on GitHub: Actions → Recap → Run workflow, from master (`.github/workflows/recap.yml`, optional `gameweek` and `model`; it also runs every day, every 6 hours, and exits quietly when nothing new is settled; a recap branch left by a merged or closed PR is deleted so the recap can be written again, while an open PR stops it). It signs in like the recap eval, commits the recap as the owner on `recap/<season>-gw<NN>`, opens a "Recap: Gameweek N" PR with the recap's cards as text (`recapToText`), and dispatches `ci.yml` on that branch so the required check runs. Read the PR and merge it to publish; it never merges itself. For an Azure preview, close and reopen the PR.

- `npm run creators:capture`: capture creators' podcast calls for the next deadline into `content/creator-calls/<season>/gw<NN>.json` (PLAN.md step 7a; `--gameweek`, `--creator id,id`, `--model` (default `claude-sonnet-5-5`), `--dry-run`, `--force`, `--fake` for a no-model plumbing check, `--select-only` and `--due-within-hours <n>` to just say whether a deadline is due, `--pr-body <file>` for the calls as Markdown). Needs ffmpeg and `pip install faster-whisper` (the model downloads from Hugging Face); audio and transcripts are cached in `.data/creators/`. Never commit transcripts or audio.
- Creator calls on GitHub: `.github/workflows/creator-calls.yml` runs every 6 hours, acts only within 96 hours of a deadline, and opens or updates a "Creator calls: Gameweek N" PR on `creator-calls/<season>-gw<NN>`; merge it to keep the calls. Run it by hand from master (Actions → Creator calls) to pick `gameweek`, `creators` or `model`, tick `force` to read captured episodes again (after a prompt or checker change), or tick `fake` for a plumbing check. Signs in like the recap.

Use Node 22 (`.nvmrc`).

Update this list as later steps in `PLAN.md` add scripts.

## Deploy

- Azure Static Web Apps, through `.github/workflows/azure-static-web-apps-*.yml`. The workflow fetches FPL data, builds `out/` and uploads it with `skip_app_build: true`. It also runs on a schedule (see `SCHEDULES` in `src/lib/fpl/schedule.ts`): the 30-minute and 2-hourly crons both build only when the restored previous snapshot's `generatedAt` is older than the limit for the day (20 minutes on UK match days, 110 minutes otherwise; `MAX_DATA_AGE_MINUTES`), so which cron fired doesn't matter and a delayed or dropped run is caught up by the next. The 01:40 UK price-change crons build as before. Keep the restore step before `scripts/plan-run.ts`.
- Any push to `master` deploys to production. Never push to `master` directly: work on a branch and open a PR. PRs to `master` get an Azure preview environment.
- The deploy token lives in GitHub secrets. Never commit secrets.

## Rules

- Before calling a change done, run lint, typecheck, tests and build, and fix any failures.
- The FPL API is unofficial: validate its responses, keep requests throttled (about 5 at once at most), and never call it from the browser.
- Keep `src/lib/fpl/`, `src/lib/recap/`, `src/lib/stats/` and `src/lib/creators/` free of Next.js, React and `@/` imports (ESLint enforces it), so a future Azure Function can reuse them.
- Every page is written to `out/` several times (HTML plus RSC payloads), and there is one per player, match, gameweek and club: keep repeated pages lean (compact client props, styles on the container rather than every cell).
- Don't add Co-Authored-By trailers or any other AI attribution to commits or pull requests.
