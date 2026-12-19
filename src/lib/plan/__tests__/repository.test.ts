import { connection } from "next/server";

import { beforeEach, describe, expect, test, vi } from "vitest";

import { getPrisma } from "@/lib/db/prisma";
import {
  PlanDayPassedError,
  PlannedMealEatenError,
  PlannedMealNotFoundError,
  PlannedMealNotTodayError,
  PlanTargetNotFoundError,
} from "@/lib/plan/errors";
import {
  assignMeal,
  getPlannedMeal,
  getPlansForRange,
  getSlotPlanUsage,
  listPlansForSlot,
  movePlannedMeal,
  removePlannedMeal,
  setPlanMealEaten,
  swapPlannedMeal,
} from "@/lib/plan/repository";
import { testUser } from "@test/factories";

// Same hand-rolled Prisma stub as the other suites: fast, no PostgreSQL
// container, and every assertion is on the call shape the repository sends.
vi.mock("next/server", () => ({ connection: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ getPrisma: vi.fn() }));

const planMeal = {
  findMany: vi.fn(),
  findFirst: vi.fn(),
  aggregate: vi.fn(),
  create: vi.fn(),
  deleteMany: vi.fn(),
  updateMany: vi.fn(),
};

/** Ownership checks `assignMeal` runs before it writes. */
const meal = { count: vi.fn() };
const mealSlot = { count: vi.fn() };

const createdAt = new Date("2026-05-04T10:20:30.000Z");
const ingredientCreatedAt = new Date("2026-01-02T03:04:05.678Z");
const OATS_ID = "9f1c1f9e-0000-4000-8000-000000000001";
const DATE = new Date(Date.UTC(2026, 9, 13));
const YESTERDAY = new Date(Date.UTC(2026, 9, 12));
const TOMORROW = new Date(Date.UTC(2026, 9, 14));
/** The day the guarded writes treat as today: {@link DATE}. */
const TODAY = "2026-10-13";

/** What the database answers for the last position in use in a slot. */
function lastPosition(sortOrder: number | null) {
  return { _max: { sortOrder } };
}

/** The narrow read a refused write uses to explain itself. */
function guardRow(overrides: Record<string, unknown> = {}) {
  return { id: "plan-meal-1", date: DATE, eaten: false, ...overrides };
}

/** The same include shape plan reads embed: the meal, its items, ingredients. */
const include = {
  meal: {
    include: {
      items: { include: { ingredient: true }, orderBy: { sortOrder: "asc" } },
    },
  },
};

/** The embedded meal row as Prisma returns it. */
function dbMeal() {
  return {
    id: "meal-1",
    name: "Oatmeal & Protein Bowl",
    createdAt,
    items: [
      {
        id: "item-1",
        grams: 80,
        sortOrder: 0,
        mealId: "meal-1",
        ingredientId: OATS_ID,
        ingredient: {
          id: OATS_ID,
          name: "Oats",
          caloriesPer100g: 389,
          proteinPer100g: 16.9,
          carbsPer100g: 66.3,
          fatPer100g: 6.9,
          createdAt: ingredientCreatedAt,
        },
      },
    ],
  };
}

/** A plan row as Prisma returns it, with the meal embedded. */
function dbRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "plan-meal-1",
    date: DATE,
    mealSlotId: "meal-slot-1",
    mealId: "meal-1",
    sortOrder: 0,
    createdAt,
    userId: testUser.id,
    meal: dbMeal(),
    ...overrides,
  };
}

/**
 * The same row after `toPlannedMeal`: strings for every timestamp, and no
 * `userId`.
 */
function mappedRow() {
  return {
    id: "plan-meal-1",
    date: "2026-10-13",
    mealSlotId: "meal-slot-1",
    mealId: "meal-1",
    sortOrder: 0,
    meal: {
      id: "meal-1",
      name: "Oatmeal & Protein Bowl",
      createdAt: "2026-05-04T10:20:30.000Z",
      items: [
        {
          id: "item-1",
          grams: 80,
          sortOrder: 0,
          mealId: "meal-1",
          ingredientId: OATS_ID,
          ingredient: {
            id: OATS_ID,
            name: "Oats",
            caloriesPer100g: 389,
            proteinPer100g: 16.9,
            carbsPer100g: 66.3,
            fatPer100g: 6.9,
            createdAt: "2026-01-02T03:04:05.678Z",
          },
        },
      ],
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getPrisma).mockReturnValue({
    planMeal,
    meal,
    mealSlot,
  } as unknown as ReturnType<typeof getPrisma>);
  vi.mocked(connection).mockResolvedValue(undefined);
  meal.count.mockResolvedValue(1);
  mealSlot.count.mockResolvedValue(1);
  planMeal.aggregate.mockResolvedValue(lastPosition(null));
});

describe("getPlansForRange", () => {
  test("awaits connection() before querying", async () => {
    planMeal.findMany.mockResolvedValue([]);

    await getPlansForRange(testUser.id, DATE, DATE);

    expect(connection).toHaveBeenCalledOnce();
    expect(connection).toHaveBeenCalledBefore(planMeal.findMany);
  });

  test("scopes the user and the range and reads the meal with its items", async () => {
    planMeal.findMany.mockResolvedValue([]);
    const end = new Date(Date.UTC(2026, 9, 19));

    await getPlansForRange(testUser.id, DATE, end);

    expect(planMeal.findMany).toHaveBeenCalledWith({
      where: { userId: testUser.id, date: { gte: DATE, lte: end } },
      include,
      orderBy: [
        { date: "asc" },
        { mealSlotId: "asc" },
        { sortOrder: "asc" },
        { createdAt: "asc" },
        { id: "asc" },
      ],
    });
  });

  test("maps rows to day keys and ISO timestamps, dropping the owner", async () => {
    planMeal.findMany.mockResolvedValue([dbRow()]);

    await expect(getPlansForRange(testUser.id, DATE, DATE)).resolves.toEqual([
      mappedRow(),
    ]);
  });
});

describe("getPlannedMeal", () => {
  test("reads one of the user's rows by id with the meal embedded", async () => {
    planMeal.findFirst.mockResolvedValue(dbRow());

    await expect(getPlannedMeal(testUser.id, "plan-meal-1")).resolves.toEqual(
      mappedRow(),
    );
    expect(planMeal.findFirst).toHaveBeenCalledWith({
      where: { id: "plan-meal-1", userId: testUser.id },
      include,
    });
  });

  test("returns null when the user has no row with that id", async () => {
    planMeal.findFirst.mockResolvedValue(null);

    await expect(getPlannedMeal(testUser.id, "missing")).resolves.toBeNull();
  });
});

describe("assignMeal", () => {
  test("appends after what is already in the slot, copies included", async () => {
    // The last row in the slot — possibly another copy of the same
    // template — is at position 1, so the next one takes position 2.
    planMeal.aggregate.mockResolvedValue(lastPosition(1));
    planMeal.create.mockResolvedValue({ id: "plan-meal-9" });

    await expect(
      assignMeal(testUser.id, DATE, "meal-slot-1", "meal-1", TODAY),
    ).resolves.toBe("plan-meal-9");

    expect(planMeal.aggregate).toHaveBeenCalledWith({
      where: { userId: testUser.id, date: DATE, mealSlotId: "meal-slot-1" },
      _max: { sortOrder: true },
    });
    expect(planMeal.create).toHaveBeenCalledWith({
      data: {
        userId: testUser.id,
        date: DATE,
        mealSlotId: "meal-slot-1",
        mealId: "meal-1",
        sortOrder: 2,
      },
      select: { id: true },
    });
  });

  test("checks that the user owns both the meal and the slot", async () => {
    planMeal.aggregate.mockResolvedValue(lastPosition(null));

    await assignMeal(testUser.id, DATE, "meal-slot-1", "meal-1", TODAY);

    expect(meal.count).toHaveBeenCalledWith({
      where: { id: "meal-1", userId: testUser.id },
    });
    expect(mealSlot.count).toHaveBeenCalledWith({
      where: { id: "meal-slot-1", goals: { userId: testUser.id } },
    });
  });

  test("refuses a meal the user does not own", async () => {
    meal.count.mockResolvedValue(0);

    const failure = await assignMeal(
      testUser.id,
      DATE,
      "meal-slot-1",
      "foreign-meal",
      TODAY,
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(PlanTargetNotFoundError);
    expect((failure as PlanTargetNotFoundError).target).toBe("meal");
    expect(planMeal.create).not.toHaveBeenCalled();
  });

  test("refuses a slot the user does not own", async () => {
    mealSlot.count.mockResolvedValue(0);

    const failure = await assignMeal(
      testUser.id,
      DATE,
      "foreign-slot",
      "meal-1",
      TODAY,
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(PlanTargetNotFoundError);
    expect((failure as PlanTargetNotFoundError).target).toBe("slot");
    expect(planMeal.create).not.toHaveBeenCalled();
  });

  test("refuses a day that has passed, before any read", async () => {
    await expect(
      assignMeal(testUser.id, YESTERDAY, "meal-slot-1", "meal-1", TODAY),
    ).rejects.toThrow(new PlanDayPassedError("2026-10-12"));
    expect(meal.count).not.toHaveBeenCalled();
    expect(planMeal.create).not.toHaveBeenCalled();
  });

  test("accepts a later day", async () => {
    planMeal.aggregate.mockResolvedValue(lastPosition(null));

    await assignMeal(testUser.id, TOMORROW, "meal-slot-1", "meal-1", TODAY);

    expect(planMeal.create).toHaveBeenCalledOnce();
  });

  test("rethrows any other failure as is", async () => {
    const failure = new Error("connection terminated");
    planMeal.aggregate.mockRejectedValue(failure);

    await expect(
      assignMeal(testUser.id, DATE, "meal-slot-1", "meal-1", TODAY),
    ).rejects.toBe(failure);
  });
});

describe("removePlannedMeal", () => {
  test("deletes the user's row, guarded to today or later", async () => {
    planMeal.deleteMany.mockResolvedValue({ count: 1 });

    await removePlannedMeal(testUser.id, "plan-meal-1", TODAY);

    expect(planMeal.deleteMany).toHaveBeenCalledWith({
      where: {
        id: "plan-meal-1",
        userId: testUser.id,
        date: { gte: DATE },
      },
    });
    expect(planMeal.findFirst).not.toHaveBeenCalled();
  });

  test("names the plan when the user has no row with that id", async () => {
    planMeal.deleteMany.mockResolvedValue({ count: 0 });
    planMeal.findFirst.mockResolvedValue(null);

    await expect(
      removePlannedMeal(testUser.id, "missing", TODAY),
    ).rejects.toThrow(new PlannedMealNotFoundError("missing"));
    expect(planMeal.findFirst).toHaveBeenCalledWith({
      where: { id: "missing", userId: testUser.id },
      select: { id: true, date: true, eaten: true },
    });
  });

  test("refuses a row on a day that has passed", async () => {
    planMeal.deleteMany.mockResolvedValue({ count: 0 });
    planMeal.findFirst.mockResolvedValue(guardRow({ date: YESTERDAY }));

    await expect(
      removePlannedMeal(testUser.id, "plan-meal-1", TODAY),
    ).rejects.toThrow(new PlanDayPassedError("2026-10-12"));
  });

  test("reports a row that changed between the write and the check", async () => {
    planMeal.deleteMany.mockResolvedValue({ count: 0 });
    planMeal.findFirst.mockResolvedValue(guardRow());

    await expect(
      removePlannedMeal(testUser.id, "plan-meal-1", TODAY),
    ).rejects.toThrow("Plan meal changed while saving: plan-meal-1");
  });
});

describe("movePlannedMeal", () => {
  test("moves the row to the end of another slot and day", async () => {
    planMeal.findFirst.mockResolvedValue(guardRow());
    planMeal.aggregate.mockResolvedValue(lastPosition(2));
    planMeal.updateMany.mockResolvedValue({ count: 1 });

    await movePlannedMeal(
      testUser.id,
      "plan-meal-1",
      TOMORROW,
      "meal-slot-2",
      TODAY,
    );

    expect(mealSlot.count).toHaveBeenCalledWith({
      where: { id: "meal-slot-2", goals: { userId: testUser.id } },
    });
    expect(planMeal.aggregate).toHaveBeenCalledWith({
      where: {
        userId: testUser.id,
        date: TOMORROW,
        mealSlotId: "meal-slot-2",
        id: { not: "plan-meal-1" },
      },
      _max: { sortOrder: true },
    });
    expect(planMeal.updateMany).toHaveBeenCalledWith({
      where: {
        id: "plan-meal-1",
        userId: testUser.id,
        date: { gte: DATE },
      },
      data: {
        date: TOMORROW,
        mealSlotId: "meal-slot-2",
        sortOrder: 3,
        eaten: false,
      },
    });
  });

  test("keeps the tick when the meal stays on today", async () => {
    planMeal.findFirst.mockResolvedValue(guardRow({ eaten: true }));
    planMeal.aggregate.mockResolvedValue(lastPosition(null));
    planMeal.updateMany.mockResolvedValue({ count: 1 });

    await movePlannedMeal(
      testUser.id,
      "plan-meal-1",
      DATE,
      "meal-slot-2",
      TODAY,
    );

    expect(planMeal.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { date: DATE, mealSlotId: "meal-slot-2", sortOrder: 0 },
      }),
    );
  });

  test("refuses to move into a day that has passed, before reading", async () => {
    await expect(
      movePlannedMeal(
        testUser.id,
        "plan-meal-1",
        YESTERDAY,
        "meal-slot-1",
        TODAY,
      ),
    ).rejects.toThrow(new PlanDayPassedError("2026-10-12"));
    expect(planMeal.findFirst).not.toHaveBeenCalled();
    expect(planMeal.updateMany).not.toHaveBeenCalled();
  });

  test("refuses to move out of a day that has passed", async () => {
    planMeal.findFirst.mockResolvedValue(guardRow({ date: YESTERDAY }));

    await expect(
      movePlannedMeal(
        testUser.id,
        "plan-meal-1",
        TOMORROW,
        "meal-slot-1",
        TODAY,
      ),
    ).rejects.toThrow(new PlanDayPassedError("2026-10-12"));
    expect(planMeal.updateMany).not.toHaveBeenCalled();
  });

  test("refuses a slot the user does not own", async () => {
    mealSlot.count.mockResolvedValue(0);

    const failure = await movePlannedMeal(
      testUser.id,
      "plan-meal-1",
      TOMORROW,
      "foreign-slot",
      TODAY,
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(PlanTargetNotFoundError);
    expect((failure as PlanTargetNotFoundError).target).toBe("slot");
    expect(planMeal.updateMany).not.toHaveBeenCalled();
  });

  test("names the plan when the user has no row with that id", async () => {
    planMeal.findFirst.mockResolvedValue(null);

    await expect(
      movePlannedMeal(testUser.id, "missing", TOMORROW, "meal-slot-1", TODAY),
    ).rejects.toThrow(new PlannedMealNotFoundError("missing"));
    expect(planMeal.updateMany).not.toHaveBeenCalled();
  });

  test("re-checks a row that vanished or passed while moving", async () => {
    planMeal.findFirst
      .mockResolvedValueOnce(guardRow())
      .mockResolvedValueOnce(null);
    planMeal.aggregate.mockResolvedValue(lastPosition(null));
    planMeal.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      movePlannedMeal(
        testUser.id,
        "plan-meal-1",
        TOMORROW,
        "meal-slot-1",
        TODAY,
      ),
    ).rejects.toThrow(PlannedMealNotFoundError);
  });
});

describe("listPlansForSlot", () => {
  test("reads the user's forward plans in the slot and returns their day keys", async () => {
    const from = new Date(Date.UTC(2026, 9, 13));
    planMeal.findMany.mockResolvedValue([
      { date: new Date(Date.UTC(2026, 9, 13)) },
      { date: new Date(Date.UTC(2026, 9, 20)) },
    ]);

    await expect(
      listPlansForSlot(testUser.id, "meal-slot-1", from),
    ).resolves.toEqual(["2026-10-13", "2026-10-20"]);
    expect(planMeal.findMany).toHaveBeenCalledWith({
      where: {
        userId: testUser.id,
        mealSlotId: "meal-slot-1",
        date: { gte: from },
      },
      select: { date: true },
      orderBy: { date: "asc" },
    });
  });
});

describe("getSlotPlanUsage", () => {
  test("splits each slot's days around today and skips unplanned slots", async () => {
    planMeal.findMany.mockResolvedValue([
      { mealSlotId: "lunch", date: new Date(Date.UTC(2026, 9, 12)) },
      { mealSlotId: "lunch", date: new Date(Date.UTC(2026, 9, 13)) },
      { mealSlotId: "lunch", date: new Date(Date.UTC(2026, 9, 14)) },
      { mealSlotId: "dinner", date: new Date(Date.UTC(2026, 9, 1)) },
    ]);

    await expect(getSlotPlanUsage(testUser.id, "2026-10-13")).resolves.toEqual({
      lunch: {
        upcomingDays: ["2026-10-13", "2026-10-14"],
        hasPastPlans: true,
      },
      dinner: { upcomingDays: [], hasPastPlans: true },
    });
    expect(planMeal.findMany).toHaveBeenCalledWith({
      where: { userId: testUser.id },
      select: { mealSlotId: true, date: true },
      distinct: ["mealSlotId", "date"],
      orderBy: { date: "asc" },
    });
    expect(connection).toHaveBeenCalled();
  });

  test("returns nothing when no plan exists", async () => {
    planMeal.findMany.mockResolvedValue([]);

    await expect(getSlotPlanUsage(testUser.id)).resolves.toEqual({});
  });
});

describe("setPlanMealEaten", () => {
  test("writes the tick scoped to the owner and today", async () => {
    planMeal.updateMany.mockResolvedValue({ count: 1 });

    await setPlanMealEaten(testUser.id, "plan-1", true, TODAY);

    expect(planMeal.updateMany).toHaveBeenCalledWith({
      where: { id: "plan-1", userId: testUser.id, date: DATE },
      data: { eaten: true },
    });
  });

  test("throws when the user has no such plan", async () => {
    planMeal.updateMany.mockResolvedValue({ count: 0 });
    planMeal.findFirst.mockResolvedValue(null);

    await expect(
      setPlanMealEaten(testUser.id, "foreign", false, TODAY),
    ).rejects.toThrow(new PlannedMealNotFoundError("foreign"));
  });

  test.each([
    ["a future", TOMORROW, "2026-10-14"],
    ["a past", YESTERDAY, "2026-10-12"],
  ])("refuses a meal on %s day", async (_label, date, key) => {
    planMeal.updateMany.mockResolvedValue({ count: 0 });
    planMeal.findFirst.mockResolvedValue(guardRow({ date }));

    await expect(
      setPlanMealEaten(testUser.id, "plan-meal-1", true, TODAY),
    ).rejects.toThrow(new PlannedMealNotTodayError(key));
  });
});

describe("swapPlannedMeal", () => {
  test("replaces the template of today's uneaten row in place", async () => {
    meal.count.mockResolvedValue(1);
    planMeal.updateMany.mockResolvedValue({ count: 1 });

    await swapPlannedMeal(testUser.id, "plan-1", "meal-2", TODAY);

    expect(meal.count).toHaveBeenCalledWith({
      where: { id: "meal-2", userId: testUser.id },
    });
    expect(planMeal.updateMany).toHaveBeenCalledWith({
      where: { id: "plan-1", userId: testUser.id, eaten: false, date: DATE },
      data: { mealId: "meal-2" },
    });
  });

  test("refuses a template the user doesn't own, before writing", async () => {
    meal.count.mockResolvedValue(0);

    await expect(
      swapPlannedMeal(testUser.id, "plan-1", "foreign", TODAY),
    ).rejects.toBeInstanceOf(PlanTargetNotFoundError);
    expect(planMeal.updateMany).not.toHaveBeenCalled();
  });

  test("throws when the row isn't the user's", async () => {
    planMeal.updateMany.mockResolvedValue({ count: 0 });
    planMeal.findFirst.mockResolvedValue(null);

    await expect(
      swapPlannedMeal(testUser.id, "plan-1", "meal-2", TODAY),
    ).rejects.toThrow(new PlannedMealNotFoundError("plan-1"));
  });

  test("refuses a ticked row", async () => {
    planMeal.updateMany.mockResolvedValue({ count: 0 });
    planMeal.findFirst.mockResolvedValue(guardRow({ eaten: true }));

    await expect(
      swapPlannedMeal(testUser.id, "plan-meal-1", "meal-2", TODAY),
    ).rejects.toThrow(new PlannedMealEatenError("plan-meal-1"));
  });

  test("refuses a row on another day", async () => {
    planMeal.updateMany.mockResolvedValue({ count: 0 });
    planMeal.findFirst.mockResolvedValue(guardRow({ date: TOMORROW }));

    await expect(
      swapPlannedMeal(testUser.id, "plan-meal-1", "meal-2", TODAY),
    ).rejects.toThrow(PlannedMealNotTodayError);
  });
});
