import { describe, expect, test } from "vitest";

import {
  toAssistantIngredient,
  toAssistantMeal,
} from "@/lib/ai-assistants/library";
import {
  assistantIngredientSchema,
  assistantMealSchema,
} from "@/lib/ai-assistants/schema";
import { makeIngredient, makeMeal } from "@test/factories";

describe("toAssistantIngredient", () => {
  test("reports the Ingredient's macros per 100 g", () => {
    const ingredient = makeIngredient({
      id: "i1",
      name: "Oats",
      caloriesPer100g: 389,
      proteinPer100g: 16.9,
      carbsPer100g: 66.3,
      fatPer100g: 6.9,
    });

    const reported = toAssistantIngredient(ingredient);

    expect(reported).toEqual({
      ingredientId: "i1",
      name: "Oats",
      caloriesPer100g: 389,
      proteinPer100g: 16.9,
      carbsPer100g: 66.3,
      fatPer100g: 6.9,
    });
    expect(assistantIngredientSchema.safeParse(reported).success).toBe(true);
  });
});

describe("toAssistantMeal", () => {
  test("reports the Meal's totals and each Ingredient's grams and macros", () => {
    const meal = makeMeal({
      id: "m1",
      name: "Bowl",
      items: [
        {
          id: "item-1",
          ingredientId: "i1",
          grams: 80,
          sortOrder: 0,
          ingredient: makeIngredient({
            id: "i1",
            name: "Oats",
            caloriesPer100g: 389,
            proteinPer100g: 16.9,
            carbsPer100g: 66.3,
            fatPer100g: 6.9,
          }),
        },
        {
          id: "item-2",
          ingredientId: "i2",
          grams: 200,
          sortOrder: 1,
          ingredient: makeIngredient({
            id: "i2",
            name: "Milk",
            caloriesPer100g: 42,
            proteinPer100g: 3.4,
            carbsPer100g: 5,
            fatPer100g: 1,
          }),
        },
      ],
    });

    const reported = toAssistantMeal(meal);

    expect(reported).toEqual({
      mealId: "m1",
      name: "Bowl",
      calories: 395.2,
      proteinGrams: 20.3,
      carbsGrams: 63,
      fatGrams: 7.5,
      ingredients: [
        {
          ingredientId: "i1",
          name: "Oats",
          grams: 80,
          calories: 311.2,
          proteinGrams: 13.5,
          carbsGrams: 53,
          fatGrams: 5.5,
        },
        {
          ingredientId: "i2",
          name: "Milk",
          grams: 200,
          calories: 84,
          proteinGrams: 6.8,
          carbsGrams: 10,
          fatGrams: 2,
        },
      ],
    });
    expect(assistantMealSchema.safeParse(reported).success).toBe(true);
  });

  test("reports a Meal with no Ingredients as zero", () => {
    expect(toAssistantMeal(makeMeal({ items: [] }))).toMatchObject({
      calories: 0,
      ingredients: [],
    });
  });
});
