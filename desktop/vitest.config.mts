import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/__tests__/**/*.test.ts"],
    // PGlite starts a whole PostgreSQL in WebAssembly for each test, some in
    // a hook. It can take over 10 s on a slow Windows CI runner.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
