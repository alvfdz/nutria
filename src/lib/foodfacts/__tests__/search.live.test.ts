import { setTimeout } from "node:timers/promises";

import { beforeAll, describe, expect, test } from "vitest";

import { UNNAMED_PRODUCT } from "@/lib/foodfacts/mapping";
import {
  DEFAULT_SEARCH_LIMIT,
  type FoodSearchOutcome,
  searchFoods,
} from "@/lib/foodfacts/search";

/** How long Open Food Facts gets to answer before it counts as unreachable. */
const ANSWER_TIMEOUT_MS = 30_000;

/** The macros an Ingredient takes from a search result. */
const MACROS = [
  "caloriesPer100g",
  "proteinPer100g",
  "carbsPer100g",
  "fatPer100g",
  "fiberPer100g",
  "sugarPer100g",
  "sodiumPer100g",
] as const;

/**
 * Tells why an outcome means the service is down, or limiting or blocking
 * requests, rather than changed. Any other refusal, such as a 404 or a 400, means it no longer
 * takes the request Nutria sends.
 *
 * @param outcome What the search came back with.
 * @returns The reason, or `null` when Open Food Facts is available.
 */
function unavailableReason(outcome: FoodSearchOutcome): string | null {
  if (outcome.kind === "unreachable") return "it could not be reached";
  if (
    outcome.kind === "unavailable" &&
    (outcome.status >= 500 || [403, 408, 429].includes(outcome.status))
  ) {
    return `it answered with HTTP ${outcome.status}`;
  }
  return null;
}

// One real search, judged in two steps so that the name of the failed test
// tells an outage from a changed response. The data is crowd-edited, so only
// its shape is checked, and across all the results: any one product may lack
// a name or a macro.
describe("Open Food Facts search", () => {
  let outcome: FoodSearchOutcome;

  beforeAll(async () => {
    outcome = await Promise.race([
      searchFoods("live-check", "yogurt", 1, DEFAULT_SEARCH_LIMIT),
      setTimeout(ANSWER_TIMEOUT_MS, { kind: "unreachable" } as const, {
        ref: false,
      }),
    ]);
  }, ANSWER_TIMEOUT_MS + 5_000);

  test("Open Food Facts is available", () => {
    const reason = unavailableReason(outcome);

    expect(reason, `Open Food Facts is unavailable: ${reason}`).toBeNull();
  });

  test("the response still maps to foods with a name and macros", ({
    skip,
  }) => {
    skip(unavailableReason(outcome) !== null, "Open Food Facts is unavailable");

    if (outcome.kind !== "ok") {
      expect.fail(
        `Open Food Facts changed: the search came back as ${JSON.stringify(outcome)}`,
      );
    }

    const { results } = outcome.data;
    expect(
      results.length,
      "Open Food Facts changed: no products in the response",
    ).toBeGreaterThan(0);

    const named = results.filter(
      ({ productName }) => productName !== UNNAMED_PRODUCT,
    );
    expect(
      named.length,
      "Open Food Facts changed: no product has a name",
    ).toBeGreaterThan(0);

    const missing = MACROS.filter((macro) =>
      named.every(({ macrosPer100g }) => macrosPer100g[macro] === null),
    );
    expect(
      missing,
      "Open Food Facts changed: no product has these macros",
    ).toEqual([]);
  });
});
