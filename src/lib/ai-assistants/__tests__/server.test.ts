import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { toAssistantBudget } from "@/lib/ai-assistants/budget";
import {
  toAssistantIngredient,
  toAssistantMeal,
} from "@/lib/ai-assistants/library";
import { toAssistantDay } from "@/lib/ai-assistants/plan";
import { createMcpServer } from "@/lib/ai-assistants/server";
import { dbDateFromKey, keyFromDbDate } from "@/lib/calendar/week";
import { getGoals } from "@/lib/goals/repository";
import { listIngredients } from "@/lib/ingredients/repository";
import { listMeals } from "@/lib/meals/repository";
import { getPlansForRange } from "@/lib/plan/repository";
import type { PlannedMeal } from "@/lib/plan/types";
import {
  makeGoals,
  makeIngredient,
  makeMeal,
  makePlannedMeal,
  makeUser,
  testUser,
} from "@test/factories";

vi.mock("@/lib/goals/repository", () => ({ getGoals: vi.fn() }));
vi.mock("@/lib/plan/repository", () => ({ getPlansForRange: vi.fn() }));
vi.mock("@/lib/meals/repository", () => ({ listMeals: vi.fn() }));
vi.mock("@/lib/ingredients/repository", () => ({ listIngredients: vi.fn() }));
vi.mock("@/lib/calendar/week", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/calendar/week")>()),
  todayKey: () => TODAY,
}));

/** The server's today in every test. */
const TODAY = "2026-10-13";

/** Another Owner, whose data must never reach the test Owner's assistant. */
const otherUser = makeUser({ id: "user-2" });

/** The four read tools this suite covers beside `get_budget`. */
const READ_TOOLS = ["get_day", "get_plan", "list_meals", "list_ingredients"];

/**
 * Stubs the plan repository the way its query scopes: only the test Owner's
 * Planned meals, and only those inside the asked range.
 *
 * @param plans The test Owner's Planned meals.
 */
function stubPlans(plans: PlannedMeal[]) {
  vi.mocked(getPlansForRange).mockImplementation(async (userId, start, end) =>
    userId === testUser.id
      ? plans.filter(
          (plan) =>
            plan.date >= keyFromDbDate(start) &&
            plan.date <= keyFromDbDate(end),
        )
      : [],
  );
}

/**
 * Stubs the goals repository: every Owner has the same Budget, so a scoping
 * test reaches the plan read rather than stopping at a missing Budget.
 */
function stubGoals() {
  vi.mocked(getGoals).mockResolvedValue(makeGoals());
}

/**
 * Every Planned meal id across some days of the plan.
 *
 * @param days Days as `get_day` and `get_plan` return them.
 */
function plannedMealIds(days: ReturnType<typeof toAssistantDay>[]) {
  return days.flatMap((day) =>
    day.mealSlots.flatMap((slot) =>
      slot.plannedMeals.map((meal) => meal.plannedMealId),
    ),
  );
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

let client: Client;

/**
 * Connects an in-memory MCP client to a server acting for `ownerId`.
 *
 * @param ownerId The Owner the server acts for.
 */
async function connect(ownerId: string) {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await createMcpServer(ownerId).connect(serverTransport);
  client = new Client({ name: "test-client", version: "1.0.0" });
  await client.connect(clientTransport);
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(async () => {
  await client?.close();
});

describe("createMcpServer", () => {
  test("introduces itself as Nutria, with instructions", async () => {
    await connect(testUser.id);

    expect(client.getServerVersion()?.name).toBe("nutria");
    expect(client.getInstructions()).toContain("Budget");
  });

  test("offers get_budget as a read-only tool that needs no input", async () => {
    await connect(testUser.id);

    const { tools } = await client.listTools();
    const tool = tools.find((candidate) => candidate.name === "get_budget");

    expect(tool?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(tool?.inputSchema.properties ?? {}).toEqual({});
    expect(tool?.outputSchema?.properties).toHaveProperty("budget");
  });

  test.each(READ_TOOLS)("offers %s as a read-only tool", async (name) => {
    await connect(testUser.id);

    const { tools } = await client.listTools();
    const tool = tools.find((candidate) => candidate.name === name);

    expect(tool?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(tool?.description).toBeTruthy();
    expect(tool?.outputSchema).toBeDefined();
  });
});

describe("get_budget", () => {
  test("returns the Owner's Budget and Meal Slots", async () => {
    const goals = makeGoals();
    vi.mocked(getGoals).mockResolvedValue(goals);
    await connect(testUser.id);

    const result = await client.callTool({ name: "get_budget" });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      budget: toAssistantBudget(goals),
    });
    expect(result.content).toEqual([
      { type: "text", text: JSON.stringify(toAssistantBudget(goals)) },
    ]);
  });

  test("reads only the Owner the server acts for", async () => {
    vi.mocked(getGoals).mockResolvedValue(makeGoals());
    const other = makeUser({ id: "user-2" });
    await connect(other.id);

    await client.callTool({ name: "get_budget" });

    expect(getGoals).toHaveBeenCalledTimes(1);
    expect(getGoals).toHaveBeenCalledWith("user-2");
  });

  test("ignores an Owner passed as an argument", async () => {
    vi.mocked(getGoals).mockResolvedValue(null);
    await connect(testUser.id);

    await client.callTool({
      name: "get_budget",
      arguments: { ownerId: "user-2" },
    });

    expect(getGoals).toHaveBeenCalledWith(testUser.id);
  });

  test("tells an Owner with no Budget yet where to set one", async () => {
    vi.mocked(getGoals).mockResolvedValue(null);
    await connect(testUser.id);

    const result = await client.callTool({ name: "get_budget" });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ budget: null });
    expect(result.content).toEqual([
      {
        type: "text",
        text: expect.stringContaining("Goals page"),
      },
    ]);
  });
});

describe("get_day", () => {
  const breakfast = makePlannedMeal({
    id: "plan-1",
    meal: makeMeal({ id: "meal-1", name: "Porridge" }),
    eaten: true,
  });
  const lunch = makePlannedMeal({
    id: "plan-2",
    mealSlotId: "meal-slot-2",
    meal: makeMeal({ id: "meal-2", name: "Salad" }),
  });

  test("returns today's Planned meals, eaten or not, with what is left", async () => {
    stubGoals();
    stubPlans([breakfast, lunch]);
    await connect(testUser.id);

    const result = await call("get_day");

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      today: TODAY,
      day: toAssistantDay(makeGoals(), [breakfast, lunch], TODAY, TODAY),
    });
    expect(getPlansForRange).toHaveBeenCalledWith(
      testUser.id,
      dbDateFromKey(TODAY),
      dbDateFromKey(TODAY),
    );
    expect(result.content[0].text).toBe(
      JSON.stringify(result.structuredContent),
    );
  });

  test("reads the day it is asked for", async () => {
    const tomorrow = makePlannedMeal({ id: "plan-3", date: "2026-10-14" });
    stubGoals();
    stubPlans([breakfast, tomorrow]);
    await connect(testUser.id);

    const result = await call("get_day", { date: "2026-10-14" });
    const day = result.structuredContent?.day as ReturnType<
      typeof toAssistantDay
    >;

    expect(day.date).toBe("2026-10-14");
    expect(day.isToday).toBe(false);
    expect(
      day.mealSlots.flatMap((slot) =>
        slot.plannedMeals.map((meal) => meal.plannedMealId),
      ),
    ).toEqual(["plan-3"]);
  });

  test("returns every Meal Slot with its whole budget left on an empty day", async () => {
    stubGoals();
    stubPlans([]);
    await connect(testUser.id);

    const result = await call("get_day");
    const day = result.structuredContent?.day as ReturnType<
      typeof toAssistantDay
    >;

    expect(day.mealSlots).toHaveLength(3);
    expect(day.mealSlots.every((slot) => slot.plannedMeals.length === 0)).toBe(
      true,
    );
    expect(day.remainingAfterEaten).toEqual(day.target);
    expect(day.remainingAfterPlan).toEqual(day.target);
  });

  test("never shows another Owner's plan", async () => {
    stubGoals();
    stubPlans([breakfast, lunch]);
    await connect(otherUser.id);

    const result = await call("get_day");
    const day = result.structuredContent?.day as ReturnType<
      typeof toAssistantDay
    >;

    expect(getGoals).toHaveBeenCalledWith(otherUser.id);
    expect(getPlansForRange).toHaveBeenCalledWith(
      otherUser.id,
      dbDateFromKey(TODAY),
      dbDateFromKey(TODAY),
    );
    expect(plannedMealIds([day])).toEqual([]);
    expect(day.eaten.calories).toBe(0);
  });

  test("tells an Owner with no Budget yet where to set one", async () => {
    vi.mocked(getGoals).mockResolvedValue(null);
    stubPlans([]);
    await connect(testUser.id);

    const result = await call("get_day");

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ today: TODAY, day: null });
    expect(result.content[0].text).toContain("Goals page");
  });

  test("refuses a date that isn't a real day", async () => {
    await connect(testUser.id);

    const result = await call("get_day", { date: "2026-02-31" });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("YYYY-MM-DD");
    expect(getGoals).not.toHaveBeenCalled();
  });
});

describe("get_plan", () => {
  const monday = makePlannedMeal({ id: "plan-1", date: "2026-10-12" });
  const wednesday = makePlannedMeal({
    id: "plan-2",
    date: "2026-10-14",
    eaten: false,
  });

  test("returns every day of the range with its Planned meals", async () => {
    stubGoals();
    stubPlans([monday, wednesday]);
    await connect(testUser.id);

    const result = await call("get_plan", {
      from: "2026-10-12",
      to: "2026-10-14",
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      today: TODAY,
      days: ["2026-10-12", "2026-10-13", "2026-10-14"].map((date) =>
        toAssistantDay(makeGoals(), [monday, wednesday], date, TODAY),
      ),
    });
    expect(getPlansForRange).toHaveBeenCalledTimes(1);
    expect(getPlansForRange).toHaveBeenCalledWith(
      testUser.id,
      dbDateFromKey("2026-10-12"),
      dbDateFromKey("2026-10-14"),
    );
  });

  test("returns empty days when nothing is planned", async () => {
    stubGoals();
    stubPlans([]);
    await connect(testUser.id);

    const result = await call("get_plan", {
      from: "2026-10-20",
      to: "2026-10-21",
    });
    const days = result.structuredContent?.days as ReturnType<
      typeof toAssistantDay
    >[];

    expect(days.map((day) => day.date)).toEqual(["2026-10-20", "2026-10-21"]);
    expect(
      days.flatMap((day) => day.mealSlots.flatMap((slot) => slot.plannedMeals)),
    ).toEqual([]);
  });

  test("never shows another Owner's plan", async () => {
    stubGoals();
    stubPlans([monday, wednesday]);
    await connect(otherUser.id);

    const result = await call("get_plan", {
      from: "2026-10-12",
      to: "2026-10-14",
    });
    const days = result.structuredContent?.days as ReturnType<
      typeof toAssistantDay
    >[];

    expect(getPlansForRange).toHaveBeenCalledWith(
      otherUser.id,
      dbDateFromKey("2026-10-12"),
      dbDateFromKey("2026-10-14"),
    );
    expect(days).toHaveLength(3);
    expect(plannedMealIds(days)).toEqual([]);
  });

  test("tells an Owner with no Budget yet where to set one", async () => {
    vi.mocked(getGoals).mockResolvedValue(null);
    stubPlans([]);
    await connect(testUser.id);

    const result = await call("get_plan", { from: TODAY, to: TODAY });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ today: TODAY, days: null });
    expect(result.content[0].text).toContain("Goals page");
  });

  test("refuses a range that ends before it starts", async () => {
    await connect(testUser.id);

    const result = await call("get_plan", {
      from: "2026-10-14",
      to: "2026-10-12",
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("before it starts");
    expect(getPlansForRange).not.toHaveBeenCalled();
  });

  test("refuses a range longer than a month", async () => {
    await connect(testUser.id);

    const result = await call("get_plan", {
      from: "2026-01-01",
      to: "2026-12-31",
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("at most 31");
    expect(getPlansForRange).not.toHaveBeenCalled();
  });

  test.each([
    ["no end", { from: TODAY }, "to"],
    ["no start", { to: TODAY }, "from"],
  ])("refuses a range with %s", async (_, args, missing) => {
    await connect(testUser.id);

    const result = await call("get_plan", args);

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain(missing);
    expect(getPlansForRange).not.toHaveBeenCalled();
  });
});

describe("list_meals", () => {
  const porridge = makeMeal({ id: "meal-1", name: "Porridge" });
  const salad = makeMeal({
    id: "meal-2",
    name: "Crème salad",
    items: [
      {
        ...makeMeal().items[0],
        ingredient: makeIngredient({ name: "Lettuce" }),
      },
    ],
  });

  beforeEach(() => {
    vi.mocked(listMeals).mockImplementation(async (userId) =>
      userId === testUser.id ? [porridge, salad] : [],
    );
  });

  test("returns the Meals with their Ingredients, grams and macros", async () => {
    await connect(testUser.id);

    const result = await call("list_meals");

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      meals: [toAssistantMeal(porridge), toAssistantMeal(salad)],
    });
    expect(listMeals).toHaveBeenCalledWith(testUser.id);
  });

  test("keeps the Meals whose name matches, ignoring case and accents", async () => {
    await connect(testUser.id);

    const result = await call("list_meals", { query: "CREME" });

    expect(result.structuredContent).toEqual({
      meals: [toAssistantMeal(salad)],
    });
  });

  test("keeps the Meals using a matching Ingredient", async () => {
    await connect(testUser.id);

    const result = await call("list_meals", { query: "lettuce" });

    expect(result.structuredContent).toEqual({
      meals: [toAssistantMeal(salad)],
    });
  });

  test("says so when no Meal matches", async () => {
    await connect(testUser.id);

    const result = await call("list_meals", { query: "pizza" });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ meals: [] });
    expect(result.content[0].text).toContain("No Meals");
  });

  test("says so when the Library has no Meals", async () => {
    vi.mocked(listMeals).mockResolvedValue([]);
    await connect(testUser.id);

    const result = await call("list_meals");

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ meals: [] });
    expect(result.content[0].text).toContain("No Meals");
  });

  test("never shows another Owner's Meals", async () => {
    await connect(otherUser.id);

    const result = await call("list_meals");

    expect(listMeals).toHaveBeenCalledWith(otherUser.id);
    expect(result.structuredContent).toEqual({ meals: [] });
  });
});

describe("list_ingredients", () => {
  const oats = makeIngredient({ id: "ingredient-1", name: "Oats" });
  const jalapeno = makeIngredient({ id: "ingredient-2", name: "Jalapeño" });

  beforeEach(() => {
    vi.mocked(listIngredients).mockImplementation(async (userId) =>
      userId === testUser.id ? [oats, jalapeno] : [],
    );
  });

  test("returns the Ingredients with their macros per 100 g", async () => {
    await connect(testUser.id);

    const result = await call("list_ingredients");

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      ingredients: [
        toAssistantIngredient(oats),
        toAssistantIngredient(jalapeno),
      ],
    });
    expect(listIngredients).toHaveBeenCalledWith(testUser.id);
  });

  test("keeps the Ingredients whose name matches, ignoring case and accents", async () => {
    await connect(testUser.id);

    const result = await call("list_ingredients", { query: "jalapeno" });

    expect(result.structuredContent).toEqual({
      ingredients: [toAssistantIngredient(jalapeno)],
    });
  });

  test("says so when no Ingredient matches", async () => {
    await connect(testUser.id);

    const result = await call("list_ingredients", { query: "tofu" });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ ingredients: [] });
    expect(result.content[0].text).toContain("No Ingredients");
  });

  test("says so when the Library has no Ingredients", async () => {
    vi.mocked(listIngredients).mockResolvedValue([]);
    await connect(testUser.id);

    const result = await call("list_ingredients");

    expect(result.structuredContent).toEqual({ ingredients: [] });
    expect(result.content[0].text).toContain("No Ingredients");
  });

  test("never shows another Owner's Ingredients", async () => {
    await connect(otherUser.id);

    const result = await call("list_ingredients");

    expect(listIngredients).toHaveBeenCalledWith(otherUser.id);
    expect(result.structuredContent).toEqual({ ingredients: [] });
  });

  test("refuses an overlong search", async () => {
    await connect(testUser.id);

    const result = await call("list_ingredients", { query: "x".repeat(81) });

    expect(result.isError).toBe(true);
    expect(listIngredients).not.toHaveBeenCalled();
  });
});
