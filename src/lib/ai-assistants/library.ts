import type { Ingredient } from "@/lib/ingredients/types";
import { computeMealTotals, sumMealItems } from "@/lib/meals/macros";
import type { Meal } from "@/lib/meals/types";
import type { AssistantIngredient, AssistantMeal } from "./schema";

/**
 * Rounds a computed macro amount to one decimal, as the Library shows it.
 * Sums of densities land a hair off the value a person would write.
 *
 * @param value A macro amount, in kcal or grams.
 * @returns The amount to one decimal place.
 */
export function roundMacro(value: number): number {
  return Number(value.toFixed(1));
}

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
  const totals = computeMealTotals(meal);

  return {
    mealId: meal.id,
    name: meal.name,
    calories: roundMacro(totals.calories),
    proteinGrams: roundMacro(totals.protein),
    carbsGrams: roundMacro(totals.carbs),
    fatGrams: roundMacro(totals.fat),
    ingredients: meal.items.map((item) => {
      const itemTotals = sumMealItems([item]);

      return {
        ingredientId: item.ingredientId,
        name: item.ingredient.name,
        grams: item.grams,
        calories: roundMacro(itemTotals.calories),
        proteinGrams: roundMacro(itemTotals.protein),
        carbsGrams: roundMacro(itemTotals.carbs),
        fatGrams: roundMacro(itemTotals.fat),
      };
    }),
  };
}
