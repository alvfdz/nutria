import { beforeEach, describe, expect, test } from "vitest";

import { getPrisma } from "@/lib/db/prisma";
import { IngredientInUseError } from "@/lib/ingredients/errors";
import {
  createIngredient,
  deleteIngredient,
  getIngredientUsage,
  listIngredients,
  updateIngredient,
} from "@/lib/ingredients/repository";
import { createMeal } from "@/lib/meals/repository";
import { ingredientDefaults } from "@test/factories";
import { createOwner, raceAgainst } from "@test/integration/database";

const MISSING_ID = "00000000-0000-4000-8000-000000000000";

let userId: string;

beforeEach(async () => {
  userId = await createOwner();
});

test("stores decimals exactly and lists the newest ingredient first", async () => {
  const older = await createIngredient(userId, ingredientDefaults);
  const newer = await createIngredient(userId, {
    ...ingredientDefaults,
    name: "Olive oil",
    fatPer100g: 99.9,
  });
  // Both can be created within the same millisecond.
  await getPrisma().ingredient.update({
    where: { id: older.id },
    data: { createdAt: new Date("2026-01-01T00:00:00.000Z") },
  });

  expect(await listIngredients(userId)).toEqual([
    newer,
    { ...older, createdAt: "2026-01-01T00:00:00.000Z" },
  ]);
});

test("reports an id that doesn't exist, on update and on delete", async () => {
  const message = `Unknown ingredient: ${MISSING_ID}`;

  await expect(
    updateIngredient(userId, MISSING_ID, ingredientDefaults),
  ).rejects.toThrow(message);
  await expect(deleteIngredient(userId, MISSING_ID)).rejects.toThrow(message);
});

test("names each meal once per ingredient, in alphabetical order", async () => {
  const { id } = await createIngredient(userId, ingredientDefaults);
  const item = { ingredientId: id, grams: 50 };
  await createMeal(userId, { name: "Salad", items: [item, item] });
  await createMeal(userId, { name: "Curry", items: [item] });

  expect(await getIngredientUsage(userId)).toEqual({
    [id]: ["Curry", "Salad"],
  });
});

describe("deleteIngredient", () => {
  test("keeps an ingredient a meal uses, until the meal lets go of it", async () => {
    const { id } = await createIngredient(userId, ingredientDefaults);
    const meal = await createMeal(userId, {
      name: "Salad",
      items: [{ ingredientId: id, grams: 50 }],
    });

    await expect(deleteIngredient(userId, id)).rejects.toBeInstanceOf(
      IngredientInUseError,
    );
    expect(await listIngredients(userId)).toHaveLength(1);

    await getPrisma().meal.delete({ where: { id: meal.id } });
    await deleteIngredient(userId, id);

    expect(await listIngredients(userId)).toEqual([]);
  });

  test("refuses when a meal starts using the ingredient meanwhile", async () => {
    const { id } = await createIngredient(userId, ingredientDefaults);

    const result = await raceAgainst(
      (tx) =>
        tx.meal.create({
          data: {
            name: "Salad",
            userId,
            items: { create: { ingredientId: id, grams: 50, sortOrder: 0 } },
          },
        }),
      () => deleteIngredient(userId, id),
    );

    expect(result).toMatchObject({
      status: "rejected",
      reason: { name: "IngredientInUseError", mealCount: 1 },
    });
    expect(await listIngredients(userId)).toHaveLength(1);
  });
});
