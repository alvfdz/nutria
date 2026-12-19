import { beforeEach, expect, test } from "vitest";

import { readBackup, writeBackup } from "@/lib/backup/format";
import { readBackupSource, replaceWithBackup } from "@/lib/backup/repository";
import { getPrisma } from "@/lib/db/prisma";
import { createIngredient } from "@/lib/ingredients/repository";
import { createMeal } from "@/lib/meals/repository";
import { ingredientDefaults } from "@test/factories";
import {
  createOwner,
  createSlots,
  planMealOn,
} from "@test/integration/database";

let userId: string;

beforeEach(async () => {
  userId = await createOwner();
  const ids: string[] = [];
  for (const name of ["Oats", "Milk", "Honey"]) {
    const { id } = await createIngredient(userId, {
      ...ingredientDefaults,
      name,
      fatPer100g: 6.9,
    });
    ids.push(id);
  }
  const [oats, milk, honey] = ids;
  const porridge = await createMeal(userId, {
    name: "Porridge",
    items: [
      { ingredientId: milk, grams: 200.5 },
      { ingredientId: oats, grams: 80 },
      { ingredientId: honey, grams: 10 },
    ],
  });
  const shake = await createMeal(userId, {
    name: "Shake",
    items: [{ ingredientId: milk, grams: 300 }],
  });
  const [breakfast, , dinner] = await createSlots(userId);
  await planMealOn({
    userId,
    mealId: porridge.id,
    mealSlotId: breakfast,
    day: "2026-01-31",
  });
  await planMealOn({
    userId,
    mealId: shake.id,
    mealSlotId: dinner,
    day: "2026-12-31",
  });
  await getPrisma().planMeal.updateMany({
    where: { mealId: porridge.id },
    data: { eaten: true },
  });
});

/** Downloads a Backup: the text of the file the Owner would save. */
async function download(): Promise<string> {
  const backup = writeBackup(await readBackupSource(userId), {
    createdAt: new Date(0),
    appVersion: "0.0.0",
  });

  return JSON.stringify(backup, null, 2);
}

test("restores exactly what the Backup holds, replacing later changes", async () => {
  const file = await download();
  const prisma = getPrisma();
  await prisma.planMeal.deleteMany();
  await prisma.goals.deleteMany();
  await prisma.meal.deleteMany({ where: { name: "Shake" } });
  await createIngredient(userId, ingredientDefaults);

  await replaceWithBackup(userId, readBackup(file));

  expect(await download()).toBe(file);
});

test("restores onto the same data without leaving duplicates", async () => {
  const file = await download();

  await replaceWithBackup(userId, readBackup(file));

  expect(await download()).toBe(file);
});

test("leaves everything in place when the database refuses a row", async () => {
  const before = await readBackupSource(userId);
  const contents = readBackup(await download());
  // Longer than the column, and past the checks `readBackup` makes. By now
  // the old data is deleted and half of the new one stored.
  contents.budget!.slots[2].name = "x".repeat(41);

  await expect(replaceWithBackup(userId, contents)).rejects.toThrow();

  expect(await readBackupSource(userId)).toEqual(before);
});
