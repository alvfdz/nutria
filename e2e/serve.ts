/**
 * Starts the server the end-to-end tests run against, the way the container
 * does: an empty, migrated database, then the standalone build from the last
 * `next build` behind `scripts/serve.ts`. Its settings come from
 * `playwright.config.ts`.
 */
import { existsSync } from "node:fs";
import { cp } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { createTestDatabase } from "../test/integration/create-database.mts";

const root = path.join(import.meta.dirname, "..");
const standalone = path.join(root, ".next", "standalone");

if (!existsSync(path.join(standalone, "server.js"))) {
  throw new Error("There is no build to test. Run `npm run build` first.");
}

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set. Run `npm run test:e2e`.");
await createTestDatabase(url);

// What the Dockerfile adds to the standalone output, at the same paths.
for (const added of [
  ".next/static",
  "scripts/serve.ts",
  "src/lib/auth/client-ip.ts",
]) {
  await cp(path.join(root, added), path.join(standalone, added), {
    recursive: true,
  });
}

await import(pathToFileURL(path.join(standalone, "scripts", "serve.ts")).href);
