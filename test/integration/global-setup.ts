import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { promisify } from "node:util";

import pg from "pg";
import type { TestProject } from "vitest/node";

import { testDatabaseName } from "./database-url.mts";

declare module "vitest" {
  export interface ProvidedContext {
    /** The connection string of the database the suite runs on. */
    testDatabaseUrl: string;
  }
}

const prismaCli = createRequire(import.meta.url).resolve(
  "prisma/build/index.js",
);

/**
 * Creates the test database from scratch and applies every migration to it,
 * so each run also proves that a new instance can be set up.
 *
 * @param project The Vitest project, which holds the database's URL.
 * @throws {Error} If PostgreSQL can't be reached, another run is using the
 *   database, or a migration fails.
 */
export default async function setup(project: TestProject): Promise<void> {
  const url = project.config.provide.testDatabaseUrl;
  if (!url) throw new Error("The Vitest config provides no testDatabaseUrl.");

  await recreateDatabase(url);
  await promisify(execFile)(
    process.execPath,
    [prismaCli, "migrate", "deploy"],
    { env: { ...process.env, DATABASE_URL: url } },
  );
}

/** Drops the database if it exists and creates it empty. */
async function recreateDatabase(url: string): Promise<void> {
  // A database can't be dropped from a connection to itself.
  const maintenanceUrl = new URL(url);
  maintenanceUrl.pathname = "/postgres";

  const client = new pg.Client({ connectionString: maintenanceUrl.href });

  try {
    await client.connect();
  } catch (cause) {
    throw new Error(
      `Could not connect to PostgreSQL at ${maintenanceUrl.host}. Start it with ` +
        "`docker compose -f compose.dev.yaml up -d --wait` (or `podman " +
        "compose`), or set TEST_DATABASE_URL.",
      { cause },
    );
  }

  try {
    // `resolveTestDatabaseUrl` only lets letters, digits and underscores
    // through, so the name is safe to quote.
    const name = testDatabaseName(url);
    await client.query(`DROP DATABASE IF EXISTS "${name}"`);
    await client.query(`CREATE DATABASE "${name}"`);
  } finally {
    await client.end();
  }
}
