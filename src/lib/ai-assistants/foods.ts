import { buildIngredientName } from "@/lib/foodfacts/ingredient-name";
import type { FoodfactsSearchResult } from "@/lib/foodfacts/mapping";
import { roundMacro } from "@/lib/ingredients/format";
import { TtlCache } from "@/lib/ttl-cache";
import type { AssistantFood, FoodAttribution } from "./schema";

/** Where Open Food Facts lives, for attribution and product links. */
const OPEN_FOOD_FACTS_URL = "https://world.openfoodfacts.org";

/**
 * The credit every `search_foods` answer carries, as Open Food Facts' terms
 * ask of anyone who shows its data. The same terms are summarized in the
 * README's Food data section.
 */
export const OPEN_FOOD_FACTS_ATTRIBUTION: FoodAttribution = {
  source: "Open Food Facts",
  url: OPEN_FOOD_FACTS_URL,
  license:
    "Open Database License (database); Database Contents License (contents)",
  termsUrl: `${OPEN_FOOD_FACTS_URL}/terms-of-use`,
  text:
    "Food data from Open Food Facts (https://world.openfoodfacts.org), " +
    "made by its contributors and available under the Open Database " +
    "License; its contents under the Database Contents License. Credit " +
    "Open Food Facts wherever you show these results.",
};

/**
 * How long a product `search_foods` returned can be saved by its code: long
 * enough for a conversation, short enough that the memory stays small.
 */
const REMEMBER_TTL_MS = 60 * 60 * 1000;

/** Most products remembered at once, across every Owner. */
const REMEMBER_MAX_ENTRIES = 5000;

/**
 * The products `search_foods` returned to each Owner's assistant, keyed by
 * `ownerId|code`. `save_ingredient` reads the macros from here rather than
 * from the assistant, so an Ingredient saved from Open Food Facts carries
 * exactly the figures Open Food Facts gave, however the assistant retells
 * them.
 */
const shownFoods = new TtlCache<FoodfactsSearchResult>({
  ttlMs: REMEMBER_TTL_MS,
  maxEntries: REMEMBER_MAX_ENTRIES,
});

/**
 * Keys a product an Owner's assistant was shown.
 *
 * @param ownerId The Owner the assistant acts for.
 * @param code The product's Open Food Facts code.
 * @returns The key in {@link shownFoods}.
 */
function shownFoodKey(ownerId: string, code: string): string {
  return `${ownerId}|${code}`;
}

/**
 * Remembers the products an Owner's assistant was shown, so it can save one
 * by its code.
 *
 * @param ownerId The Owner the assistant acts for.
 * @param results The products `search_foods` returned.
 */
export function rememberFoods(
  ownerId: string,
  results: FoodfactsSearchResult[],
): void {
  for (const result of results)
    shownFoods.set(shownFoodKey(ownerId, result.code), result);
}

/**
 * Finds a product an Owner's assistant was shown in the last hour.
 *
 * @param ownerId The Owner the assistant acts for.
 * @param code The product's Open Food Facts code.
 * @returns The product, or `undefined` when this Owner's assistant wasn't
 * shown it, or was shown it too long ago.
 */
export function recallFood(
  ownerId: string,
  code: string,
): FoodfactsSearchResult | undefined {
  return shownFoods.get(shownFoodKey(ownerId, code));
}

/**
 * Rounds a figure Open Food Facts may not have.
 *
 * @param value The figure, or `null` when Open Food Facts has none.
 * @returns The figure to one decimal, or `null`.
 */
function roundOrNull(value: number | null): number | null {
  return value === null ? null : roundMacro(value);
}

/**
 * Shapes an Open Food Facts product as `search_foods` returns it: its macros
 * per 100 g to one decimal, `null` where Open Food Facts has none, the name
 * `save_ingredient` would give it, and a link to its page.
 *
 * @param result A product from the shared Open Food Facts search.
 * @returns The product for an AI assistant.
 */
export function toAssistantFood(result: FoodfactsSearchResult): AssistantFood {
  const macros = result.macrosPer100g;

  return {
    openFoodFactsCode: result.code,
    productName: result.productName,
    brand: result.brand ?? null,
    ingredientName: buildIngredientName(result.productName, result.brand),
    caloriesPer100g: roundOrNull(macros.caloriesPer100g),
    proteinPer100g: roundOrNull(macros.proteinPer100g),
    carbsPer100g: roundOrNull(macros.carbsPer100g),
    fatPer100g: roundOrNull(macros.fatPer100g),
    url: `${OPEN_FOOD_FACTS_URL}/product/${encodeURIComponent(result.code)}`,
  };
}

/** The four figures an Ingredient needs, as `save_ingredient` names them. */
const MACRO_FIELDS = [
  ["caloriesPer100g", "calories"],
  ["proteinPer100g", "protein"],
  ["carbsPer100g", "carbohydrates"],
  ["fatPer100g", "fat"],
] as const;

/**
 * Lists the figures an Open Food Facts product lacks for an Ingredient.
 *
 * @param result A product from the shared Open Food Facts search.
 * @returns The names of the missing figures, e.g. `["calories", "fat"]`.
 */
export function missingMacros(result: FoodfactsSearchResult): string[] {
  return MACRO_FIELDS.filter(
    ([field]) => result.macrosPer100g[field] === null,
  ).map(([, label]) => label);
}
