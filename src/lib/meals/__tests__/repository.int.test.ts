import { beforeEach, describe, expect, test } from "vitest";

import { addDays, todayKey } from "@/lib/calendar/week";
import { getPrisma } from "@/lib/db/prisma";
import {
  createIngredient,
  listIngredients,
} from "@/lib/ingredients/repository";
import {
  createMeal,
  deleteMeal,
  listMeals,
  updateMeal,
} from "@/lib/meals/repository";
import { UnknownIngredientError } from "@/lib/meals/errors";
import { ingredientDefaults } from "@test/factories";
import {
  createOwner,
  createSlots,
  planMealOn,
  raceAgainst,
} from "@test/integration/database";

const MISSING_ID = "00000000-0000-4000-8000-000000000000";

let userId: string;
let oats: string;
let milk: string;

beforeEach(async () => {
  userId = await createOwner();
  oats = (
    await createIngredient(userId, { ...ingredientDefaults, name: "Oats" })
  ).id;
  milk = (
    await createIngredient(userId, { ...ingredientDefaults, name: "Milk" })
  ).id;
});

/** Stores a porridge of oats and milk. */
function createPorridge() {
  return createMeal(userId, {
    name: "Porridge",
    items: [
      { ingredientId: oats, grams: 80 },
      { ingredientId: milk, grams: 200.5 },
    ],
  });
}

/** The ingredient names and grams of every stored meal, in order. */
async function storedItems() {
  const meals = await listMeals(userId);

  return meals.map((meal) =>
    meal.items.map(({ ingredient, grams }) => [ingredient.name, grams]),
  );
}

describe("updateMeal", () => {
  test("replaces the items, keeping the new order and no old rows", async () => {
    const { id } = await createPorridge();

    await updateMeal(userId, id, {
      name: "Porridge",
      items: [
        { ingredientId: milk, grams: 100 },
        { ingredientId: oats, grams: 40 },
        { ingredientId: milk, grams: 50 },
      ],
    });

    expect(await storedItems()).toEqual([
      [
        ["Milk", 100],
        ["Oats", 40],
        ["Milk", 50],
      ],
    ]);
    expect(await getPrisma().mealItem.count()).toBe(3);
  });

  test("changes nothing when an ingredient is deleted meanwhile", async () => {
    const { id } = await createPorridge();
    const eggs = await createIngredient(userId, ingredientDefaults);

    const result = await raceAgainst(
      (tx) => tx.ingredient.delete({ where: { id: eggs.id } }),
      () =>
        updateMeal(userId, id, {
          name: "Omelette",
          items: [{ ingredientId: eggs.id, grams: 120 }],
        }),
    );

    expect(result).toMatchObject({
      status: "rejected",
      reason: expect.any(UnknownIngredientError),
    });
    expect(await listMeals(userId)).toMatchObject([{ name: "Porridge" }]);
    expect(await storedItems()).toEqual([
      [
        ["Oats", 80],
        ["Milk", 200.5],
      ],
    ]);
  });

  test("reports an id that doesn't exist", async () => {
    await expect(
      updateMeal(userId, MISSING_ID, {
        name: "Porridge",
        items: [{ ingredientId: oats, grams: 80 }],
      }),
    ).rejects.toThrow(`Unknown meal: ${MISSING_ID}`);
  });
});

describe("deleteMeal", () => {
  test("takes the meal's items and past plans with it, and no ingredients", async () => {
    const { id } = await createPorridge();
    const [mealSlotId] = await createSlots(userId);
    const yesterday = addDays(todayKey(), -1);
    await planMealOn({ userId, mealId: id, mealSlotId, day: yesterday });

    await deleteMeal(userId, id);

    expect(await listMeals(userId)).toEqual([]);
    expect(await getPrisma().mealItem.count()).toBe(0);
    expect(await getPrisma().planMeal.count()).toBe(0);
    expect(await listIngredients(userId)).toHaveLength(2);
  });

  test("keeps a meal planned for today, and its past plans", async () => {
    const { id } = await createPorridge();
    const [mealSlotId] = await createSlots(userId);
    const today = todayKey();
    const plan = { userId, mealId: id, mealSlotId };
    await planMealOn({ ...plan, day: addDays(today, -1) });
    await planMealOn({ ...plan, day: today });

    await expect(deleteMeal(userId, id)).rejects.toMatchObject({
      name: "MealInUseError",
      dayKeys: [today],
    });
    expect(await listMeals(userId)).toHaveLength(1);
    expect(await getPrisma().planMeal.count()).toBe(2);
  });

  test("refuses when the meal gets planned meanwhile, and keeps its past plans", async () => {
    const { id } = await createPorridge();
    const [mealSlotId] = await createSlots(userId);
    const today = todayKey();
    const plan = { userId, mealId: id, mealSlotId };
    await planMealOn({ ...plan, day: addDays(today, -1) });

    const result = await raceAgainst(
      (tx) => planMealOn({ ...plan, day: today }, tx),
      () => deleteMeal(userId, id),
    );

    expect(result).toMatchObject({
      status: "rejected",
      reason: { name: "MealInUseError", dayKeys: [today] },
    });
    expect(await getPrisma().planMeal.count()).toBe(2);
  });

  test("reports an id that doesn't exist", async () => {
    await expect(deleteMeal(userId, MISSING_ID)).rejects.toThrow(
      `Unknown meal: ${MISSING_ID}`,
    );
  });
});
