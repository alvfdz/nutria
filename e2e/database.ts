import { PrismaPg } from "@prisma/adapter-pg";
import { loadEnv } from "vite";

import { PrismaClient } from "@/generated/prisma-e2e/client";
import { dbDateFromKey } from "@/lib/calendar/week";
import { goalsDefaults } from "@test/factories";
import { resolveE2eDatabaseUrl } from "@test/integration/database-url.mts";

/**
 * The database the tests and their server use. `TEST_DATABASE_URL` comes from
 * the shell or a gitignored `.env.test.local`, as in
 * `vitest.integration.config.mts`.
 */
export const E2E_DATABASE_URL = resolveE2eDatabaseUrl(
  loadEnv("test", process.cwd(), "TEST_DATABASE_URL").TEST_DATABASE_URL,
);

// Connects on the first query, so importing this file needs no database.
const prisma = new PrismaClient({ adapter: new PrismaPg(E2E_DATABASE_URL) });

/** Closes the connections, so the test process can end. */
export function disconnect(): Promise<void> {
  return prisma.$disconnect();
}

/**
 * Empties the Library, the Budget and the plan. The Owner, their session and
 * the AI assistants' tables stay, so the saved session keeps working.
 */
export async function emptyOwnerData(): Promise<void> {
  // In this order: a planned Meal, or an Ingredient in a Meal, can't go.
  await prisma.$transaction([
    prisma.planMeal.deleteMany(),
    prisma.meal.deleteMany(),
    prisma.ingredient.deleteMany(),
    prisma.goals.deleteMany(),
  ]);
}

/** Reads the id of the Owner the first-run test created. */
async function ownerId(): Promise<string> {
  const { id } = await prisma.user.findFirstOrThrow({ select: { id: true } });

  return id;
}

/**
 * Stores an Ingredient of 100 kcal per 100 g, so a Meal's calories are the
 * grams it holds.
 *
 * @param name The Ingredient's name.
 * @returns Its id.
 */
export async function storeIngredient(name: string): Promise<string> {
  const { id } = await prisma.ingredient.create({
    data: {
      name,
      caloriesPer100g: 100,
      proteinPer100g: 10,
      carbsPer100g: 10,
      fatPer100g: 2,
      userId: await ownerId(),
    },
  });

  return id;
}

/**
 * Stores a Meal holding one Ingredient, which it stores too.
 *
 * @param name The Meal's name.
 * @param ingredient The Ingredient's name and grams, which are also the Meal's
 *   calories (see {@link storeIngredient}).
 */
export async function storeMeal(
  name: string,
  ingredient: { name: string; grams: number },
): Promise<void> {
  const ingredientId = await storeIngredient(ingredient.name);

  await prisma.meal.create({
    data: {
      name,
      userId: await ownerId(),
      items: {
        create: { ingredientId, grams: ingredient.grams, sortOrder: 0 },
      },
    },
  });
}

/**
 * Stores a Budget of 2000 kcal with Breakfast (30%), Lunch (40%) and Dinner
 * (30%).
 */
export async function storeBudget(): Promise<void> {
  const { slots, ...budget } = goalsDefaults;

  await prisma.goals.create({
    data: {
      ...budget,
      userId: await ownerId(),
      slots: {
        create: slots.map((slot, sortOrder) => ({ ...slot, sortOrder })),
      },
    },
  });
}

/**
 * Plans a stored Meal.
 *
 * @param meal The Meal's name.
 * @param when The `YYYY-MM-DD` day, the Meal Slot's name, and whether it has
 *   been eaten (not by default).
 * @throws {Error} If there is no such Meal or Meal Slot.
 */
export async function planMeal(
  meal: string,
  when: { day: string; slot: string; eaten?: boolean },
): Promise<void> {
  const { id: mealId } = await prisma.meal.findFirstOrThrow({
    where: { name: meal },
  });
  const { id: mealSlotId } = await prisma.mealSlot.findFirstOrThrow({
    where: { name: when.slot },
  });

  await prisma.planMeal.create({
    data: {
      date: dbDateFromKey(when.day),
      sortOrder: 0,
      eaten: when.eaten,
      mealId,
      mealSlotId,
      userId: await ownerId(),
    },
  });
}
