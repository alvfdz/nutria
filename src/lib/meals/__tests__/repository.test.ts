import { connection } from "next/server";

import { beforeEach, describe, expect, test, vi } from "vitest";

import { Prisma } from "@/generated/prisma/client";
import { getPrisma } from "@/lib/db/prisma";
import { MealInUseError, UnknownIngredientError } from "@/lib/meals/errors";
import {
  createMeal,
  deleteMeal,
  listMeals,
  updateMeal,
} from "@/lib/meals/repository";
import { ingredientDefaults, mealDefaults, testUser } from "@test/factories";

// Same hand-rolled Prisma stub as the ingredients suite: the suite stays fast
// and needs no PostgreSQL container, and every assertion is on the call shape
// the repository sends to the database.
vi.mock("next/server", () => ({ connection: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ getPrisma: vi.fn() }));

const meal = {
  create: vi.fn(),
  findMany: vi.fn(),
  update: vi.fn(),
};

const planMeal = { findMany: vi.fn() };

// The ownership check counts the submitted ingredients the user owns.
const ingredient = { count: vi.fn() };

/** The clients the delete transaction hands to its callback. */
const tx = {
  planMeal: { deleteMany: vi.fn() },
  meal: { delete: vi.fn() },
};

const prisma = {
  meal,
  planMeal,
  ingredient,
  $transaction: vi.fn(),
};

const input = { ...mealDefaults };

/** Owner every call is scoped to. */
const userId = testUser.id;

/** The distinct ingredient ids {@link input} references. */
const inputIngredientIds = input.items.map((item) => item.ingredientId);

/** The read shape every meal query embeds: ordered items + their ingredient. */
const include = {
  items: { include: { ingredient: true }, orderBy: { sortOrder: "asc" } },
};

const mealCreatedAt = new Date("2026-05-04T10:20:30.000Z");
const ingredientCreatedAt = new Date("2026-01-02T03:04:05.678Z");

const OATS_ID = "9f1c1f9e-0000-4000-8000-000000000001";

/** A row as a write returns it: `Date` timestamps and the embedded ingredient. */
function dbRow() {
  return {
    id: "meal-1",
    name: input.name,
    createdAt: mealCreatedAt,
    userId,
    items: [
      {
        id: "item-1",
        grams: 80,
        sortOrder: 0,
        mealId: "meal-1",
        ingredientId: OATS_ID,
        ingredient: {
          id: OATS_ID,
          ...ingredientDefaults,
          createdAt: ingredientCreatedAt,
          userId,
        },
      },
    ],
  };
}

/**
 * The same row after `toMeal`: timestamps as ISO 8601 strings, and no owning
 * `userId` on the meal or its ingredients.
 */
function mappedRow() {
  const row = dbRow();

  return {
    id: row.id,
    name: row.name,
    createdAt: "2026-05-04T10:20:30.000Z",
    items: row.items.map((item) => ({
      ...item,
      ingredient: {
        id: item.ingredient.id,
        ...ingredientDefaults,
        createdAt: "2026-01-02T03:04:05.678Z",
      },
    })),
  };
}

/**
 * Builds the `P2025` Prisma throws when `where` matches no row.
 *
 * @param message Text Prisma would attach to the failure.
 */
function notFound(message: string): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(message, {
    code: "P2025",
    clientVersion: "7.10.0",
  });
}

/**
 * Builds the `P2003` Prisma throws when a row references a missing record.
 *
 * @param message Text Prisma would attach to the failure.
 */
function foreignKey(message: string): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(message, {
    code: "P2003",
    clientVersion: "7.10.0",
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getPrisma).mockReturnValue(
    prisma as unknown as ReturnType<typeof getPrisma>,
  );
  vi.mocked(connection).mockResolvedValue(undefined);
  prisma.$transaction.mockImplementation(
    async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
  );
  planMeal.findMany.mockResolvedValue([]);
  // Every submitted ingredient is the user's unless a test says otherwise.
  ingredient.count.mockResolvedValue(inputIngredientIds.length);
});

describe("createMeal", () => {
  test("writes the owner, nested items.create with positional sortOrder and the read include", async () => {
    meal.create.mockResolvedValue(dbRow());

    await createMeal(userId, input);

    expect(meal.create).toHaveBeenCalledWith({
      data: {
        name: input.name,
        userId,
        items: {
          create: [
            { ingredientId: OATS_ID, grams: 80, sortOrder: 0 },
            {
              ingredientId: "9f1c1f9e-0000-4000-8000-000000000002",
              grams: 200,
              sortOrder: 1,
            },
          ],
        },
      },
      include,
    });
  });

  test("renders the meal and its embedded ingredient timestamps as ISO strings", async () => {
    meal.create.mockResolvedValue(dbRow());

    const created = await createMeal(userId, input);

    expect(created).toEqual(mappedRow());
    expect(typeof created.createdAt).toBe("string");
    expect(typeof created.items[0]?.ingredient.createdAt).toBe("string");
  });

  test("checks that the user owns every referenced ingredient", async () => {
    meal.create.mockResolvedValue(dbRow());

    await createMeal(userId, input);

    expect(ingredient.count).toHaveBeenCalledWith({
      where: { id: { in: inputIngredientIds }, userId },
    });
  });

  test("counts an ingredient listed twice only once", async () => {
    meal.create.mockResolvedValue(dbRow());
    ingredient.count.mockResolvedValue(1);
    const twice = {
      ...input,
      items: [
        { ingredientId: OATS_ID, grams: 80 },
        { ingredientId: OATS_ID, grams: 40 },
      ],
    };

    await createMeal(userId, twice);

    expect(ingredient.count).toHaveBeenCalledWith({
      where: { id: { in: [OATS_ID] }, userId },
    });
    expect(meal.create).toHaveBeenCalledOnce();
  });

  test("rejects an ingredient the user does not own without writing", async () => {
    ingredient.count.mockResolvedValue(inputIngredientIds.length - 1);

    await expect(createMeal(userId, input)).rejects.toBeInstanceOf(
      UnknownIngredientError,
    );
    expect(meal.create).not.toHaveBeenCalled();
  });

  test("translates a foreign-key violation into an unknown ingredient", async () => {
    meal.create.mockRejectedValue(
      foreignKey("Foreign key constraint failed on the field: ingredientId"),
    );

    await expect(createMeal(userId, input)).rejects.toBeInstanceOf(
      UnknownIngredientError,
    );
  });

  test("rethrows any other failure as is", async () => {
    const failure = new Error("connection terminated");
    meal.create.mockRejectedValue(failure);

    await expect(createMeal(userId, input)).rejects.toBe(failure);
  });
});

describe("listMeals", () => {
  test("awaits connection() before querying so the read stays per request", async () => {
    meal.findMany.mockResolvedValue([]);

    await listMeals(userId);

    expect(connection).toHaveBeenCalledOnce();
    expect(connection).toHaveBeenCalledBefore(meal.findMany);
  });

  test("asks for the user's meals with ordered items and ingredients, newest first", async () => {
    meal.findMany.mockResolvedValue([]);

    await listMeals(userId);

    expect(meal.findMany).toHaveBeenCalledWith({
      where: { userId },
      include,
      orderBy: { createdAt: "desc" },
    });
  });

  test("maps every row with ISO timestamps, in the order the database gave", async () => {
    meal.findMany.mockResolvedValue([
      dbRow(),
      {
        ...dbRow(),
        id: "meal-2",
        name: "Cod bowl",
        createdAt: new Date("2026-03-01T00:00:00.000Z"),
      },
    ]);

    const listed = await listMeals(userId);

    expect(listed).toEqual([
      mappedRow(),
      {
        ...mappedRow(),
        id: "meal-2",
        name: "Cod bowl",
        createdAt: "2026-03-01T00:00:00.000Z",
      },
    ]);
  });
});

describe("updateMeal", () => {
  test("addresses the user's meal by id and replaces its items with positional sortOrder", async () => {
    meal.update.mockResolvedValue(dbRow());

    await updateMeal(userId, "meal-1", input);

    expect(meal.update).toHaveBeenCalledWith({
      where: { id: "meal-1", userId },
      data: {
        name: input.name,
        items: {
          deleteMany: {},
          create: [
            { ingredientId: OATS_ID, grams: 80, sortOrder: 0 },
            {
              ingredientId: "9f1c1f9e-0000-4000-8000-000000000002",
              grams: 200,
              sortOrder: 1,
            },
          ],
        },
      },
      include,
    });
  });

  test("names the meal when Prisma reports it missing", async () => {
    meal.update.mockRejectedValue(
      notFound(
        "An operation failed because it depends on one or more records that were required but not found.",
      ),
    );

    await expect(updateMeal(userId, "missing", input)).rejects.toThrow(
      "Unknown meal: missing",
    );
  });

  test("treats another user's meal as unknown", async () => {
    meal.update.mockRejectedValue(notFound("No record was found."));

    await expect(updateMeal("someone-else", "theirs", input)).rejects.toThrow(
      "Unknown meal: theirs",
    );
    expect(meal.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "theirs", userId: "someone-else" },
      }),
    );
  });

  test("rejects an ingredient the user does not own without writing", async () => {
    ingredient.count.mockResolvedValue(0);

    await expect(updateMeal(userId, "meal-1", input)).rejects.toBeInstanceOf(
      UnknownIngredientError,
    );
    expect(ingredient.count).toHaveBeenCalledWith({
      where: { id: { in: inputIngredientIds }, userId },
    });
    expect(meal.update).not.toHaveBeenCalled();
  });

  test("translates a foreign-key violation into an unknown ingredient", async () => {
    meal.update.mockRejectedValue(
      foreignKey("Foreign key constraint failed on the field: ingredientId"),
    );

    await expect(updateMeal(userId, "meal-1", input)).rejects.toBeInstanceOf(
      UnknownIngredientError,
    );
  });

  test("rethrows any other error as is", async () => {
    const failure = new Prisma.PrismaClientKnownRequestError("value too long", {
      code: "P2000",
      clientVersion: "7.10.0",
    });
    meal.update.mockRejectedValue(failure);

    await expect(updateMeal(userId, "meal-1", input)).rejects.toBe(failure);
  });
});

describe("deleteMeal", () => {
  test("clears only the user's past plans, then removes the meal in one transaction", async () => {
    tx.meal.delete.mockResolvedValue({ id: "meal-1" });

    await deleteMeal(userId, "meal-1");

    const today = expect.any(Date);
    expect(planMeal.findMany).toHaveBeenCalledWith({
      where: { userId, mealId: "meal-1", date: { gte: today } },
      select: { date: true },
      orderBy: { date: "asc" },
    });
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(tx.planMeal.deleteMany).toHaveBeenCalledWith({
      where: { userId, mealId: "meal-1", date: { lt: today } },
    });
    expect(tx.meal.delete).toHaveBeenCalledWith({
      where: { id: "meal-1", userId },
    });
  });

  test("refuses to delete a meal that is still planned today or later", async () => {
    planMeal.findMany.mockResolvedValue([
      { date: new Date(Date.UTC(2026, 9, 13)) },
      { date: new Date(Date.UTC(2026, 9, 20)) },
    ]);

    const failure = await deleteMeal(userId, "meal-1").catch(
      (error: unknown) => error,
    );

    expect(failure).toBeInstanceOf(MealInUseError);
    expect((failure as MealInUseError).dayKeys).toEqual([
      "2026-10-13",
      "2026-10-20",
    ]);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  test("names the meal when Prisma reports it missing", async () => {
    tx.meal.delete.mockRejectedValue(
      notFound("Record to delete does not exist."),
    );

    await expect(deleteMeal(userId, "missing")).rejects.toThrow(
      "Unknown meal: missing",
    );
  });

  test("treats another user's meal as unknown", async () => {
    tx.meal.delete.mockRejectedValue(
      notFound("Record to delete does not exist."),
    );

    await expect(deleteMeal("someone-else", "theirs")).rejects.toThrow(
      "Unknown meal: theirs",
    );
    expect(tx.meal.delete).toHaveBeenCalledWith({
      where: { id: "theirs", userId: "someone-else" },
    });
  });

  test("rethrows a foreign-key failure no plan explains any more", async () => {
    const failure = new Prisma.PrismaClientKnownRequestError("foreign key", {
      code: "P2003",
      clientVersion: "7.10.0",
    });
    prisma.$transaction.mockRejectedValue(failure);

    await expect(deleteMeal(userId, "meal-1")).rejects.toBe(failure);
  });

  test("rethrows a non-Prisma error as is", async () => {
    const failure = new Error("connection terminated");
    prisma.$transaction.mockRejectedValue(failure);

    await expect(deleteMeal(userId, "meal-1")).rejects.toBe(failure);
  });
});
