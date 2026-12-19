import { connection } from "next/server";

import { beforeEach, describe, expect, test, vi } from "vitest";

import { Prisma } from "@/generated/prisma/client";
import { readBackupSource } from "@/lib/backup/repository";
import { getPrisma } from "@/lib/db/prisma";
import { makeUser, testUser } from "@test/factories";

// Same hand-rolled Prisma stub as the other repository suites: fast, no
// PostgreSQL container, and every assertion is on the call shape the
// repository sends.
vi.mock("next/server", () => ({ connection: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ getPrisma: vi.fn() }));

const ingredient = { findMany: vi.fn() };
const meal = { findMany: vi.fn() };
const goals = { findUnique: vi.fn() };
const planMeal = { findMany: vi.fn() };

/** The object the interactive transaction hands back to its callback. */
const tx = { ingredient, meal, goals, planMeal };

const prisma = { $transaction: vi.fn() };

/** Oldest first, with the id breaking ties, so the order is stable. */
const oldestFirst = [{ createdAt: "asc" }, { id: "asc" }];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getPrisma).mockReturnValue(prisma as never);
  prisma.$transaction.mockImplementation(
    async (callback: (client: typeof tx) => unknown) => callback(tx),
  );
  ingredient.findMany.mockResolvedValue([]);
  meal.findMany.mockResolvedValue([]);
  goals.findUnique.mockResolvedValue(null);
  planMeal.findMany.mockResolvedValue([]);
});

describe("readBackupSource", () => {
  test("reads everything in one repeatable-read transaction, with room for a long history", async () => {
    await readBackupSource(testUser.id);

    expect(connection).toHaveBeenCalledOnce();
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      maxWait: 10_000,
      timeout: 60_000,
    });
  });

  test("scopes every read to the Owner and asks only for what the Backup holds", async () => {
    await readBackupSource(testUser.id);

    expect(ingredient.findMany).toHaveBeenCalledWith({
      where: { userId: testUser.id },
      orderBy: oldestFirst,
      select: {
        id: true,
        name: true,
        caloriesPer100g: true,
        proteinPer100g: true,
        carbsPer100g: true,
        fatPer100g: true,
      },
    });
    expect(meal.findMany).toHaveBeenCalledWith({
      where: { userId: testUser.id },
      orderBy: oldestFirst,
      select: {
        id: true,
        name: true,
        items: {
          orderBy: { sortOrder: "asc" },
          select: { ingredientId: true, grams: true },
        },
      },
    });
    expect(goals.findUnique).toHaveBeenCalledWith({
      where: { userId: testUser.id },
      select: {
        calories: true,
        proteinPct: true,
        carbsPct: true,
        fatPct: true,
        slots: {
          orderBy: { sortOrder: "asc" },
          select: { id: true, name: true, percent: true },
        },
      },
    });
    expect(planMeal.findMany).toHaveBeenCalledWith({
      where: { userId: testUser.id },
      select: {
        date: true,
        mealSlotId: true,
        mealId: true,
        sortOrder: true,
        eaten: true,
      },
    });
  });

  test("never reads another Owner's rows", async () => {
    const other = makeUser({ id: "user-2" });

    await readBackupSource(other.id);

    for (const query of [
      ingredient.findMany,
      meal.findMany,
      goals.findUnique,
      planMeal.findMany,
    ]) {
      expect(query).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: "user-2" } }),
      );
      expect(query).not.toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: testUser.id } }),
      );
    }
  });

  test("returns the rows, with Planned meal dates as `YYYY-MM-DD` keys", async () => {
    const oats = {
      id: "ingredient-1",
      name: "Oats",
      caloriesPer100g: 389,
      proteinPer100g: 16.9,
      carbsPer100g: 66.3,
      fatPer100g: 6.9,
    };
    const bowl = {
      id: "meal-1",
      name: "Oatmeal bowl",
      items: [{ ingredientId: "ingredient-1", grams: 80 }],
    };
    const budget = {
      calories: 2200,
      proteinPct: 30,
      carbsPct: 45,
      fatPct: 25,
      slots: [{ id: "meal-slot-1", name: "Breakfast", percent: 100 }],
    };
    ingredient.findMany.mockResolvedValue([oats]);
    meal.findMany.mockResolvedValue([bowl]);
    goals.findUnique.mockResolvedValue(budget);
    planMeal.findMany.mockResolvedValue([
      {
        date: new Date(Date.UTC(2025, 0, 31)),
        mealSlotId: "meal-slot-1",
        mealId: "meal-1",
        sortOrder: 3,
        eaten: true,
      },
    ]);

    await expect(readBackupSource(testUser.id)).resolves.toEqual({
      ingredients: [oats],
      meals: [bowl],
      budget,
      plannedMeals: [
        {
          date: "2025-01-31",
          mealSlotId: "meal-slot-1",
          mealId: "meal-1",
          sortOrder: 3,
          eaten: true,
        },
      ],
    });
  });

  test("returns an empty Library, no Budget and no Planned meals as they are", async () => {
    await expect(readBackupSource(testUser.id)).resolves.toEqual({
      ingredients: [],
      meals: [],
      budget: null,
      plannedMeals: [],
    });
  });
});
