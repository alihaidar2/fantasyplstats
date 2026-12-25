# Browser smoke tests

`npm run test:smoke` opens the built site in Chromium and checks that pages load cleanly and the interactive parts work. It doesn't build anything: it serves the `out/` that is there, which must be the build from the sample data:

```sh
npm run fetch:fixtures
RECAP_CONTENT_DIR=test/fixtures/recaps CREATOR_CALLS_CONTENT_DIR=test/fixtures/creator-calls MANAGER_TEAMS_FILE=test/fixtures/managers.json DEADLINE_ARCHIVE_DIR=test/fixtures/deadline-archive npm run build
npm run test:smoke
```

(`fetch:fixtures` replaces `.data/snapshot.json`: run `npm run fetch` afterwards to get live data back.)

The browser is Playwright's own (`npx playwright install --only-shell chromium`), or an installed Chrome: `SMOKE_CHROME_PATH=/usr/bin/google-chrome npm run test:smoke`.

- `pages.spec.ts`: every page in `PATHS` and one of each repeated kind, on a phone screen. A new page in `PATHS` is covered by itself. Each page must load cleanly, fit 390 px, have one h1, set no text under 12 px and draw its shirts at a sane size.
- `interactions.spec.ts`: the menu, theme, players table, squad planner, comparison, charts and 404 page.
- `accessibility.spec.ts`: axe-core (`axe.ts`) on every page and on what a visitor opens there (a menu, the search, a planner with a squad, the hub's tabs, an error), light on a phone and dark on a desktop (`A11Y_ALL=1` adds the other two), then what axe can't see: the keyboard's place is kept, a change is said once, tables have names and headings, and nothing is lost at 320 px. If axe finds something, fix it: no rule is switched off.
- `scenarios.spec.ts`: what is particular to a build from a made-up situation in `test/scenarios.ts`. Skipped unless `SMOKE_SCENARIO` names the scenario `out/` was built from. CI does this for `busy-week` (a double being played, and a double, blanks and a postponed match ahead) and `last-gameweek` (no next gameweek):

  ```sh
  npm run fetch:fixtures -- --scenario busy-week   # then build with the four variables above
  SMOKE_SCENARIO=busy-week npm run test:smoke -- pages scenarios
  ```
- `test.ts`: the server, and the checks every test gets: a console error, a page error, a failed request to the site or any request to another host fails the test.

Find things by role, label and text, never by class name, and don't compare screenshots: the tests should survive a redesign. Take names and ids from the sample data (`site.ts`).

After a failure in CI, download the `smoke-report` artifact, unzip it and run `npx playwright show-report <folder>`: it has a trace of each failed test.
