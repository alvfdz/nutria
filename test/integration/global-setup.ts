import type { TestProject } from "vitest/node";

import { createTestDatabase } from "./create-database.mts";

declare module "vitest" {
  export interface ProvidedContext {
    /** The connection string of the database the suite runs on. */
    testDatabaseUrl: string;
  }
}

/**
 * Creates and migrates the database the integration suite runs on.
 *
 * @param project The Vitest project, which holds the database's URL.
 * @throws {Error} If the project provides no URL, or the database can't be
 *   created (see `createTestDatabase`).
 */
export default async function setup(project: TestProject): Promise<void> {
  const url = project.config.provide.testDatabaseUrl;
  if (!url) throw new Error("The Vitest config provides no testDatabaseUrl.");

  await createTestDatabase(url);
}
