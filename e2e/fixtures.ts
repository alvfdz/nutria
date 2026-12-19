import { test as base, expect } from "@playwright/test";

import { disconnect, emptyOwnerData } from "./database";

/**
 * Playwright's `test`, with two additions that apply to every test:
 *
 * - It starts with the Library, the Budget and the plan empty.
 * - It fails when the browser reports a problem: a console error, which
 *   includes everything the Content-Security-Policy blocks, or an uncaught
 *   exception.
 */
export const test = base.extend<
  { emptyData: void; browserErrors: void },
  { database: void }
>({
  database: [
    async ({}, provide) => {
      await provide();
      await disconnect();
    },
    { scope: "worker", auto: true },
  ],
  emptyData: [
    async ({}, provide) => {
      await emptyOwnerData();
      await provide();
    },
    { auto: true },
  ],
  browserErrors: [
    async ({ context }, provide) => {
      const errors: string[] = [];
      context.on("console", (message) => {
        if (message.type() === "error") {
          errors.push(`${message.text()} (${message.location().url})`);
        }
      });
      context.on("weberror", (webError) => {
        errors.push(String(webError.error()));
      });

      await provide();

      expect(errors, "errors reported by the browser").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
