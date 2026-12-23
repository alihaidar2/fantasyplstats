# Browser smoke tests

`npm run test:smoke` opens the built site in Chromium and checks that pages load cleanly and the interactive parts work. It doesn't build anything: it serves the `out/` that is there, which must be the build from the sample data:

```sh
npm run fetch:fixtures
RECAP_CONTENT_DIR=test/fixtures/recaps CREATOR_CALLS_CONTENT_DIR=test/fixtures/creator-calls MANAGER_TEAMS_FILE=test/fixtures/managers.json DEADLINE_ARCHIVE_DIR=test/fixtures/deadline-archive npm run build
npm run test:smoke
```

(`fetch:fixtures` replaces `.data/snapshot.json`: run `npm run fetch` afterwards to get live data back.)

The browser is Playwright's own (`npx playwright install --only-shell chromium`), or an installed Chrome: `SMOKE_CHROME_PATH=/usr/bin/google-chrome npm run test:smoke`.

- `pages.spec.ts`: every page in `PATHS` and one of each repeated kind, on a phone screen. A new page in `PATHS` is covered by itself.
- `interactions.spec.ts`: the menu, theme, players table, squad planner, comparison, charts and 404 page.
- `test.ts`: the server, and the checks every test gets: a console error, a page error, a failed request to the site or any request to another host (except club badges, which get a placeholder) fails the test.

Find things by role, label and text, never by class name, and don't compare screenshots: the tests should survive a redesign. Take names and ids from the sample data (`site.ts`).

After a failure in CI, download the `smoke-report` artifact, unzip it and run `npx playwright show-report <folder>`: it has a trace of each failed test.
