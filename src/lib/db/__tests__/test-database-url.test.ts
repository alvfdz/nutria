import { describe, expect, test } from "vitest";

import {
  resolveE2eDatabaseUrl,
  resolveTestDatabaseUrl,
} from "@test/integration/database-url.mts";

describe("resolveTestDatabaseUrl", () => {
  test.each([undefined, ""])("defaults to the dev server (%j)", (override) => {
    expect(resolveTestDatabaseUrl(override)).toBe(
      "postgresql://nutria:nutria@127.0.0.1:5432/nutria_test",
    );
  });

  test("accepts another server's test database", () => {
    const url = "postgresql://me:secret@db:5433/other_test?sslmode=disable";

    expect(resolveTestDatabaseUrl(url)).toBe(url);
  });

  test.each([
    "postgresql://nutria:nutria@127.0.0.1:5432/nutria",
    "postgresql://nutria:nutria@127.0.0.1:5432/test_nutria",
    "postgresql://nutria:nutria@127.0.0.1:5432/",
    'postgresql://nutria:nutria@127.0.0.1:5432/a"b_test',
  ])("refuses a database that isn't a test one: %s", (url) => {
    expect(() => resolveTestDatabaseUrl(url)).toThrow(/Refusing to run/);
  });

  test("refuses something that isn't a URL", () => {
    expect(() => resolveTestDatabaseUrl("nutria_test")).toThrow(
      "not a valid connection string",
    );
  });
});

describe("resolveE2eDatabaseUrl", () => {
  test("defaults to its own database on the dev server", () => {
    expect(resolveE2eDatabaseUrl()).toBe(
      "postgresql://nutria:nutria@127.0.0.1:5432/nutria_e2e_test",
    );
  });

  test("stays apart from the integration suite's on another server", () => {
    expect(
      resolveE2eDatabaseUrl(
        "postgresql://me:secret@db:5433/other_test?sslmode=disable",
      ),
    ).toBe("postgresql://me:secret@db:5433/other_e2e_test?sslmode=disable");
  });

  test("refuses a database that isn't a test one", () => {
    expect(() =>
      resolveE2eDatabaseUrl("postgresql://nutria:nutria@127.0.0.1:5432/nutria"),
    ).toThrow(/Refusing to run/);
  });
});
