# Browser smoke tests

`npm run test:smoke` opens the built site in a browser (Chromium, unless told otherwise) and checks that pages load cleanly and the interactive parts work. It doesn't build anything: it serves the `out/` that is there, which must be the build from the sample data:

```sh
npm run fetch:fixtures
RECAP_CONTENT_DIR=test/fixtures/recaps CREATOR_CALLS_CONTENT_DIR=test/fixtures/creator-calls MANAGER_TEAMS_FILE=test/fixtures/managers.json DEADLINE_ARCHIVE_DIR=test/fixtures/deadline-archive npm run build
npm run test:smoke
```

(`fetch:fixtures` replaces `.data/snapshot.json`: run `npm run fetch` afterwards to get live data back.)

Chromium is Playwright's own (`npx playwright install --only-shell chromium`), or an installed Chrome: `SMOKE_CHROME_PATH=/usr/bin/google-chrome npm run test:smoke`.

## Browsers

One browser a run, named in `SMOKE_BROWSER` (`playwright.config.ts`): `chromium` (the default), `webkit` (Safari's engine, desktop), `iphone` (the same engine with an iPhone 15's screen and touch) and `firefox`. The last three need Playwright's own builds: `npx playwright install webkit firefox`, then `SMOKE_BROWSER=iphone npm run test:smoke`.

The required check, "Lint, Test and Build", runs Chromium. **Cross-browser** (`.github/workflows/cross-browser.yml`) runs the other three on every pull request that touches `src/`, `smoke/` or the sample data, and by hand on any branch (Actions → Cross-browser → Run workflow). It isn't required, so look at it before merging. Its reports are the `smoke-report-<browser>` artifacts, kept 5 days.

**The oldest browsers the site is for: Safari 16.4 (iOS 16.4), Chrome and Edge 111, Firefox 128.** They are the oldest that both Next.js 16 and Tailwind 4 support. Nothing here runs a browser that old: Playwright's builds are the newest of each engine. `test/browser-support.test.ts` keeps newer JavaScript out of the code that runs in the browser, and anything newer in the CSS has to be something the page does without (`text-wrap: balance`, `<details name>`, `scrollbar-gutter`).

A test of the wide layout's own controls (the top bar's menus, sorting by a column's heading, the planner's two columns) is tagged `@wide`, and the iPhone run leaves it out: the phone's version has its own test.

What Playwright's WebKit for Linux doesn't do as Safari does, so no run here shows it:

- It focuses a button when it is clicked. Safari doesn't, so anything that reads `document.activeElement` after a click finds the page's body. `safari.spec.ts` plays this part.
- It doesn't zoom in on a field with text under 16 px. iPhones do, so `pages.spec.ts` and `safari.spec.ts` check the size.
- It has no share sheet, no toolbar that comes and goes (`100dvh`), no on-screen keyboard, no notch (`env(safe-area-inset-*)` is 0) and no Lockdown Mode. Check changes to those on a phone.
- The page doesn't ask for `viewport-fit=cover`, so an iPhone keeps it inside the safe area by itself. Adding that would need side padding for a phone held sideways.
- It can't install the site. `installed.spec.ts` plays that part by answering the stylesheets' `display-mode: standalone` with yes, so check on a phone: the tab bar over the home bar, the colour behind the clock, a link to another site, and the icon.

## The tests

- `pages.spec.ts`: every page in `PATHS` and one of each repeated kind, on a phone screen. A new page in `PATHS` is covered by itself. Each page must load cleanly, fit 390 px, have one h1, set no text under 12 px and draw its shirts at a sane size, have no field that an iPhone zooms in on and show no "Invalid Date" or "NaN".
- `interactions.spec.ts`: the menu, theme, players table, squad planner, comparison, charts and 404 page.
- `accessibility.spec.ts`: axe-core (`axe.ts`) on every page and on what a visitor opens there (a menu, the search, a planner with a squad, the hub's tabs, an error), light on a phone and dark on a desktop (`A11Y_ALL=1` adds the other two), then what axe can't see: the keyboard's place is kept, a change is said once, tables have names and headings, and nothing is lost at 320 px. If axe finds something, fix it: no rule is switched off.
- `search.spec.ts`: what a search engine and a link preview read, straight from the files with no JavaScript: titles, descriptions, canonicals and share pictures, that each tool explains itself in text, and that every player page is linked from a club page.
- `safari.spec.ts`: what an iPhone does differently: focus, field sizes, the sticky bars, blocked storage, the season's picture and a clipboard that isn't there.
- `installed.spec.ts`: the site on a phone's home screen (a way back, the tab bar's place, reloading), the manifest and its icons, and the privacy page's button to clear what is saved.
- `scenarios.spec.ts`: what is particular to a build from a made-up situation in `test/scenarios.ts`. Skipped unless `SMOKE_SCENARIO` names the scenario `out/` was built from. CI does this for `busy-week` (a double being played, and a double, blanks and a postponed match ahead) and `last-gameweek` (no next gameweek):

  ```sh
  npm run fetch:fixtures -- --scenario busy-week   # then build with the four variables above
  SMOKE_SCENARIO=busy-week npm run test:smoke -- pages scenarios
  ```

  One more is for the home page's band, and CI doesn't build it: `before-deadline`, where the page is about a settled gameweek and the next one's deadline passes while it is open. Run it after a change to the band: `SMOKE_SCENARIO=before-deadline npm run test:smoke -- scenarios live -g "page moves on|page's top"`.
- `test.ts`: the server, and the checks every test gets: a console error, a page error, a failed request to the site or any request to another host fails the test.

Find things by role, label and text, never by class name, and don't compare screenshots: the tests should survive a redesign. Take names and ids from the sample data (`site.ts`).

After a failure in CI, download the `smoke-report` artifact, unzip it and run `npx playwright show-report <folder>`: it has a trace of each failed test.
