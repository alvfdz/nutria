import type { z } from "zod";

import { roundMacro } from "@/lib/ingredients/format";
import type { Ingredient } from "@/lib/ingredients/types";
import { computeMealTotals, sumMealItems } from "@/lib/meals/macros";
import type { Meal } from "@/lib/meals/types";
import { macroFigures } from "./figures";
import type { AssistantIngredient, AssistantMeal } from "./schema";

/**
 * Shapes an Ingredient as `list_ingredients` returns it: its macros per
 * 100 g, as the Owner stored them.
 *
 * @param ingredient An Ingredient from the Owner's Library.
 * @returns The Ingredient for an AI assistant.
 */
export function toAssistantIngredient(
  ingredient: Ingredient,
): AssistantIngredient {
  return {
    ingredientId: ingredient.id,
    name: ingredient.name,
    caloriesPer100g: ingredient.caloriesPer100g,
    proteinPer100g: ingredient.proteinPer100g,
    carbsPer100g: ingredient.carbsPer100g,
    fatPer100g: ingredient.fatPer100g,
  };
}

/**
 * Shapes a Meal as `list_meals` returns it: its totals, and each Ingredient
 * with its grams and what those grams deliver. Macros are computed from the
 * Ingredients' current values, as everywhere in Nutria, and rounded to one
 * decimal.
 *
 * @param meal A Meal from the Owner's Library, items in order.
 * @returns The Meal for an AI assistant.
 */
export function toAssistantMeal(meal: Meal): AssistantMeal {
  return {
    mealId: meal.id,
    name: meal.name,
    ...macroFigures(computeMealTotals(meal), roundMacro),
    ingredients: meal.items.map((item) => ({
      ingredientId: item.ingredientId,
      name: item.ingredient.name,
      grams: item.grams,
      ...macroFigures(sumMealItems([item]), roundMacro),
    })),
  };
}

/**
 * Turns validation issues into one plain sentence for an AI assistant. An
 * issue with a Meal's Ingredient is prefixed with its position, counted from
 * 1, so the assistant knows which one to fix.
 *
 * @param issues The issues from the domain schema, in order.
 * @returns The messages, without repeats, joined with semicolons.
 */
export function describeIssues(issues: readonly z.core.$ZodIssue[]): string {
  const messages = issues.map(({ path, message }) =>
    path[0] === "items" && typeof path[1] === "number"
      ? `Ingredient ${path[1] + 1}: ${message}`
      : message,
  );

  return [...new Set(messages)].join("; ");
}
