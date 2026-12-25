import { defineConfig, devices, type Project } from "@playwright/test";

// The browser smoke tests (npm run test:smoke): they open the built site in
// out/, which must be the build from test/fixtures/ (see smoke/README.md).
// Each worker serves out/ itself on a free port (smoke/test.ts).

const ci = Boolean(process.env.CI);
/** An installed Chrome to use instead of Playwright's own download. */
const chrome = process.env.SMOKE_CHROME_PATH;

const DESKTOP = { viewport: { width: 1280, height: 900 } };

/**
 * One browser a run, named in SMOKE_BROWSER: Chromium unless told otherwise. The others are Playwright's own builds
 * (`npx playwright install webkit firefox`), and .github/workflows/cross-browser.yml runs them on GitHub.
 */
const BROWSERS: Record<string, Project> = {
  chromium: {
    use: {
      ...devices["Desktop Chrome"],
      ...DESKTOP,
      launchOptions: chrome ? { executablePath: chrome, args: ["--no-sandbox"] } : {},
    },
  },
  // One pixel a point in both of WebKit's: drawn without a graphics card, more make every step slow.
  webkit: { use: { ...devices["Desktop Safari"], ...DESKTOP, deviceScaleFactor: 1 } },
  // Safari's engine with an iPhone's screen, touch and user agent. Tests of the wide layout are tagged @wide.
  iphone: { use: { ...devices["iPhone 15"], deviceScaleFactor: 1 }, grepInvert: /@wide/ },
  firefox: { use: { ...devices["Desktop Firefox"], ...DESKTOP } },
};
const browser = process.env.SMOKE_BROWSER || "chromium";
if (!Object.hasOwn(BROWSERS, browser)) throw new Error(`SMOKE_BROWSER is "${browser}": it must be one of ${Object.keys(BROWSERS).join(", ")}.`);

export default defineConfig({
  testDir: "smoke",
  globalSetup: "./smoke/check-build.ts",
  fullyParallel: true,
  forbidOnly: ci,
  // No retries: the site is static files on localhost, so a test that only
  // passes the second time has found something.
  retries: 0,
  workers: ci ? 4 : undefined,
  // GitHub's machines draw WebKit slowly.
  timeout: browser === "chromium" ? 30_000 : 60_000,
  expect: { timeout: 7_000 },
  reporter: ci ? [["list"], ["github"], ["html", { open: "never" }]] : [["list"]],
  use: {
    colorScheme: "light",
    locale: "en-GB",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: browser, ...BROWSERS[browser] }],
});
