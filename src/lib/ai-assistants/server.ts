import "server-only";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import { dbDateFromKey, todayKey } from "@/lib/calendar/week";
import { getGoals } from "@/lib/goals/repository";
import { buildIngredientName } from "@/lib/foodfacts/ingredient-name";
import { MAX_SEARCH_QUERY_LENGTH, searchFoods } from "@/lib/foodfacts/search";
import {
  filterIngredients,
  findSimilarIngredients,
} from "@/lib/ingredients/library";
import {
  createIngredient,
  listIngredients,
} from "@/lib/ingredients/repository";
import { ingredientSchema } from "@/lib/ingredients/schema";
import { UnknownIngredientError } from "@/lib/meals/errors";
import { filterMeals } from "@/lib/meals/library";
import { createMeal, listMeals } from "@/lib/meals/repository";
import { mealSchema } from "@/lib/meals/schema";
import { PlannedMealNotFoundError } from "@/lib/plan/errors";
import {
  assignMeal,
  getPlannedMeal,
  getPlansForRange,
  movePlannedMeal,
  removePlannedMeal,
  setPlanMealEaten,
} from "@/lib/plan/repository";
import packageJson from "../../../package.json";
import { toAssistantBudget } from "./budget";
import {
  missingMacros,
  OPEN_FOOD_FACTS_ATTRIBUTION,
  recallFood,
  rememberFoods,
  toAssistantFood,
} from "./foods";
import {
  describeIssues,
  toAssistantIngredient,
  toAssistantMeal,
} from "./library";
import {
  planChangeRefusal,
  planRangeDays,
  planRangeError,
  toAssistantDay,
} from "./plan";
import {
  type AssistantDay,
  createMealInputShape,
  createMealOutputShape,
  getBudgetOutputShape,
  getDayInputShape,
  getDayOutputShape,
  getPlanInputShape,
  getPlanOutputShape,
  listIngredientsInputShape,
  listIngredientsOutputShape,
  listMealsInputShape,
  listMealsOutputShape,
  MAX_PLAN_RANGE_DAYS,
  movePlannedMealInputShape,
  movePlannedMealOutputShape,
  planMealInputShape,
  planMealOutputShape,
  removePlannedMealInputShape,
  removePlannedMealOutputShape,
  saveIngredientInputShape,
  saveIngredientOutputShape,
  searchFoodsInputShape,
  searchFoodsOutputShape,
  setEatenInputShape,
  setEatenOutputShape,
} from "./schema";

/** What AI assistants are told about Nutria when they connect. */
const INSTRUCTIONS =
  "Nutria is the Owner's self-hosted nutrition planner. The Budget is their " +
  "daily calorie target and protein/carbs/fat split, divided into Meal " +
  "Slots that each take a share of the day. The Library holds their " +
  "Ingredients (macros per 100 g) and Meals (Ingredients with grams). The " +
  "plan places Meals in Meal Slots on dates as Planned meals; a Planned " +
  "meal counts as eaten only once the Owner ticks it. Today is the date on " +
  "Nutria's server, which every tool reports. Nutria recommends no targets: " +
  "report the Owner's own numbers, and suggest they set a Budget on the " +
  "Goals page when there is none. Before saving an Ingredient or creating " +
  "a Meal, check the Library for one that already fits; to save an " +
  "Ingredient you don't have, prefer accurate macros from search_foods " +
  "over guessed ones. Nothing an assistant does deletes from the Library. " +
  "The plan follows the same rules as Nutria's screens: Planned meals can " +
  "be added, moved and removed only for today or later, and only today's " +
  "can be ticked or unticked. There is no swap tool: to swap a Planned " +
  "meal, as when the Owner ate something else, call remove_planned_meal " +
  "and then plan_meal. Confirm with the Owner before removing a Planned " +
  "meal.";

/** What a plan tool says when the Owner has no Budget, so no Meal Slots. */
const NO_BUDGET_TEXT =
  "The Owner has not set a Budget yet, so there are no Meal Slots to plan " +
  "into. They can set one on Nutria's Goals page.";

/** The annotations every read tool carries: it changes nothing. */
const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

/**
 * The annotations of a tool that adds to the Owner's Library: it changes
 * Nutria, but only adds, so it destroys nothing, and calling it twice adds
 * twice.
 */
const ADDS_TO_LIBRARY = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
} as const;

/**
 * The annotations every plan-changing tool starts from: it writes only to
 * the Owner's own plan, in Nutria.
 */
const PLAN_WRITE = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: false,
} as const;

/** What a plan-changing tool says when it fails for a reason not its own. */
const UNEXPECTED_ERROR_TEXT =
  "Nutria could not finish this change just now. Check the plan with " +
  "get_day to see whether it was made before trying again.";

/** Products per `search_foods` page: enough to choose from, few enough to read. */
const FOOD_SEARCH_LIMIT = 10;

/**
 * A successful tool result: the structured output, with its JSON as the text
 * for clients that read only text.
 *
 * @param structuredContent The tool's output, matching its output schema.
 * @param text The text to send instead of the JSON, if any.
 * @returns The tool result.
 */
function ok(
  structuredContent: Record<string, unknown>,
  text: string = JSON.stringify(structuredContent),
): CallToolResult {
  return { content: [{ type: "text", text }], structuredContent };
}

/**
 * A tool error the AI assistant can act on, rather than a transport error.
 *
 * @param text What went wrong and what to ask for instead.
 * @returns The tool error result.
 */
function toolError(text: string): CallToolResult {
  return { content: [{ type: "text", text }], isError: true };
}

/**
 * Says which of a Meal's Ingredients aren't in the Owner's Library. Another
 * Owner's Ingredient reads the same as one that doesn't exist.
 *
 * @param ids The ids not found; empty when the repository refused one
 * without saying which.
 * @returns The tool error's text, with what to do instead.
 */
function ingredientsNotFound(ids: string[]): string {
  const which =
    ids.length === 0
      ? "one of its Ingredients was"
      : `${ids.map((id) => `Ingredient ${id}`).join(", ")} ${ids.length === 1 ? "was" : "were"}`;

  return (
    `The Meal wasn't created: ${which} not found in the Owner's Library. ` +
    "Use list_ingredients for the ids, or save_ingredient to add one."
  );
}

/**
 * Reads days of the Owner's plan as they stand now, for a plan-changing tool
 * to return after its change.
 *
 * @param ownerId The Owner.
 * @param dates The days to read, `YYYY-MM-DD`, in date order.
 * @param today The server's today, `YYYY-MM-DD`.
 * @returns The days in the order given, or `null` when the Owner has no
 * Budget, so no Meal Slots to shape them by.
 */
async function readDays(
  ownerId: string,
  dates: string[],
  today: string,
): Promise<AssistantDay[] | null> {
  const goals = await getGoals(ownerId);

  if (!goals) return null;

  const plans = await getPlansForRange(
    ownerId,
    dbDateFromKey(dates[0]),
    dbDateFromKey(dates[dates.length - 1]),
  );

  return dates.map((date) => toAssistantDay(goals, plans, date, today));
}

/**
 * Reads one day of the Owner's plan as it stands now.
 *
 * @param ownerId The Owner.
 * @param date The day, `YYYY-MM-DD`.
 * @param today The server's today, `YYYY-MM-DD`.
 * @returns The day, or `null` when the Owner has no Budget.
 */
async function readDay(
  ownerId: string,
  date: string,
  today: string,
): Promise<AssistantDay | null> {
  return (await readDays(ownerId, [date], today))?.[0] ?? null;
}

/**
 * Runs a plan change, turning a refusal by the plan's rules into a tool
 * error that says why, and any other failure into a tool error that reveals
 * nothing of it. The failure itself is logged for the self-hoster.
 *
 * @param today The server's today, `YYYY-MM-DD`, the day the rules use.
 * @param change The change, returning the tool's result.
 * @returns The change's result, or the tool error.
 */
async function changePlan(
  today: string,
  change: () => Promise<CallToolResult>,
): Promise<CallToolResult> {
  try {
    return await change();
  } catch (error) {
    const refusal = planChangeRefusal(error, today);

    if (refusal) return toolError(refusal);

    console.error("An AI assistant could not change the plan", error);

    return toolError(UNEXPECTED_ERROR_TEXT);
  }
}

/**
 * Builds the MCP server for one request, acting for one Owner. The endpoint
 * is stateless, so each request gets a fresh server; the Owner's id comes
 * from the request's access token and is closed over by every tool, which
 * scopes its reads and writes by it. No tool takes an Owner from its input.
 *
 * Read-only tools:
 * - `get_budget`: the Budget and Meal Slots, with each slot's targets;
 * - `get_day`: one day's Planned meals per Meal Slot, with what is left of
 *   the day's and each slot's budget, as the Today page computes it;
 * - `get_plan`: the same for every day of a range of up to
 *   {@link MAX_PLAN_RANGE_DAYS} days;
 * - `list_meals`: the Meals, with their Ingredients, grams and macros;
 * - `list_ingredients`: the Ingredients, with their macros per 100 g;
 * - `search_foods`: Open Food Facts, through the same search as the app,
 *   sharing its cache and the Owner's rate limit, with attribution.
 *
 * Tools that add to the Library, and never delete from it:
 * - `save_ingredient`: an Ingredient typed in, or a product `search_foods`
 *   returned, with the similar-named Ingredients already in the Library;
 * - `create_meal`: a Meal from Ingredients of the Library and grams.
 *
 * Plan-changing tools, each through the plan domain's guarded writes, so
 * under the same date rules as the screens; each returns the days it
 * changed as they now stand:
 * - `plan_meal`: plans a Meal into a Meal Slot on today or a later day;
 * - `move_planned_meal`: moves a Planned meal to another day or Meal Slot,
 *   both today or later;
 * - `remove_planned_meal`: removes a Planned meal of today or a later day,
 *   annotated as destructive so clients ask the Owner first;
 * - `set_eaten`: ticks or unticks one of today's Planned meals.
 *
 * A swap is a removal followed by a new Planned meal; there is no swap tool.
 *
 * Writes are validated with the same schemas as the app's forms.
 *
 * @param ownerId UUID of the Owner the access token was issued to.
 * @returns A server with every tool registered, not yet connected.
 */
export function createMcpServer(ownerId: string): McpServer {
  const server = new McpServer(
    { name: "nutria", title: "Nutria", version: packageJson.version },
    { instructions: INSTRUCTIONS },
  );

  server.registerTool(
    "get_budget",
    {
      title: "Get the Budget",
      description:
        "Returns the Owner's Budget: the daily calorie target, the " +
        "protein/carbs/fat split as percentages and grams, and the Meal " +
        "Slots in dining order with each one's share of the day and its " +
        "calorie and gram targets. `budget` is null until the Owner sets one.",
      outputSchema: getBudgetOutputShape,
      annotations: { title: "Get the Budget", ...READ_ONLY },
    },
    async () => {
      const goals = await getGoals(ownerId);
      const budget = goals ? toAssistantBudget(goals) : null;
      const text = budget
        ? JSON.stringify(budget)
        : "The Owner has not set a Budget yet. They can set one on Nutria's Goals page.";

      return {
        content: [{ type: "text", text }],
        structuredContent: { budget },
      };
    },
  );

  server.registerTool(
    "get_day",
    {
      title: "Get a day of the plan",
      description:
        "Returns one day of the Owner's plan: each Meal Slot in dining order " +
        "with its Planned meals, whether each was ticked as eaten, and its " +
        "macros. For the day and for each Meal Slot it gives the target, " +
        "what was eaten, what is still planned, and what remains, in whole " +
        "kcal and grams, and what remains two ways: `remainingAfterEaten` " +
        "takes off only the Planned meals ticked as eaten, as Nutria's " +
        "Today page counts what's left; `remainingAfterPlan` takes off " +
        "every Planned meal, eaten or not, so it is the room left for more " +
        "food. Both go negative once over. Leave out `date` for today on " +
        "Nutria's server, " +
        "which `today` reports. `day` is null until the Owner sets a Budget.",
      inputSchema: getDayInputShape,
      outputSchema: getDayOutputShape,
      annotations: { title: "Get a day of the plan", ...READ_ONLY },
    },
    async ({ date }) => {
      const today = todayKey();
      const day = date ?? today;
      const goals = await getGoals(ownerId);

      if (!goals) return ok({ today, day: null }, NO_BUDGET_TEXT);

      const plans = await getPlansForRange(
        ownerId,
        dbDateFromKey(day),
        dbDateFromKey(day),
      );

      return ok({ today, day: toAssistantDay(goals, plans, day, today) });
    },
  );

  server.registerTool(
    "get_plan",
    {
      title: "Get the plan for a range of days",
      description:
        "Returns the Owner's plan for every day from `from` to `to`, both " +
        `included, at most ${MAX_PLAN_RANGE_DAYS} days at a time. Each day ` +
        "has the same shape as `get_day`'s: its Meal Slots with their " +
        "Planned meals, eaten or not, and the day's and each slot's target, " +
        "eaten, still planned and both remaining figures. `today` is today on " +
        "Nutria's server. `days` is null until the Owner sets a Budget.",
      inputSchema: getPlanInputShape,
      outputSchema: getPlanOutputShape,
      annotations: { title: "Get the plan for a range of days", ...READ_ONLY },
    },
    async ({ from, to }) => {
      const rangeError = planRangeError(from, to);

      if (rangeError) return toolError(rangeError);

      const today = todayKey();
      const goals = await getGoals(ownerId);

      if (!goals) return ok({ today, days: null }, NO_BUDGET_TEXT);

      const plans = await getPlansForRange(
        ownerId,
        dbDateFromKey(from),
        dbDateFromKey(to),
      );

      return ok({
        today,
        days: planRangeDays(from, to).map((date) =>
          toAssistantDay(goals, plans, date, today),
        ),
      });
    },
  );

  server.registerTool(
    "list_meals",
    {
      title: "List the Meals",
      description:
        "Lists the Meals in the Owner's Library, newest first, each with its " +
        "total macros and its Ingredients with their grams and macros, to " +
        "one decimal. Pass `query` to keep only Meals whose name, or one of " +
        "whose Ingredients' names, contains it. Check here for an existing " +
        "Meal before suggesting a new one.",
      inputSchema: listMealsInputShape,
      outputSchema: listMealsOutputShape,
      annotations: { title: "List the Meals", ...READ_ONLY },
    },
    async ({ query }) => {
      const meals = filterMeals(await listMeals(ownerId), query ?? "").map(
        toAssistantMeal,
      );

      if (meals.length > 0) return ok({ meals });

      return ok(
        { meals },
        query?.trim()
          ? `No Meals in the Owner's Library match "${query}".`
          : "No Meals in the Owner's Library yet.",
      );
    },
  );

  server.registerTool(
    "list_ingredients",
    {
      title: "List the Ingredients",
      description:
        "Lists the Ingredients in the Owner's Library, newest first, each " +
        "with its calories, protein, carbohydrates and fat per 100 g. Pass " +
        "`query` to keep only Ingredients whose name contains it. Check here " +
        "for an existing Ingredient before suggesting a new one.",
      inputSchema: listIngredientsInputShape,
      outputSchema: listIngredientsOutputShape,
      annotations: { title: "List the Ingredients", ...READ_ONLY },
    },
    async ({ query }) => {
      const ingredients = filterIngredients(
        await listIngredients(ownerId),
        query ?? "",
      ).map(toAssistantIngredient);

      if (ingredients.length > 0) return ok({ ingredients });

      return ok(
        { ingredients },
        query?.trim()
          ? `No Ingredients in the Owner's Library match "${query}".`
          : "No Ingredients in the Owner's Library yet.",
      );
    },
  );

  server.registerTool(
    "search_foods",
    {
      title: "Search Open Food Facts",
      description:
        "Searches Open Food Facts, a crowd-sourced food database, for " +
        `products matching \`query\`, ${FOOD_SEARCH_LIMIT} at a time, with ` +
        "their calories, protein, carbohydrates and fat per 100 g; a figure " +
        "Open Food Facts lacks is null. Use it to find accurate macros for " +
        "an Ingredient that isn't in the Library yet, rather than guessing " +
        "them, then save one with save_ingredient and its " +
        "openFoodFactsCode. The data is contributed by volunteers and can " +
        "be wrong: show the Owner the figures before saving. Credit Open " +
        "Food Facts, as `attribution` says, wherever you show the results. " +
        "Searches share a per-Owner limit with the search in Nutria's app.",
      inputSchema: searchFoodsInputShape,
      outputSchema: searchFoodsOutputShape,
      annotations: {
        title: "Search Open Food Facts",
        ...READ_ONLY,
        openWorldHint: true,
      },
    },
    async ({ query, page = 1 }) => {
      const trimmed = query.trim();

      if (!trimmed) {
        return toolError("Say what to search for: the query is empty.");
      }

      if (trimmed.length > MAX_SEARCH_QUERY_LENGTH) {
        return toolError(
          `Keep the search to ${MAX_SEARCH_QUERY_LENGTH} characters or fewer.`,
        );
      }

      const outcome = await searchFoods(
        ownerId,
        trimmed,
        page,
        FOOD_SEARCH_LIMIT,
      );

      switch (outcome.kind) {
        case "rate-limited":
          return toolError(
            "Too many Open Food Facts searches for this Owner in the last " +
              `minute. Wait and try again in ${outcome.retryAfterSeconds} s.`,
          );
        case "unavailable":
          return toolError(
            "Open Food Facts is unavailable right now. Try again later.",
          );
        case "unreachable":
        case "unreadable":
          return toolError("Could not reach Open Food Facts. Try again.");
      }

      rememberFoods(ownerId, outcome.data.results);
      const results = outcome.data.results.map(toAssistantFood);
      const structured = {
        attribution: OPEN_FOOD_FACTS_ATTRIBUTION,
        results,
        page,
        pages: outcome.data.pages ?? null,
      };

      if (results.length > 0) return ok(structured);

      return ok(
        structured,
        `No Open Food Facts products match "${trimmed}". ` +
          OPEN_FOOD_FACTS_ATTRIBUTION.text,
      );
    },
  );

  server.registerTool(
    "save_ingredient",
    {
      title: "Save an Ingredient",
      description:
        "Saves an Ingredient to the Owner's Library. Check the Library " +
        "first with list_ingredients and reuse an Ingredient that is " +
        "already there. Either pass `openFoodFactsCode`, the code of a " +
        "product search_foods returned in the last hour, to save it with " +
        "Open Food Facts' macros (and optionally a `name`); a macro Open Food " +
        "Facts lacks is saved as 0, as in Nutria's app, and listed in " +
        "`savedAsZero`, so warn the Owner. Or type one in " +
        "with a `name` and all four macros per 100 g, for a food Open Food " +
        "Facts lacks. The same rules as Nutria's form apply. Nothing stops " +
        "a duplicate: the answer lists `similarIngredients` already in the " +
        "Library, so tell the Owner if one looks like the same food.",
      inputSchema: saveIngredientInputShape,
      outputSchema: saveIngredientOutputShape,
      annotations: { title: "Save an Ingredient", ...ADDS_TO_LIBRARY },
    },
    async ({ openFoodFactsCode, name, ...macros }) => {
      let candidate: Record<string, unknown> = { name, ...macros };
      let savedAsZero: string[] = [];
      let zeroNote = "";

      if (openFoodFactsCode !== undefined) {
        if (Object.values(macros).some((value) => value !== undefined)) {
          return toolError(
            "Pass either openFoodFactsCode, to use Open Food Facts' " +
              "macros, or the four macros typed in, not both.",
          );
        }

        const food = recallFood(ownerId, openFoodFactsCode);

        if (!food) {
          return toolError(
            `No product ${openFoodFactsCode} among those search_foods ` +
              "returned in the last hour. Find it with search_foods first, " +
              "then save it by its openFoodFactsCode.",
          );
        }

        // As the app's import does: a figure Open Food Facts lacks is saved
        // as 0, and the assistant is told which, so it can warn the Owner.
        savedAsZero = missingMacros(food);
        const fromOpenFoodFacts = food.macrosPer100g;

        if (savedAsZero.length > 0) {
          zeroNote =
            ` Open Food Facts has no ${savedAsZero.join(" or ")} for ` +
            `${food.productName}, so ${savedAsZero.length === 1 ? "it was" : "they were"} ` +
            "saved as 0. Tell the Owner, and suggest they correct it on " +
            "Nutria's Ingredients page or tell you the right figures.";
        }

        candidate = {
          name: name ?? buildIngredientName(food.productName, food.brand),
          caloriesPer100g: fromOpenFoodFacts.caloriesPer100g ?? 0,
          proteinPer100g: fromOpenFoodFacts.proteinPer100g ?? 0,
          carbsPer100g: fromOpenFoodFacts.carbsPer100g ?? 0,
          fatPer100g: fromOpenFoodFacts.fatPer100g ?? 0,
        };
      }

      const parsed = ingredientSchema.safeParse(candidate);

      if (!parsed.success) {
        return toolError(
          `The Ingredient wasn't saved: ${describeIssues(parsed.error.issues)}.`,
        );
      }

      try {
        const ingredient = await createIngredient(ownerId, parsed.data);
        const similar = findSimilarIngredients(
          ingredient.name,
          await listIngredients(ownerId),
          ingredient.id,
        );

        const structured = {
          ingredient: toAssistantIngredient(ingredient),
          similarIngredients: similar.map(toAssistantIngredient),
          savedAsZero,
        };

        return ok(structured, JSON.stringify(structured) + zeroNote);
      } catch (error) {
        console.error("Could not save an assistant's Ingredient", error);
        return toolError("The Ingredient couldn't be saved. Try again.");
      }
    },
  );

  server.registerTool(
    "create_meal",
    {
      title: "Create a Meal",
      description:
        "Creates a Meal in the Owner's Library from a `name` and its " +
        "Ingredients with grams. Check the Library first with list_meals " +
        "for a Meal that already fits, and with list_ingredients for the " +
        "Ingredients' ids; save a missing Ingredient with save_ingredient " +
        "first. The same rules as Nutria's form apply. The answer is the " +
        "Meal with its macros, computed from its Ingredients.",
      inputSchema: createMealInputShape,
      outputSchema: createMealOutputShape,
      annotations: { title: "Create a Meal", ...ADDS_TO_LIBRARY },
    },
    async ({ name, ingredients }) => {
      const owned = new Set(
        (await listIngredients(ownerId)).map((ingredient) => ingredient.id),
      );
      const unknown = [
        ...new Set(
          ingredients
            .map((item) => item.ingredientId)
            .filter((id) => !owned.has(id)),
        ),
      ];

      if (unknown.length > 0) return toolError(ingredientsNotFound(unknown));

      const parsed = mealSchema.safeParse({ name, items: ingredients });

      if (!parsed.success) {
        return toolError(
          `The Meal wasn't created: ${describeIssues(parsed.error.issues)}.`,
        );
      }

      try {
        return ok({
          meal: toAssistantMeal(await createMeal(ownerId, parsed.data)),
        });
      } catch (error) {
        if (error instanceof UnknownIngredientError) {
          return toolError(ingredientsNotFound([]));
        }

        console.error("Could not create an assistant's Meal", error);
        return toolError("The Meal couldn't be created. Try again.");
      }
    },
  );

  server.registerTool(
    "plan_meal",
    {
      title: "Plan a Meal",
      description:
        "Plans one of the Owner's Meals into a Meal Slot on a day, after any " +
        "Planned meals already there. The day must be today or later. Find " +
        "the `mealId` with list_meals and the `mealSlotId` with get_day or " +
        "get_plan. Planning the same Meal twice plans two copies. Returns " +
        "the new Planned meal's id and the day as it now stands.",
      inputSchema: planMealInputShape,
      outputSchema: planMealOutputShape,
      annotations: {
        title: "Plan a Meal",
        ...PLAN_WRITE,
        idempotentHint: false,
      },
    },
    async ({ date, mealSlotId, mealId }) => {
      const today = todayKey();

      return changePlan(today, async () => {
        const plannedMealId = await assignMeal(
          ownerId,
          dbDateFromKey(date),
          mealSlotId,
          mealId,
          today,
        );
        return ok({
          today,
          plannedMealId,
          day: await readDay(ownerId, date, today),
        });
      });
    },
  );

  server.registerTool(
    "move_planned_meal",
    {
      title: "Move a Planned meal",
      description:
        "Moves one of the Owner's Planned meals to another day, another " +
        "Meal Slot, or both, after any Planned meals already there. The day " +
        "it leaves and the day it lands on must both be today or later. A " +
        "Planned meal moved off today is unticked. Returns both days as " +
        "they now stand.",
      inputSchema: movePlannedMealInputShape,
      outputSchema: movePlannedMealOutputShape,
      annotations: {
        title: "Move a Planned meal",
        ...PLAN_WRITE,
        idempotentHint: true,
      },
    },
    async ({ plannedMealId, date, mealSlotId }) => {
      const today = todayKey();

      return changePlan(today, async () => {
        const plan = await getPlannedMeal(ownerId, plannedMealId);

        if (!plan) throw new PlannedMealNotFoundError(plannedMealId);

        const from = plan.date;
        await movePlannedMeal(
          ownerId,
          plannedMealId,
          dbDateFromKey(date),
          mealSlotId,
          today,
        );
        const dates = [...new Set([from, date])].sort();

        return ok({
          today,
          plannedMealId,
          days: await readDays(ownerId, dates, today),
        });
      });
    },
  );

  server.registerTool(
    "remove_planned_meal",
    {
      title: "Remove a Planned meal",
      description:
        "Removes one of the Owner's Planned meals from the plan, ticked or " +
        "not. Its day must be today or later. The Meal stays in the " +
        "Library. Ask the Owner before removing. To swap a Planned meal, " +
        "remove it and then plan the other Meal with plan_meal. Returns " +
        "the day as it now stands.",
      inputSchema: removePlannedMealInputShape,
      outputSchema: removePlannedMealOutputShape,
      annotations: {
        title: "Remove a Planned meal",
        ...PLAN_WRITE,
        destructiveHint: true,
        idempotentHint: true,
      },
    },
    async ({ plannedMealId }) => {
      const today = todayKey();

      return changePlan(today, async () => {
        const plan = await getPlannedMeal(ownerId, plannedMealId);

        if (!plan) throw new PlannedMealNotFoundError(plannedMealId);

        await removePlannedMeal(ownerId, plannedMealId, today);
        return ok({ today, day: await readDay(ownerId, plan.date, today) });
      });
    },
  );

  server.registerTool(
    "set_eaten",
    {
      title: "Tick or untick a Planned meal",
      description:
        "Ticks one of today's Planned meals as eaten, or unticks it. Only " +
        "ticked Planned meals count against the Budget as eaten. Only " +
        "today's Planned meals can be ticked or unticked: plan or move one " +
        "onto today first if the Owner ate it today. Returns today as it " +
        "now stands.",
      inputSchema: setEatenInputShape,
      outputSchema: setEatenOutputShape,
      annotations: {
        title: "Tick or untick a Planned meal",
        ...PLAN_WRITE,
        idempotentHint: true,
      },
    },
    async ({ plannedMealId, eaten }) => {
      const today = todayKey();

      return changePlan(today, async () => {
        await setPlanMealEaten(ownerId, plannedMealId, eaten, today);
        return ok({
          today,
          plannedMealId,
          day: await readDay(ownerId, today, today),
        });
      });
    },
  );

  return server;
}
