import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { toAssistantDay } from "@/lib/ai-assistants/plan";
import { createMcpServer } from "@/lib/ai-assistants/server";
import { keyFromDbDate } from "@/lib/calendar/week";
import { getGoals } from "@/lib/goals/repository";
import type { Goals } from "@/lib/goals/types";
import type { Meal } from "@/lib/meals/types";
import {
  PlannedMealNotFoundError,
  PlanTargetNotFoundError,
} from "@/lib/plan/errors";
import {
  assignMeal,
  getPlannedMeal,
  getPlansForRange,
  movePlannedMeal,
  removePlannedMeal,
  setPlanMealEaten,
} from "@/lib/plan/repository";
import { assertDayOpen, assertTickable } from "@/lib/plan/rules";
import type { PlannedMeal } from "@/lib/plan/types";
import {
  makeGoals,
  makeMeal,
  makeMealSlot,
  makePlannedMeal,
  testUser,
} from "@test/factories";

vi.mock("@/lib/goals/repository", () => ({ getGoals: vi.fn() }));
vi.mock("@/lib/meals/repository", () => ({ listMeals: vi.fn() }));
vi.mock("@/lib/ingredients/repository", () => ({ listIngredients: vi.fn() }));
vi.mock("@/lib/plan/repository", () => ({
  getPlansForRange: vi.fn(),
  getPlannedMeal: vi.fn(),
  assignMeal: vi.fn(),
  movePlannedMeal: vi.fn(),
  removePlannedMeal: vi.fn(),
  setPlanMealEaten: vi.fn(),
}));
vi.mock("@/lib/calendar/week", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/calendar/week")>()),
  todayKey: () => TODAY,
}));

/** The server's today in every test. */
const TODAY = "2026-10-13";
const YESTERDAY = "2026-10-12";
const TOMORROW = "2026-10-14";
const FRIDAY = "2026-10-16";

/** The four tools this suite covers. */
const WRITE_TOOLS = [
  "plan_meal",
  "move_planned_meal",
  "remove_planned_meal",
  "set_eaten",
];

const BREAKFAST_ID = "5a000000-0000-4000-8000-000000000001";
const LUNCH_ID = "5a000000-0000-4000-8000-000000000002";
const DINNER_ID = "5a000000-0000-4000-8000-000000000003";
const OATS_MEAL_ID = "4e000000-0000-4000-8000-000000000001";
const PASTA_MEAL_ID = "4e000000-0000-4000-8000-000000000002";

/** Ids that belong to another Owner: the test Owner's tools must not see them. */
const OTHER_SLOT_ID = "5a000000-0000-4000-8000-0000000000ff";
const OTHER_MEAL_ID = "4e000000-0000-4000-8000-0000000000ff";
const OTHER_PLAN_ID = "9a000000-0000-4000-8000-0000000000ff";

const goals: Goals = makeGoals({
  slots: [
    makeMealSlot({ id: BREAKFAST_ID, name: "Breakfast", percent: 30 }),
    makeMealSlot({ id: LUNCH_ID, name: "Lunch", percent: 40, sortOrder: 1 }),
    makeMealSlot({ id: DINNER_ID, name: "Dinner", percent: 30, sortOrder: 2 }),
  ],
});

const meals: Meal[] = [
  makeMeal({ id: OATS_MEAL_ID, name: "Oatmeal" }),
  makeMeal({ id: PASTA_MEAL_ID, name: "Pasta" }),
];

/** The test Owner's plan, as the fake repository holds it. */
let plans: PlannedMeal[];

/** Counter behind the ids the fake repository hands out. */
let nextId = 1;

/**
 * Builds a plan id the fake repository could have handed out.
 *
 * @param n Which one.
 */
function planId(n: number) {
  return `9a000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

/**
 * Puts a Planned meal in the test Owner's plan.
 *
 * @param overrides What to change on top of an uneaten Oatmeal at today's
 * breakfast.
 */
function seed(overrides: Partial<PlannedMeal> = {}): PlannedMeal {
  const meal = meals.find((m) => m.id === overrides.mealId) ?? meals[0];
  const plan = makePlannedMeal({
    id: planId(nextId++),
    date: TODAY,
    mealSlotId: BREAKFAST_ID,
    mealId: meal.id,
    meal,
    ...overrides,
  });
  plans.push(plan);
  return plan;
}

/**
 * Finds one of the test Owner's Planned meals, as the repository's owner
 * filter would: another Owner's id finds nothing.
 *
 * @param userId Owner asked for.
 * @param id Planned meal id.
 */
function ownRow(userId: string, id: string) {
  return userId === testUser.id ? plans.find((p) => p.id === id) : undefined;
}

/**
 * Stubs the plan repository as a small in-memory store of the test Owner's
 * plan. It scopes by Owner as the real queries do, so another Owner's ids are
 * "not found", and it enforces the real plan rules, throwing the real errors.
 */
function stubPlanRepository() {
  vi.mocked(getGoals).mockImplementation(async (userId) =>
    userId === testUser.id ? goals : null,
  );
  vi.mocked(getPlansForRange).mockImplementation(async (userId, start, end) =>
    userId === testUser.id
      ? plans.filter(
          (p) => p.date >= keyFromDbDate(start) && p.date <= keyFromDbDate(end),
        )
      : [],
  );
  vi.mocked(getPlannedMeal).mockImplementation(
    async (userId, id) => ownRow(userId, id) ?? null,
  );
  vi.mocked(assignMeal).mockImplementation(
    async (userId, date, mealSlotId, mealId, today) => {
      assertDayOpen(keyFromDbDate(date), today);
      const meal = meals.find((m) => m.id === mealId);
      const owned = userId === testUser.id;
      if (!owned || !meal) throw new PlanTargetNotFoundError("meal", mealId);
      if (!goals.slots.some((s) => s.id === mealSlotId)) {
        throw new PlanTargetNotFoundError("slot", mealSlotId);
      }
      return seed({ date: keyFromDbDate(date), mealSlotId, mealId }).id;
    },
  );
  vi.mocked(movePlannedMeal).mockImplementation(
    async (userId, id, date, mealSlotId, today) => {
      const target = keyFromDbDate(date);
      assertDayOpen(target, today);
      if (!goals.slots.some((s) => s.id === mealSlotId)) {
        throw new PlanTargetNotFoundError("slot", mealSlotId);
      }
      const row = ownRow(userId, id);
      if (!row) throw new PlannedMealNotFoundError(id);
      assertDayOpen(row.date, today);
      Object.assign(row, {
        date: target,
        mealSlotId,
        ...(target !== today && { eaten: false }),
      });
    },
  );
  vi.mocked(removePlannedMeal).mockImplementation(async (userId, id, today) => {
    const row = ownRow(userId, id);
    if (!row) throw new PlannedMealNotFoundError(id);
    assertDayOpen(row.date, today);
    plans = plans.filter((p) => p !== row);
  });
  vi.mocked(setPlanMealEaten).mockImplementation(
    async (userId, id, eaten, today) => {
      const row = ownRow(userId, id);
      if (!row) throw new PlannedMealNotFoundError(id);
      assertTickable(row, today);
      row.eaten = eaten;
    },
  );
}

/**
 * One day of the test Owner's plan as `get_day` would return it now.
 *
 * @param date The day.
 */
function dayNow(date: string) {
  return toAssistantDay(goals, plans, date, TODAY);
}

/**
 * Calls a tool and returns its result, typed loosely for assertions.
 *
 * @param name The tool.
 * @param args Its arguments.
 */
async function call(name: string, args: Record<string, unknown> = {}) {
  return client.callTool({ name, arguments: args }) as Promise<{
    isError?: boolean;
    content: { type: string; text: string }[];
    structuredContent?: Record<string, unknown>;
  }>;
}

/**
 * The text of a tool result, for asserting on refusals.
 *
 * @param result The result.
 */
function textOf(result: Awaited<ReturnType<typeof call>>) {
  return result.content.map((part) => part.text).join("\n");
}

let client: Client;

/**
 * Connects an in-memory MCP client to a server acting for the test Owner.
 */
async function connect() {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await createMcpServer(testUser.id).connect(serverTransport);
  client = new Client({ name: "test-client", version: "1.0.0" });
  await client.connect(clientTransport);
}

beforeEach(async () => {
  vi.clearAllMocks();
  plans = [];
  nextId = 1;
  stubPlanRepository();
  await connect();
});

afterEach(async () => {
  await client?.close();
});

describe("plan-changing tools", () => {
  test.each(WRITE_TOOLS)(
    "offers %s as a write tool with input and output schemas",
    async (name) => {
      const { tools } = await client.listTools();
      const tool = tools.find((candidate) => candidate.name === name);

      expect(tool?.annotations).toMatchObject({
        readOnlyHint: false,
        openWorldHint: false,
      });
      expect(tool?.description).toBeTruthy();
      expect(tool?.inputSchema.properties).toBeDefined();
      expect(tool?.outputSchema).toBeDefined();
    },
  );

  test("marks only remove_planned_meal as destructive, so clients ask first", async () => {
    const { tools } = await client.listTools();
    const destructive = tools
      .filter((tool) => tool.annotations?.destructiveHint)
      .map((tool) => tool.name);

    expect(destructive).toEqual(["remove_planned_meal"]);
  });

  test("offers no swap tool", async () => {
    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name)).not.toContainEqual(
      expect.stringContaining("swap"),
    );
  });

  test("tells the assistant how to swap and to ask before removing", () => {
    const instructions = client.getInstructions() ?? "";

    expect(instructions).toContain("remove_planned_meal");
    expect(instructions).toContain("plan_meal");
  });

  test("refuses ids that aren't UUIDs before reaching the plan", async () => {
    const result = await call("remove_planned_meal", {
      plannedMealId: "not-an-id",
    });

    expect(result.isError).toBe(true);
    expect(removePlannedMeal).not.toHaveBeenCalled();
  });
});

describe("plan_meal", () => {
  test("plans a Meal and returns its id and the day as it now stands", async () => {
    const result = await call("plan_meal", {
      date: FRIDAY,
      mealSlotId: DINNER_ID,
      mealId: PASTA_MEAL_ID,
    });

    expect(result.isError).toBeFalsy();
    expect(assignMeal).toHaveBeenCalledWith(
      testUser.id,
      new Date(Date.UTC(2026, 9, 16)),
      DINNER_ID,
      PASTA_MEAL_ID,
      TODAY,
    );
    expect(result.structuredContent).toEqual({
      today: TODAY,
      plannedMealId: planId(1),
      day: dayNow(FRIDAY),
    });
    const dinner = dayNow(FRIDAY).mealSlots[2];
    expect(dinner.plannedMeals.map((meal) => meal.name)).toEqual(["Pasta"]);
  });

  test("plans for today", async () => {
    const result = await call("plan_meal", {
      date: TODAY,
      mealSlotId: LUNCH_ID,
      mealId: OATS_MEAL_ID,
    });

    expect(result.isError).toBeFalsy();
    expect(plans).toHaveLength(1);
  });

  test("refuses a day that has passed, and says why", async () => {
    const result = await call("plan_meal", {
      date: YESTERDAY,
      mealSlotId: LUNCH_ID,
      mealId: OATS_MEAL_ID,
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain(YESTERDAY);
    expect(textOf(result)).toContain("today");
    expect(plans).toEqual([]);
  });

  test("treats another Owner's Meal as not found", async () => {
    const result = await call("plan_meal", {
      date: TODAY,
      mealSlotId: LUNCH_ID,
      mealId: OTHER_MEAL_ID,
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("no Meal with that id");
    expect(textOf(result)).toContain("list_meals");
    expect(plans).toEqual([]);
  });

  test("treats another Owner's Meal Slot as not found", async () => {
    const result = await call("plan_meal", {
      date: TODAY,
      mealSlotId: OTHER_SLOT_ID,
      mealId: OATS_MEAL_ID,
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("no Meal Slot with that id");
    expect(textOf(result)).toContain("get_day");
  });

  test("requires every argument", async () => {
    const result = await call("plan_meal", { date: TODAY });

    expect(result.isError).toBe(true);
    expect(assignMeal).not.toHaveBeenCalled();
  });

  test("returns day null if the Budget is gone by the time it reads back", async () => {
    vi.mocked(getGoals).mockResolvedValue(null);

    const result = await call("plan_meal", {
      date: TODAY,
      mealSlotId: LUNCH_ID,
      mealId: OATS_MEAL_ID,
    });

    expect(result.structuredContent).toEqual({
      today: TODAY,
      plannedMealId: planId(1),
      day: null,
    });
  });
});

describe("move_planned_meal", () => {
  test("moves a Planned meal to another day and slot, and returns both days", async () => {
    const plan = seed({ date: TOMORROW, mealSlotId: DINNER_ID });

    const result = await call("move_planned_meal", {
      plannedMealId: plan.id,
      date: FRIDAY,
      mealSlotId: LUNCH_ID,
    });

    expect(result.isError).toBeFalsy();
    expect(movePlannedMeal).toHaveBeenCalledWith(
      testUser.id,
      plan.id,
      new Date(Date.UTC(2026, 9, 16)),
      LUNCH_ID,
      TODAY,
    );
    expect(result.structuredContent).toEqual({
      today: TODAY,
      plannedMealId: plan.id,
      days: [dayNow(TOMORROW), dayNow(FRIDAY)],
    });
    expect(dayNow(TOMORROW).mealSlots[2].plannedMeals).toEqual([]);
    expect(dayNow(FRIDAY).mealSlots[1].plannedMeals).toHaveLength(1);
  });

  test("returns one day when it moves within a day", async () => {
    const plan = seed({ date: TODAY, mealSlotId: BREAKFAST_ID });

    const result = await call("move_planned_meal", {
      plannedMealId: plan.id,
      date: TODAY,
      mealSlotId: LUNCH_ID,
    });

    expect(result.structuredContent).toEqual({
      today: TODAY,
      plannedMealId: plan.id,
      days: [dayNow(TODAY)],
    });
  });

  test("lists the days in date order when it moves back towards today", async () => {
    const plan = seed({ date: FRIDAY });

    const result = await call("move_planned_meal", {
      plannedMealId: plan.id,
      date: TODAY,
      mealSlotId: LUNCH_ID,
    });

    expect(result.structuredContent?.days).toEqual([
      dayNow(TODAY),
      dayNow(FRIDAY),
    ]);
  });

  test("refuses to move a Planned meal off a day that has passed", async () => {
    const plan = seed({ date: YESTERDAY });

    const result = await call("move_planned_meal", {
      plannedMealId: plan.id,
      date: TOMORROW,
      mealSlotId: LUNCH_ID,
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain(YESTERDAY);
    expect(plan.date).toBe(YESTERDAY);
  });

  test("refuses to move a Planned meal into a day that has passed", async () => {
    const plan = seed({ date: TOMORROW });

    const result = await call("move_planned_meal", {
      plannedMealId: plan.id,
      date: YESTERDAY,
      mealSlotId: LUNCH_ID,
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain(YESTERDAY);
    expect(plan.date).toBe(TOMORROW);
  });

  test("treats another Owner's Planned meal as not found", async () => {
    const result = await call("move_planned_meal", {
      plannedMealId: OTHER_PLAN_ID,
      date: TOMORROW,
      mealSlotId: LUNCH_ID,
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("no Planned meal with that id");
    expect(textOf(result)).toContain("get_day");
    expect(movePlannedMeal).not.toHaveBeenCalled();
  });

  test("treats another Owner's Meal Slot as not found", async () => {
    const plan = seed({ date: TOMORROW });

    const result = await call("move_planned_meal", {
      plannedMealId: plan.id,
      date: TOMORROW,
      mealSlotId: OTHER_SLOT_ID,
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("no Meal Slot with that id");
    expect(plan.mealSlotId).toBe(BREAKFAST_ID);
  });

  test("unticks a meal moved off today, as the calendar does", async () => {
    const plan = seed({ date: TODAY, eaten: true });

    await call("move_planned_meal", {
      plannedMealId: plan.id,
      date: TOMORROW,
      mealSlotId: BREAKFAST_ID,
    });

    expect(plan.eaten).toBe(false);
  });
});

describe("remove_planned_meal", () => {
  test("removes a Planned meal and returns its day as it now stands", async () => {
    const kept = seed({ date: TOMORROW, mealSlotId: LUNCH_ID });
    const plan = seed({ date: TOMORROW, mealSlotId: DINNER_ID });

    const result = await call("remove_planned_meal", {
      plannedMealId: plan.id,
    });

    expect(result.isError).toBeFalsy();
    expect(removePlannedMeal).toHaveBeenCalledWith(testUser.id, plan.id, TODAY);
    expect(plans).toEqual([kept]);
    expect(result.structuredContent).toEqual({
      today: TODAY,
      day: dayNow(TOMORROW),
    });
  });

  test("removes one of today's meals, even a ticked one", async () => {
    const plan = seed({ date: TODAY, eaten: true });

    const result = await call("remove_planned_meal", {
      plannedMealId: plan.id,
    });

    expect(result.isError).toBeFalsy();
    expect(plans).toEqual([]);
  });

  test("refuses a Planned meal on a day that has passed", async () => {
    const plan = seed({ date: YESTERDAY });

    const result = await call("remove_planned_meal", {
      plannedMealId: plan.id,
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain(YESTERDAY);
    expect(plans).toEqual([plan]);
  });

  test("treats another Owner's Planned meal as not found", async () => {
    const result = await call("remove_planned_meal", {
      plannedMealId: OTHER_PLAN_ID,
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("no Planned meal with that id");
    expect(removePlannedMeal).not.toHaveBeenCalled();
  });

  test("reports a Planned meal removed meanwhile as not found", async () => {
    // Found on the first read, then gone by the write: removed in another tab.
    const plan = seed({ date: TOMORROW });
    vi.mocked(removePlannedMeal).mockRejectedValueOnce(
      new PlannedMealNotFoundError(plan.id),
    );

    const result = await call("remove_planned_meal", {
      plannedMealId: plan.id,
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("no Planned meal with that id");
  });
});

describe("set_eaten", () => {
  test("ticks one of today's Planned meals", async () => {
    const plan = seed({ date: TODAY, mealSlotId: LUNCH_ID });

    const result = await call("set_eaten", {
      plannedMealId: plan.id,
      eaten: true,
    });

    expect(result.isError).toBeFalsy();
    expect(setPlanMealEaten).toHaveBeenCalledWith(
      testUser.id,
      plan.id,
      true,
      TODAY,
    );
    expect(plan.eaten).toBe(true);
    expect(result.structuredContent).toEqual({
      today: TODAY,
      plannedMealId: plan.id,
      day: dayNow(TODAY),
    });
    expect(dayNow(TODAY).eaten.calories).toBeGreaterThan(0);
  });

  test("unticks one of today's Planned meals", async () => {
    const plan = seed({ date: TODAY, eaten: true });

    const result = await call("set_eaten", {
      plannedMealId: plan.id,
      eaten: false,
    });

    expect(result.isError).toBeFalsy();
    expect(plan.eaten).toBe(false);
  });

  test.each([
    ["a later day's", TOMORROW],
    ["a past day's", YESTERDAY],
  ])("refuses to tick %s Planned meal", async (_label, date) => {
    const plan = seed({ date });

    const result = await call("set_eaten", {
      plannedMealId: plan.id,
      eaten: true,
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain(date);
    expect(textOf(result)).toContain(TODAY);
    expect(plan.eaten).toBe(false);
  });

  test("treats another Owner's Planned meal as not found", async () => {
    const result = await call("set_eaten", {
      plannedMealId: OTHER_PLAN_ID,
      eaten: true,
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("no Planned meal with that id");
  });

  test("requires eaten to be a boolean", async () => {
    const plan = seed();

    const result = await call("set_eaten", {
      plannedMealId: plan.id,
      eaten: "yes",
    });

    expect(result.isError).toBe(true);
    expect(setPlanMealEaten).not.toHaveBeenCalled();
  });
});

describe("swapping by chat", () => {
  test("a remove followed by a plan_meal swaps today's lunch", async () => {
    // "I had pasta instead": the oatmeal planned for lunch goes, the pasta
    // takes its place and is ticked as eaten.
    const breakfast = seed({ date: TODAY, mealSlotId: BREAKFAST_ID });
    const lunch = seed({ date: TODAY, mealSlotId: LUNCH_ID });

    await call("remove_planned_meal", { plannedMealId: lunch.id });
    const planned = await call("plan_meal", {
      date: TODAY,
      mealSlotId: LUNCH_ID,
      mealId: PASTA_MEAL_ID,
    });
    const ticked = await call("set_eaten", {
      plannedMealId: planned.structuredContent?.plannedMealId,
      eaten: true,
    });

    const day = dayNow(TODAY);
    expect(ticked.structuredContent?.day).toEqual(day);
    expect(
      day.mealSlots.map((slot) =>
        slot.plannedMeals.map((meal) => [meal.name, meal.eaten]),
      ),
    ).toEqual([[["Oatmeal", false]], [["Pasta", true]], []]);
    expect(plans.map((plan) => plan.id)).toEqual([breakfast.id, planId(3)]);
  });
});

describe("unexpected failures", () => {
  test("are logged and reported without their details", async () => {
    const error = new Error("database down");
    vi.mocked(assignMeal).mockRejectedValueOnce(error);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await call("plan_meal", {
      date: TODAY,
      mealSlotId: LUNCH_ID,
      mealId: OATS_MEAL_ID,
    });

    expect(result.isError).toBe(true);
    expect(textOf(result)).not.toContain("database down");
    expect(textOf(result)).toContain("try again");
    expect(log).toHaveBeenCalledWith(expect.any(String), error);
  });
});
