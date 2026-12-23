import { defineConfig, devices } from "@playwright/test";

// The browser smoke tests (npm run test:smoke): they open the built site in
// out/, which must be the build from test/fixtures/ (see smoke/README.md).
// Each worker serves out/ itself on a free port (smoke/test.ts).

const ci = Boolean(process.env.CI);
/** An installed Chrome to use instead of Playwright's own download. */
const chrome = process.env.SMOKE_CHROME_PATH;

export default defineConfig({
  testDir: "smoke",
  globalSetup: "./smoke/check-build.ts",
  fullyParallel: true,
  forbidOnly: ci,
  // No retries: the site is static files on localhost, so a test that only
  // passes the second time has found something.
  retries: 0,
  workers: ci ? 4 : undefined,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  reporter: ci ? [["list"], ["github"], ["html", { open: "never" }]] : [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 900 },
    colorScheme: "light",
    locale: "en-GB",
    trace: "retain-on-failure",
    launchOptions: chrome ? { executablePath: chrome, args: ["--no-sandbox"] } : {},
  },
});
