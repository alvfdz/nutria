import { connection } from "next/server";

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { Prisma } from "@/generated/prisma/client";
import { BackupReferenceError } from "@/lib/backup/errors";
import { readBackupSource, replaceWithBackup } from "@/lib/backup/repository";
import type { BackupContents } from "@/lib/backup/types";
import { getPrisma } from "@/lib/db/prisma";
import { makeUser, testUser } from "@test/factories";

// Same hand-rolled Prisma stub as the other repository suites: fast, no
// PostgreSQL container, and every assertion is on the call shape the
// repository sends.
vi.mock("next/server", () => ({ connection: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ getPrisma: vi.fn() }));

const ingredient = {
  findMany: vi.fn(),
  deleteMany: vi.fn(),
  createMany: vi.fn(),
};
const meal = { findMany: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() };
const mealItem = { createMany: vi.fn() };
const goals = { findUnique: vi.fn(), deleteMany: vi.fn(), create: vi.fn() };
const planMeal = {
  findMany: vi.fn(),
  deleteMany: vi.fn(),
  createMany: vi.fn(),
};

/** The object the interactive transaction hands back to its callback. */
const tx = { ingredient, meal, mealItem, goals, planMeal };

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

describe("replaceWithBackup", () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const NOW = new Date("2026-12-19T10:00:00.000Z");

  const oats = {
    name: "Oats",
    caloriesPer100g: 389,
    proteinPer100g: 16.9,
    carbsPer100g: 66.3,
    fatPer100g: 6.9,
  };
  const milk = {
    name: "Milk",
    caloriesPer100g: 64,
    proteinPer100g: 3.4,
    carbsPer100g: 4.8,
    fatPer100g: 3.6,
  };

  /** What the reader returns for a small Backup. */
  const contents: BackupContents = {
    ingredients: [
      { id: "ingredient-1", ...oats },
      { id: "ingredient-2", ...milk },
    ],
    meals: [
      {
        id: "meal-1",
        name: "Oatmeal bowl",
        items: [
          { ingredientId: "ingredient-2", grams: 250 },
          { ingredientId: "ingredient-1", grams: 80 },
        ],
      },
      {
        id: "meal-2",
        name: "Shake",
        items: [{ ingredientId: "ingredient-2", grams: 300 }],
      },
    ],
    budget: {
      calories: 2200,
      proteinPct: 30,
      carbsPct: 45,
      fatPct: 25,
      slots: [
        { id: "slot-1", name: "Lunch", percent: 60 },
        { id: "slot-2", name: "Breakfast", percent: 40 },
      ],
    },
    plannedMeals: [
      {
        date: "2025-01-31",
        slotId: "slot-2",
        mealId: "meal-2",
        order: 0,
        eaten: true,
      },
      {
        date: "2027-01-01",
        slotId: "slot-1",
        mealId: "meal-1",
        order: 1,
        eaten: false,
      },
    ],
  };

  const empty: BackupContents = {
    ingredients: [],
    meals: [],
    budget: null,
    plannedMeals: [],
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** The rows a stubbed `createMany` was given. */
  const rowsOf = (createMany: typeof meal.createMany) =>
    createMany.mock.calls[0][0].data;

  test("deletes and creates in one serializable transaction, in an order the `Restrict` relations allow", async () => {
    const calls: string[] = [];
    const log = (name: string) => async () => void calls.push(name);
    planMeal.deleteMany.mockImplementation(log("delete Planned meals"));
    meal.deleteMany.mockImplementation(log("delete Meals"));
    goals.deleteMany.mockImplementation(log("delete Budget"));
    ingredient.deleteMany.mockImplementation(log("delete Ingredients"));
    ingredient.createMany.mockImplementation(log("create Ingredients"));
    meal.createMany.mockImplementation(log("create Meals"));
    mealItem.createMany.mockImplementation(log("create Meal items"));
    goals.create.mockImplementation(log("create Budget"));
    planMeal.createMany.mockImplementation(log("create Planned meals"));

    await replaceWithBackup(testUser.id, contents);

    expect(prisma.$transaction).toHaveBeenCalledExactlyOnceWith(
      expect.any(Function),
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 10_000,
        timeout: 60_000,
      },
    );
    expect(calls).toEqual([
      "delete Planned meals",
      "delete Meals",
      "delete Budget",
      "delete Ingredients",
      "create Ingredients",
      "create Meals",
      "create Meal items",
      "create Budget",
      "create Planned meals",
    ]);
  });

  test("deletes only the given Owner's rows, and creates every row as theirs", async () => {
    const other = makeUser({ id: "user-2" });

    await replaceWithBackup(other.id, contents);

    for (const { deleteMany } of [planMeal, meal, goals, ingredient]) {
      expect(deleteMany).toHaveBeenCalledExactlyOnceWith({
        where: { userId: "user-2" },
      });
    }
    for (const row of [
      ...rowsOf(ingredient.createMany),
      ...rowsOf(meal.createMany),
      goals.create.mock.calls[0][0].data,
      ...rowsOf(planMeal.createMany),
    ]) {
      expect(row.userId).toBe("user-2");
    }
  });

  test("gives every record a new id and translates the file's links to it", async () => {
    await replaceWithBackup(testUser.id, contents);

    const [oatsRow, milkRow] = rowsOf(ingredient.createMany);
    const [bowlRow, shakeRow] = rowsOf(meal.createMany);
    const budgetRow = goals.create.mock.calls[0][0].data;
    const [lunchRow, breakfastRow] = budgetRow.slots.create;

    const ids = [oatsRow, milkRow, bowlRow, shakeRow, lunchRow, breakfastRow];
    for (const { id } of ids) expect(id).toMatch(UUID);
    expect(new Set(ids.map(({ id }) => id)).size).toBe(ids.length);

    expect(oatsRow).toMatchObject(oats);
    expect(milkRow).toMatchObject(milk);
    expect(bowlRow.name).toBe("Oatmeal bowl");
    expect(shakeRow.name).toBe("Shake");
    expect(rowsOf(mealItem.createMany)).toEqual([
      {
        mealId: bowlRow.id,
        ingredientId: milkRow.id,
        grams: 250,
        sortOrder: 0,
      },
      { mealId: bowlRow.id, ingredientId: oatsRow.id, grams: 80, sortOrder: 1 },
      {
        mealId: shakeRow.id,
        ingredientId: milkRow.id,
        grams: 300,
        sortOrder: 0,
      },
    ]);
    expect(budgetRow).toEqual({
      userId: testUser.id,
      calories: 2200,
      proteinPct: 30,
      carbsPct: 45,
      fatPct: 25,
      slots: {
        create: [
          { id: lunchRow.id, name: "Lunch", percent: 60, sortOrder: 0 },
          { id: breakfastRow.id, name: "Breakfast", percent: 40, sortOrder: 1 },
        ],
      },
    });
    expect(rowsOf(planMeal.createMany)).toEqual([
      {
        userId: testUser.id,
        // A past day, ticked: written as it is.
        date: new Date(Date.UTC(2025, 0, 31)),
        mealSlotId: breakfastRow.id,
        mealId: shakeRow.id,
        sortOrder: 0,
        eaten: true,
      },
      {
        userId: testUser.id,
        date: new Date(Date.UTC(2027, 0, 1)),
        mealSlotId: lunchRow.id,
        mealId: bowlRow.id,
        sortOrder: 1,
        eaten: false,
      },
    ]);
  });

  test("stamps the Library a millisecond apart, so it keeps the file's order", async () => {
    await replaceWithBackup(testUser.id, contents);

    for (const { createMany } of [ingredient, meal]) {
      expect(
        rowsOf(createMany).map((row: { createdAt: Date }) =>
          row.createdAt.toISOString(),
        ),
      ).toEqual(["2026-12-19T09:59:59.999Z", "2026-12-19T10:00:00.000Z"]);
    }
  });

  test("leaves no Budget when the Backup has none", async () => {
    await replaceWithBackup(testUser.id, empty);

    expect(goals.deleteMany).toHaveBeenCalledOnce();
    expect(goals.create).not.toHaveBeenCalled();
  });

  test.each([
    [
      "a Meal item's Ingredient",
      { ...contents, ingredients: [contents.ingredients[0]] },
    ],
    ["a Planned meal's Meal", { ...contents, meals: [] }],
    ["a Planned meal's Meal Slot", { ...contents, budget: null }],
  ])(
    "touches nothing when %s isn't in the Backup",
    async (_what, broken: BackupContents) => {
      await expect(
        replaceWithBackup(testUser.id, broken),
      ).rejects.toBeInstanceOf(BackupReferenceError);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    },
  );

  test("fails as a whole when a write fails", async () => {
    const down = new Error("down");
    planMeal.createMany.mockRejectedValueOnce(down);

    await expect(replaceWithBackup(testUser.id, contents)).rejects.toBe(down);
  });
});
