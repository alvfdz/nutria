import { test as base, expect } from "@playwright/test";

/**
 * Playwright's `test`, which also fails when the browser reports a problem
 * during the test: a console error, which includes everything the
 * Content-Security-Policy blocks, or an uncaught exception.
 */
export const test = base.extend<{ browserErrors: void }>({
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
