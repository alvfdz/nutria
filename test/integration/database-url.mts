/** The test database on the server `compose.dev.yaml` runs. */
const DEFAULT_TEST_DATABASE_URL =
  "postgresql://nutria:nutria@127.0.0.1:5432/nutria_test";

/**
 * Picks the database the integration suite runs on. The suite drops it and
 * creates it again, so only a name ending in `_test` is accepted.
 *
 * @param override `TEST_DATABASE_URL`, when set. `DATABASE_URL` is never an
 *   option here: it names a database with data worth keeping.
 * @returns The connection string of the test database.
 * @throws {Error} If the override isn't a URL, or its database name doesn't
 *   end in `_test` or holds anything but letters, digits and underscores.
 */
export function resolveTestDatabaseUrl(override?: string): string {
  const url = override || DEFAULT_TEST_DATABASE_URL;

  if (!URL.canParse(url)) {
    throw new Error("TEST_DATABASE_URL is not a valid connection string.");
  }

  const name = testDatabaseName(url);

  if (!/^\w+_test$/.test(name)) {
    throw new Error(
      `Refusing to run the integration tests on the database "${name}": ` +
        "they drop it first. Point TEST_DATABASE_URL at a database whose " +
        "name ends in _test.",
    );
  }

  return url;
}

/**
 * Reads the database name out of a connection string.
 *
 * @param url A PostgreSQL connection string.
 * @returns The name, without the leading slash.
 */
export function testDatabaseName(url: string): string {
  return new URL(url).pathname.slice(1);
}
