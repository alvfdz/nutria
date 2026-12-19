import { defineConfig, devices } from "@playwright/test";

import { E2E_DATABASE_URL } from "./e2e/database";
import { OWNER_SESSION } from "./e2e/owner";

// Not the dev server's port, so `npm run dev` can stay open.
const PORT = 3100;
const ORIGIN = `http://127.0.0.1:${PORT}`;

// The tests that need a real browser (`npm run test:e2e`, which runs
// `next build` first). They drive the production server on a real PostgreSQL.
export default defineConfig({
  testDir: "./e2e",
  // There is one Owner and one database, so the tests take turns.
  workers: 1,
  // No retries, in CI either: a flaky test should be seen and fixed.
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI
    ? [["list"], ["github"], ["html", { open: "never" }]]
    : "list",
  use: {
    baseURL: ORIGIN,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    // Creates the Owner through `/setup` and saves the session. The other
    // tests start signed in with it, since sign-in is rate-limited.
    { name: "first-run", testMatch: "first-run.setup.ts" },
    {
      name: "desktop",
      testIgnore: "mobile.spec.ts",
      dependencies: ["first-run"],
      use: { ...devices["Desktop Chrome"], storageState: OWNER_SESSION },
    },
    // Only what the narrow layout changes, not the whole suite again.
    {
      name: "mobile",
      testMatch: ["mobile.spec.ts", "calendar.spec.ts"],
      dependencies: ["first-run"],
      use: { ...devices["Pixel 7"], storageState: OWNER_SESSION },
    },
  ],
  webServer: {
    command: "node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON e2e/serve.ts",
    url: `${ORIGIN}/login`,
    // A server left running would keep the last run's Owner.
    reuseExistingServer: false,
    env: {
      DATABASE_URL: E2E_DATABASE_URL,
      BETTER_AUTH_URL: ORIGIN,
      BETTER_AUTH_SECRET: "end-to-end-tests-only-end-to-end-tests",
      HOSTNAME: "127.0.0.1",
      PORT: String(PORT),
      NODE_ENV: "production",
      TRUSTED_PROXIES: "",
    },
  },
});
