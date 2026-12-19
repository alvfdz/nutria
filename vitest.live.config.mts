import { defineConfig } from "vitest/config";

// The checks that call real services (`npm run test:live`). They run weekly
// from `.github/workflows/live-check.yml`, never on a pull request: a service
// being down says nothing about a change.
export default defineConfig({
  // Reads the `paths` entries in tsconfig.json (`@/*` and `@test/*`).
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    include: ["src/**/__tests__/**/*.live.test.ts"],
  },
});
