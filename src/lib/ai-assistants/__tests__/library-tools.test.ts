import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { GET as searchRoute } from "@/app/api/foodfacts/search/route";
import {
  OPEN_FOOD_FACTS_ATTRIBUTION,
  toAssistantFood,
} from "@/lib/ai-assistants/foods";
import {
  toAssistantIngredient,
  toAssistantMeal,
} from "@/lib/ai-assistants/library";
import { createMcpServer } from "@/lib/ai-assistants/server";
import { getCurrentUser } from "@/lib/auth/session";
import { mapProduct } from "@/lib/foodfacts/mapping";
import {
  createIngredient,
  listIngredients,
} from "@/lib/ingredients/repository";
import type { Ingredient } from "@/lib/ingredients/types";
import { UnknownIngredientError } from "@/lib/meals/errors";
import { createMeal } from "@/lib/meals/repository";
import type { NewMeal } from "@/lib/meals/types";
import { makeIngredient, makeMeal, makeUser, testUser } from "@test/factories";

vi.mock("@/lib/ingredients/repository", () => ({
  listIngredients: vi.fn(),
  createIngredient: vi.fn(),
}));
vi.mock("@/lib/meals/repository", () => ({
  listMeals: vi.fn(),
  createMeal: vi.fn(),
}));
vi.mock("@/lib/goals/repository", () => ({ getGoals: vi.fn() }));
vi.mock("@/lib/plan/repository", () => ({ getPlansForRange: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({
  requireUser: vi.fn(),
  getCurrentUser: vi.fn(),
}));

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

/** Ids of the test Owner's Ingredients: the meal schema wants UUIDs. */
const OATS_ID = "6f1c3c9e-1b1a-4c11-9a43-0d1e1d1e0001";
const MILK_ID = "6f1c3c9e-1b1a-4c11-9a43-0d1e1d1e0002";
/** An Ingredient that belongs to another Owner. */
const THEIRS_ID = "6f1c3c9e-1b1a-4c11-9a43-0d1e1d1e0009";

const oats = makeIngredient({ id: OATS_ID, name: "Rolled oats" });
const milk = makeIngredient({ id: MILK_ID, name: "Whole milk" });

/** An Open Food Facts product with every macro. */
const skyr = {
  code: "3017620422003",
  product_name: "Skyr nature",
  brands: ["Siggi's"],
  nutriments: {
    "energy-kcal_100g": 63,
    proteins_100g: 11,
    carbohydrates_100g: 3.9,
    fat_100g: 0.2,
  },
};

/** An Open Food Facts product without calories or fat. */
const mystery = {
  code: "0000000000017",
  product_name: "Mystery bar",
  nutriments: { proteins_100g: 20, carbohydrates_100g: 40 },
};

/** An Open Food Facts product whose calories are past any real food's. */
const impossible = {
  code: "0000000000024",
  product_name: "Typo flakes",
  nutriments: {
    "energy-kcal_100g": 3700,
    proteins_100g: 10,
    carbohydrates_100g: 70,
    fat_100g: 5,
  },
};

/**
 * Makes the stubbed Open Food Facts search answer with some products.
 *
 * @param hits The raw products.
 */
function upstreamReturns(...hits: unknown[]) {
  mockFetch.mockResolvedValue({
    ok: true,
    status: 200,
    headers: new Headers(),
    text: async () =>
      JSON.stringify({ hits, count: hits.length, page: 1, page_count: 1 }),
  });
}

/**
 * Stubs the Ingredient reads the way the repository scopes them: only the
 * test Owner has Ingredients.
 *
 * @param ingredients The test Owner's Ingredients, newest first.
 */
function stubLibrary(ingredients: Ingredient[]) {
  vi.mocked(listIngredients).mockImplementation(async (userId) =>
    userId === testUser.id ? ingredients : [],
  );
}

/** Echoes a created Ingredient back the way the repository stores it. */
function stubCreateIngredient() {
  vi.mocked(createIngredient).mockImplementation(async (_userId, input) =>
    makeIngredient({ id: "new-ingredient", ...input }),
  );
}

/** Echoes a created Meal back with the test Owner's Ingredients embedded. */
function stubCreateMeal() {
  vi.mocked(createMeal).mockImplementation(async (_userId, input: NewMeal) =>
    makeMeal({
      id: "new-meal",
      name: input.name,
      items: input.items.map((item, index) => ({
        id: `item-${index}`,
        sortOrder: index,
        ...item,
        ingredient: [oats, milk].find(({ id }) => id === item.ingredientId)!,
      })),
    }),
  );
}

type ToolResult = {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
};

let client: Client;

/**
 * Connects an in-memory MCP client to a server acting for `ownerId`.
 *
 * @param ownerId The Owner the server acts for.
 */
async function connect(ownerId: string = testUser.id) {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await createMcpServer(ownerId).connect(serverTransport);
  client = new Client({ name: "test-client", version: "1.0.0" });
  await client.connect(clientTransport);
}

/**
 * Calls a tool and returns its result, typed loosely for assertions.
 *
 * @param name The tool.
 * @param args Its arguments.
 */
async function call(name: string, args: Record<string, unknown> = {}) {
  return client.callTool({ name, arguments: args }) as Promise<ToolResult>;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockFetch.mockReset();
  stubLibrary([oats, milk]);
  stubCreateIngredient();
  stubCreateMeal();
});

afterEach(async () => {
  await client?.close();
});

describe("annotations", () => {
  test("offers search_foods as read-only, reaching outside Nutria", async () => {
    await connect();

    const { tools } = await client.listTools();
    const tool = tools.find(({ name }) => name === "search_foods");

    expect(tool?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: true,
    });
  });

  test.each(["save_ingredient", "create_meal"])(
    "offers %s as a write tool that deletes nothing",
    async (name) => {
      await connect();

      const { tools } = await client.listTools();
      const tool = tools.find((candidate) => candidate.name === name);

      expect(tool?.annotations).toMatchObject({
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      });
      expect(tool?.description).toMatch(/check the Library first/i);
    },
  );

  test("offers no tool that deletes Ingredients or Meals", async () => {
    await connect();

    const { tools } = await client.listTools();

    // remove_planned_meal takes a Planned meal off the plan; its Meal stays
    // in the Library. Any other tool that deletes or removes is a new one.
    expect(
      tools
        .filter(({ name }) => /delete|remove/.test(name))
        .map(({ name }) => name),
    ).toEqual(["remove_planned_meal"]);
  });
});

describe("search_foods", () => {
  test("returns the products with Open Food Facts' attribution", async () => {
    upstreamReturns(skyr);
    await connect(makeUser({ id: "searcher" }).id);

    const result = await call("search_foods", { query: "skyr" });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      attribution: OPEN_FOOD_FACTS_ATTRIBUTION,
      results: [toAssistantFood(mapProduct(skyr)!)],
      page: 1,
      pages: 1,
    });
    expect(result.content[0].text).toContain("Open Food Facts");
  });

  test("shapes a product with its name, macros and page", () => {
    expect(toAssistantFood(mapProduct(skyr)!)).toEqual({
      openFoodFactsCode: "3017620422003",
      productName: "Skyr nature",
      brand: "Siggi's",
      ingredientName: "Skyr nature (Siggi's)",
      caloriesPer100g: 63,
      proteinPer100g: 11,
      carbsPer100g: 3.9,
      fatPer100g: 0.2,
      url: "https://world.openfoodfacts.org/product/3017620422003",
    });
    expect(toAssistantFood(mapProduct(mystery)!)).toMatchObject({
      brand: null,
      caloriesPer100g: null,
      fatPer100g: null,
    });
  });

  test("asks for the page it was given, ten products at a time", async () => {
    upstreamReturns(skyr);
    await connect(makeUser({ id: "pager" }).id);

    await call("search_foods", { query: "yogurt", page: 3 });

    const url = new URL(mockFetch.mock.calls[0][0]);
    expect(url.searchParams.get("q")).toBe("yogurt");
    expect(url.searchParams.get("page")).toBe("3");
    expect(url.searchParams.get("page_size")).toBe("10");
  });

  test("reports an unknown page count as null", async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers(),
      text: async () => JSON.stringify({ hits: [skyr] }),
    });
    await connect(makeUser({ id: "uncounted" }).id);

    const result = await call("search_foods", { query: "uncounted" });

    expect(result.structuredContent).toMatchObject({ page: 1, pages: null });
  });

  test("says so when nothing matches, still with the attribution", async () => {
    upstreamReturns();
    await connect(makeUser({ id: "empty" }).id);

    const result = await call("search_foods", { query: "zzzz" });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ results: [] });
    expect(result.content[0].text).toContain(
      'No Open Food Facts products match "zzzz"',
    );
    expect(result.content[0].text).toContain("Open Food Facts");
  });

  test.each([
    ["", "Say what to search for"],
    ["   ", "Say what to search for"],
    ["x".repeat(201), "200 characters or fewer"],
  ])("refuses the query %j with a plain message", async (query, message) => {
    await connect();

    const result = await call("search_foods", { query });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain(message);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  test("shares the Owner's rate limit with the search in the app", async () => {
    upstreamReturns(skyr);
    const owner = makeUser({ id: "busy" });
    vi.mocked(getCurrentUser).mockResolvedValue(owner);
    for (let index = 0; index < 30; index++) {
      const response = await searchRoute(
        new NextRequest(
          `http://localhost/api/foodfacts/search?q=busy-${index}`,
        ),
      );
      expect(response.status).toBe(200);
    }
    await connect(owner.id);

    const result = await call("search_foods", { query: "one more" });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/Too many .* try again in \d+ s/);
    expect(mockFetch).toHaveBeenCalledTimes(30);
  });

  test("throttles each Owner on their own", async () => {
    upstreamReturns(skyr);
    await connect(makeUser({ id: "greedy" }).id);
    for (let index = 0; index < 31; index++) {
      await call("search_foods", { query: `greedy-${index}` });
    }
    await client.close();
    await connect(makeUser({ id: "patient" }).id);

    const result = await call("search_foods", { query: "patient" });

    expect(result.isError).toBeFalsy();
  });

  test("shares the app's cache, so a repeated search costs nothing", async () => {
    upstreamReturns(skyr);
    await connect(makeUser({ id: "cached" }).id);

    await call("search_foods", { query: "cached skyr" });
    await call("search_foods", { query: "cached skyr" });

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  test("says when Open Food Facts is unavailable", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 503,
      headers: new Headers(),
    });
    await connect(makeUser({ id: "unlucky" }).id);

    const result = await call("search_foods", { query: "down" });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("unavailable right now");
  });

  test("says when Open Food Facts can't be reached", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockFetch.mockRejectedValue(new Error("offline"));
    await connect(makeUser({ id: "offline" }).id);

    const result = await call("search_foods", { query: "unreachable" });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Could not reach Open Food Facts");
  });

  test("fails when Open Food Facts' answer can't be understood", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockFetch.mockResolvedValue({ ok: true, text: async () => "<html>" });
    await connect(makeUser({ id: "unreadable" }).id);

    const result = await call("search_foods", { query: "unreadable" });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Could not reach Open Food Facts");
  });
});

describe("save_ingredient", () => {
  const typedIn = {
    name: "Homemade granola",
    caloriesPer100g: 450,
    proteinPer100g: 10,
    carbsPer100g: 60,
    fatPer100g: 18,
  };

  test("saves an Ingredient typed in, for the Owner", async () => {
    await connect();

    const result = await call("save_ingredient", typedIn);

    expect(result.isError).toBeFalsy();
    expect(createIngredient).toHaveBeenCalledWith(testUser.id, typedIn);
    expect(result.structuredContent).toEqual({
      ingredient: toAssistantIngredient(
        makeIngredient({ id: "new-ingredient", ...typedIn }),
      ),
      similarIngredients: [],
      savedAsZero: [],
    });
  });

  test("trims the name as the form does", async () => {
    await connect();

    await call("save_ingredient", { ...typedIn, name: "  Granola  " });

    expect(createIngredient).toHaveBeenCalledWith(
      testUser.id,
      expect.objectContaining({ name: "Granola" }),
    );
  });

  test("returns Ingredients with a similar name, and still saves a duplicate", async () => {
    const saved = makeIngredient({ id: "new-ingredient", name: "Rolled oats" });
    stubLibrary([saved, oats, milk]);
    await connect();

    const result = await call("save_ingredient", {
      ...typedIn,
      name: "Rolled oats",
    });

    expect(result.isError).toBeFalsy();
    expect(createIngredient).toHaveBeenCalledTimes(1);
    expect(result.structuredContent?.similarIngredients).toEqual([
      toAssistantIngredient(oats),
    ]);
  });

  test.each([
    [{ ...typedIn, name: "" }, "Name is required"],
    [{ ...typedIn, name: "x".repeat(81) }, "under 80 characters"],
    [{ ...typedIn, caloriesPer100g: -1 }, "Calories cannot be negative"],
    [{ ...typedIn, fatPer100g: 101 }, "Fat cannot be more than 100 per 100 g"],
    [{ name: "Granola", caloriesPer100g: 450 }, "Protein is required"],
  ])("refuses %j with a plain message", async (args, message) => {
    await connect();

    const result = await call("save_ingredient", args);

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("The Ingredient wasn't saved");
    expect(result.content[0].text).toContain(message);
    expect(createIngredient).not.toHaveBeenCalled();
  });

  test("saves a product search_foods returned, with Open Food Facts' macros", async () => {
    upstreamReturns(skyr);
    await connect();
    await call("search_foods", { query: "skyr for saving" });

    const result = await call("save_ingredient", {
      openFoodFactsCode: skyr.code,
    });

    expect(result.isError).toBeFalsy();
    expect(createIngredient).toHaveBeenCalledWith(testUser.id, {
      name: "Skyr nature (Siggi's)",
      caloriesPer100g: 63,
      proteinPer100g: 11,
      carbsPer100g: 3.9,
      fatPer100g: 0.2,
    });
  });

  test("names a saved product as asked", async () => {
    upstreamReturns(skyr);
    await connect();
    await call("search_foods", { query: "skyr to rename" });

    await call("save_ingredient", {
      openFoodFactsCode: skyr.code,
      name: "Skyr",
    });

    expect(createIngredient).toHaveBeenCalledWith(
      testUser.id,
      expect.objectContaining({ name: "Skyr", caloriesPer100g: 63 }),
    );
  });

  test("refuses a product only another Owner's assistant was shown", async () => {
    const theirs = { ...skyr, code: "5000000000031" };
    upstreamReturns(theirs);
    await connect(makeUser({ id: "someone-else" }).id);
    await call("search_foods", { query: "skyr for someone else" });
    await client.close();
    await connect();

    const result = await call("save_ingredient", {
      openFoodFactsCode: theirs.code,
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Find it with search_foods first");
    expect(createIngredient).not.toHaveBeenCalled();
  });

  test("refuses a product code together with macros", async () => {
    await connect();

    const result = await call("save_ingredient", {
      openFoodFactsCode: skyr.code,
      caloriesPer100g: 100,
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("not both");
  });

  test("saves 0 for a macro Open Food Facts lacks, as the app does, and says so", async () => {
    upstreamReturns(mystery);
    await connect();
    await call("search_foods", { query: "mystery" });

    const result = await call("save_ingredient", {
      openFoodFactsCode: mystery.code,
    });

    expect(result.isError).toBeFalsy();
    expect(createIngredient).toHaveBeenCalledWith(testUser.id, {
      name: "Mystery bar",
      caloriesPer100g: 0,
      proteinPer100g: 20,
      carbsPer100g: 40,
      fatPer100g: 0,
    });
    expect(result.structuredContent?.savedAsZero).toEqual(["calories", "fat"]);
    expect(result.content[0].text).toContain(
      "Open Food Facts has no calories or fat for Mystery bar, so they were saved as 0",
    );
  });

  test("says a single missing macro was saved as 0", async () => {
    const noFat = {
      ...skyr,
      code: "5000000000048",
      nutriments: { ...skyr.nutriments, fat_100g: undefined },
    };
    upstreamReturns(noFat);
    await connect();
    await call("search_foods", { query: "skyr without fat" });

    const result = await call("save_ingredient", {
      openFoodFactsCode: noFat.code,
    });

    expect(result.structuredContent?.savedAsZero).toEqual(["fat"]);
    expect(result.content[0].text).toContain("so it was saved as 0");
  });

  test("saves a product with no macros at all as 0s, as the app does", async () => {
    const bare = { code: "5000000000055", product_name: "Bare product" };
    upstreamReturns(bare);
    await connect();
    await call("search_foods", { query: "bare product" });

    const result = await call("save_ingredient", {
      openFoodFactsCode: bare.code,
    });

    expect(createIngredient).toHaveBeenCalledWith(testUser.id, {
      name: "Bare product",
      caloriesPer100g: 0,
      proteinPer100g: 0,
      carbsPer100g: 0,
      fatPer100g: 0,
    });
    expect(result.structuredContent?.savedAsZero).toEqual([
      "calories",
      "protein",
      "carbohydrates",
      "fat",
    ]);
  });

  test("holds a product to the same bounds as one typed in", async () => {
    upstreamReturns(impossible);
    await connect();
    await call("search_foods", { query: "typo" });

    const result = await call("save_ingredient", {
      openFoodFactsCode: impossible.code,
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain(
      "Calories cannot be more than 900 per 100 g",
    );
  });

  test("says plainly when the save fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(createIngredient).mockRejectedValue(new Error("db down"));
    await connect();

    const result = await call("save_ingredient", typedIn);

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(
      "The Ingredient couldn't be saved. Try again.",
    );
  });
});

describe("create_meal", () => {
  const breakfast = {
    name: "Porridge",
    ingredients: [
      { ingredientId: OATS_ID, grams: 60 },
      { ingredientId: MILK_ID, grams: 250 },
    ],
  };

  test("creates the Meal for the Owner and returns its macros", async () => {
    await connect();

    const result = await call("create_meal", breakfast);

    expect(result.isError).toBeFalsy();
    expect(createMeal).toHaveBeenCalledWith(testUser.id, {
      name: "Porridge",
      items: breakfast.ingredients,
    });
    const meal = await vi.mocked(createMeal).mock.results[0].value;
    expect(result.structuredContent).toEqual({ meal: toAssistantMeal(meal) });
  });

  test("calls another Owner's Ingredient not found, and creates nothing", async () => {
    await connect();

    const result = await call("create_meal", {
      name: "Stolen",
      ingredients: [
        { ingredientId: OATS_ID, grams: 60 },
        { ingredientId: THEIRS_ID, grams: 10 },
      ],
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain(
      `Ingredient ${THEIRS_ID} was not found`,
    );
    expect(createMeal).not.toHaveBeenCalled();
  });

  test("reads the Library of the Owner it acts for", async () => {
    await connect(makeUser({ id: "user-2" }).id);

    const result = await call("create_meal", breakfast);

    expect(listIngredients).toHaveBeenCalledWith("user-2");
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("were not found");
  });

  test("calls an id that isn't one not found", async () => {
    await connect();

    const result = await call("create_meal", {
      name: "Oats",
      ingredients: [{ ingredientId: "oats", grams: 60 }],
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Ingredient oats was not found");
  });

  test.each([
    [{ ...breakfast, name: " " }, "Name is required"],
    [{ ...breakfast, name: "x".repeat(81) }, "under 80 characters"],
    [{ ...breakfast, ingredients: [] }, "Add at least one ingredient"],
    [
      { ...breakfast, ingredients: [{ ingredientId: OATS_ID, grams: 0 }] },
      "Ingredient 1: Grams must be greater than 0",
    ],
    [
      {
        ...breakfast,
        ingredients: [
          { ingredientId: OATS_ID, grams: 60 },
          { ingredientId: MILK_ID, grams: 5001 },
        ],
      },
      "Ingredient 2: Grams cannot be more than 5000",
    ],
  ])("refuses %j with a plain message", async (args, message) => {
    await connect();

    const result = await call("create_meal", args);

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("The Meal wasn't created");
    expect(result.content[0].text).toContain(message);
    expect(createMeal).not.toHaveBeenCalled();
  });

  test("calls an Ingredient deleted meanwhile not found", async () => {
    vi.mocked(createMeal).mockRejectedValue(new UnknownIngredientError());
    await connect();

    const result = await call("create_meal", breakfast);

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("not found");
  });

  test("says plainly when the save fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(createMeal).mockRejectedValue(new Error("db down"));
    await connect();

    const result = await call("create_meal", breakfast);

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(
      "The Meal couldn't be created. Try again.",
    );
  });
});
