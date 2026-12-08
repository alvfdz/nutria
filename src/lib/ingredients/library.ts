import {
  compareNames,
  normalizeSearchText,
  type LibrarySort,
} from "@/lib/library";

import type { Ingredient } from "./types";

/** A library column the table can sort by. */
export type SortKey =
  "name" | "caloriesPer100g" | "proteinPer100g" | "carbsPer100g" | "fatPer100g";

/** Which meals use each ingredient: meal names by ingredient id. */
export type IngredientUsage = Record<string, string[]>;

/** How many meals {@link formatMealList} names before summarizing the rest. */
const MAX_NAMED_MEALS = 3;

/** Most Ingredients {@link findSimilarIngredients} returns. */
const MAX_SIMILAR_INGREDIENTS = 5;

/** Shortest word that can make two names similar. */
const MIN_SIMILAR_WORD_LENGTH = 3;

/** Words too common in food names to make two of them similar. */
const FILLER_WORDS = new Set([
  "and",
  "the",
  "with",
  "without",
  "for",
  "from",
  "raw",
  "cooked",
]);

/**
 * Reads the part of a name that says what the food is: normalized for
 * search, without a brand in parentheses.
 *
 * @param name An Ingredient's name.
 * @returns The normalized name, brand left out.
 */
function baseName(name: string): string {
  return normalizeSearchText(name.replace(/\([^)]*\)/g, " "));
}

/**
 * Splits a base name into the words that can make two names similar, with a
 * trailing plural `s` dropped so `eggs` meets `egg`.
 *
 * @param base A name as {@link baseName} returns it.
 * @returns The significant words.
 */
function significantWords(base: string): Set<string> {
  return new Set(
    base
      .split(/[^\p{L}\p{N}]+/u)
      .map((word) => (word.length > 3 ? word.replace(/s$/, "") : word))
      .filter(
        (word) =>
          word.length >= MIN_SIMILAR_WORD_LENGTH && !FILLER_WORDS.has(word),
      ),
  );
}

/**
 * Measures how far apart two names' words are: how many words only one of
 * them has.
 *
 * @param a The significant words of one name.
 * @param b The significant words of the other.
 * @returns 0 for the same words, more for each word the other lacks.
 */
function wordDistance(a: Set<string>, b: Set<string>): number {
  let shared = 0;
  for (const word of a) if (b.has(word)) shared++;

  return a.size + b.size - 2 * shared;
}

/**
 * Tells whether every word of one set is in the other.
 *
 * @param smaller The words that must all be found.
 * @param larger The words to look in.
 * @returns Whether `smaller` is a subset of `larger`.
 */
function holdsAll(smaller: Set<string>, larger: Set<string>): boolean {
  return [...smaller].every((word) => larger.has(word));
}

/**
 * Finds the Ingredients whose name looks like a given one, so a new
 * Ingredient can be checked for a duplicate: every significant word of the
 * shorter name is in the longer one, so "Rolled oats" meets "Oats" but
 * "Chicken breast" doesn't meet "Chicken thigh". Case, accents, a plural `s`,
 * a brand in parentheses, short words and filler words such as "raw" are
 * ignored. A name with no significant word, such as "Té", only meets the
 * same name.
 *
 * @param name The name to compare with.
 * @param ingredients The library, in display order.
 * @param excludeId An Ingredient to leave out, such as the one just saved.
 * @returns At most five similar Ingredients, closest first (fewest words
 * that only one name has), then in their original order.
 */
export function findSimilarIngredients(
  name: string,
  ingredients: Ingredient[],
  excludeId?: string,
): Ingredient[] {
  const base = baseName(name);
  if (!base) return [];

  const words = significantWords(base);

  return ingredients
    .flatMap((ingredient) => {
      if (ingredient.id === excludeId) return [];

      const other = baseName(ingredient.name);
      const otherWords = significantWords(other);

      if (words.size === 0 || otherWords.size === 0) {
        return other === base ? [{ ingredient, distance: 0 }] : [];
      }

      const similar =
        words.size <= otherWords.size
          ? holdsAll(words, otherWords)
          : holdsAll(otherWords, words);

      return similar
        ? [{ ingredient, distance: wordDistance(words, otherWords) }]
        : [];
    })
    .sort((a, b) => a.distance - b.distance)
    .slice(0, MAX_SIMILAR_INGREDIENTS)
    .map(({ ingredient }) => ingredient);
}

/**
 * Keeps the ingredients whose name contains the query.
 *
 * @param ingredients The library, in display order.
 * @param query What the user typed; blank keeps everything.
 * @returns The matches, in their original order.
 */
export function filterIngredients(
  ingredients: Ingredient[],
  query: string,
): Ingredient[] {
  const needle = normalizeSearchText(query);
  if (!needle) return ingredients;

  return ingredients.filter((ingredient) =>
    normalizeSearchText(ingredient.name).includes(needle),
  );
}

/**
 * Orders the ingredients by a column, breaking ties by name so the order is
 * stable as values repeat. Does not change the array it is given.
 *
 * @param ingredients The ingredients, newest first.
 * @param sort The sort to apply; `null` keeps the given order.
 * @returns The ordered ingredients.
 */
export function sortIngredients(
  ingredients: Ingredient[],
  sort: LibrarySort<SortKey>,
): Ingredient[] {
  if (!sort) return ingredients;

  const { key, direction } = sort;
  const sign = direction === "asc" ? 1 : -1;
  const byName = (a: Ingredient, b: Ingredient) => compareNames(a.name, b.name);

  return [...ingredients].sort((a, b) => {
    if (key === "name") return sign * byName(a, b);

    return sign * (a[key] - b[key]) || byName(a, b);
  });
}

/**
 * Names meals in a sentence, summarizing long lists: `Porridge, Granola, Stew
 * and 2 more`.
 *
 * @param meals The meal names; expected not to be empty.
 * @returns The list as text.
 */
export function formatMealList(meals: string[]): string {
  if (meals.length > MAX_NAMED_MEALS) {
    const named = meals.slice(0, MAX_NAMED_MEALS).join(", ");
    return `${named} and ${meals.length - MAX_NAMED_MEALS} more`;
  }
  if (meals.length <= 1) return meals[0] ?? "";

  return `${meals.slice(0, -1).join(", ")} and ${meals[meals.length - 1]}`;
}
