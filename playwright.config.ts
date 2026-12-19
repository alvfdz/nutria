import { defineConfig, devices } from "@playwright/test";
import { loadEnv } from "vite";

import { OWNER_SESSION } from "./e2e/owner";
import { resolveE2eDatabaseUrl } from "./test/integration/database-url.mts";

// Not the dev server's port, so `npm run dev` can stay open.
const PORT = 3100;
const ORIGIN = `http://127.0.0.1:${PORT}`;

// From the shell or a gitignored `.env.test.local`, as in
// `vitest.integration.config.mts`.
const env = loadEnv("test", __dirname, "TEST_DATABASE_URL");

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
      dependencies: ["first-run"],
      use: { ...devices["Desktop Chrome"], storageState: OWNER_SESSION },
    },
  ],
  webServer: {
    command: "node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON e2e/serve.ts",
    url: `${ORIGIN}/login`,
    // A server left running would keep the last run's Owner.
    reuseExistingServer: false,
    env: {
      DATABASE_URL: resolveE2eDatabaseUrl(env.TEST_DATABASE_URL),
      BETTER_AUTH_URL: ORIGIN,
      BETTER_AUTH_SECRET: "end-to-end-tests-only-end-to-end-tests",
      HOSTNAME: "127.0.0.1",
      PORT: String(PORT),
      NODE_ENV: "production",
      TRUSTED_PROXIES: "",
    },
  },
});
