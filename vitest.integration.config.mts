import { fileURLToPath } from "node:url";

import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

import { resolveTestDatabaseUrl } from "./test/integration/database-url.mts";

const resolve = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// The tests that need a real PostgreSQL (`npm run test:integration`). The
// rest of the suite mocks the database and runs from `vitest.config.mts`.
export default defineConfig(({ mode }) => {
  // From the shell or a gitignored `.env.test.local`.
  const env = loadEnv(mode, resolve("."), "TEST_DATABASE_URL");

  return {
    resolve: {
      tsconfigPaths: true,
      alias: {
        // Same as in `vitest.config.mts`.
        "server-only": resolve("./test/stubs/server-only.ts"),
      },
    },
    test: {
      environment: "node",
      include: ["src/**/__tests__/**/*.int.test.ts"],
      globalSetup: [resolve("./test/integration/global-setup.ts")],
      setupFiles: [resolve("./test/integration/setup.ts")],
      provide: {
        testDatabaseUrl: resolveTestDatabaseUrl(env.TEST_DATABASE_URL),
      },
      // The files share one database and empty it before each test.
      fileParallelism: false,
    },
  };
});
