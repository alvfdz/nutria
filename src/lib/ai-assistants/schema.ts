import { z } from "zod";

import { isDateKey } from "@/lib/calendar/week";

/** A target in kcal or grams, as `get_budget` reports it: a whole number. */
const target = z.number().int().nonnegative();

/** A share of the day, 0–100. */
const share = z.number().min(0).max(100);

/** One Meal Slot in `get_budget`'s output. */
export const assistantMealSlotSchema = z.object({
  name: z.string().describe("Display name, e.g. Lunch"),
  percent: share.describe("Share of the daily Budget, 0–100"),
  calories: target.describe("The slot's calorie target, in kcal"),
  proteinGrams: target.describe("The slot's protein target, in g"),
  carbsGrams: target.describe("The slot's carbohydrate target, in g"),
  fatGrams: target.describe("The slot's fat target, in g"),
});

/** The Budget in `get_budget`'s output. */
export const assistantBudgetSchema = z.object({
  calories: target.describe("Daily calorie target, in kcal"),
  proteinPct: share.describe("Share of the day's calories from protein"),
  carbsPct: share.describe("Share of the day's calories from carbohydrates"),
  fatPct: share.describe("Share of the day's calories from fat"),
  proteinGrams: target.describe("Daily protein target, in g"),
  carbsGrams: target.describe("Daily carbohydrate target, in g"),
  fatGrams: target.describe("Daily fat target, in g"),
  mealSlots: z
    .array(assistantMealSlotSchema)
    .describe("The day's Meal Slots, in dining order"),
});

/**
 * `get_budget`'s structured output. `budget` is `null` until the Owner has
 * set one on the Goals page.
 */
export const getBudgetOutputShape = {
  budget: assistantBudgetSchema
    .nullable()
    .describe("The Owner's Budget, or null when none is set yet"),
};

/** One Meal Slot as `get_budget` reports it. */
export type AssistantMealSlot = z.infer<typeof assistantMealSlotSchema>;

/** The Owner's Budget as `get_budget` reports it. */
export type AssistantBudget = z.infer<typeof assistantBudgetSchema>;

/**
 * The longest range `get_plan` reads in one call, in days: a month, so an
 * AI assistant can review a week or plan a month, and a runaway range is
 * refused rather than read.
 */
export const MAX_PLAN_RANGE_DAYS = 31;

/** The longest search `list_meals` and `list_ingredients` accept. */
const MAX_QUERY_LENGTH = 80;

/** A calendar day as the tools take and return it. */
const dateKey = z.string().refine(isDateKey, {
  error: "Use a real calendar date written YYYY-MM-DD",
});

/**
 * An amount in a day's or Meal Slot's budget figures: whole kcal or grams,
 * as the Today page shows them. Negative for what is left once over.
 */
const wholeAmount = z.number().int();

/** A macro amount of a Meal or Ingredient, to one decimal place. */
const macroAmount = z.number().nonnegative();

/**
 * The four budget figures, in whole kcal and grams.
 *
 * @param what What the figures measure, for each field's description.
 * @returns The schema for one set of figures.
 */
function budgetFigures(what: string) {
  return z
    .object({
      calories: wholeAmount.describe(`${what}, in kcal`),
      proteinGrams: wholeAmount.describe(`${what}, protein in g`),
      carbsGrams: wholeAmount.describe(`${what}, carbohydrates in g`),
      fatGrams: wholeAmount.describe(`${what}, fat in g`),
    })
    .describe(what);
}

/** A Meal's or Meal item's macros, to one decimal place. */
const mealMacros = {
  calories: macroAmount.describe("Energy, in kcal"),
  proteinGrams: macroAmount.describe("Protein, in g"),
  carbsGrams: macroAmount.describe("Carbohydrates, in g"),
  fatGrams: macroAmount.describe("Fat, in g"),
};

/** One Planned meal in `get_day`'s and `get_plan`'s output. */
export const assistantPlannedMealSchema = z.object({
  plannedMealId: z.string().describe("Id of the Planned meal"),
  mealId: z.string().describe("Id of the Meal in the Library"),
  name: z.string().describe("The Meal's name"),
  eaten: z.boolean().describe("Whether the Owner ticked it as eaten"),
  ...mealMacros,
});

/** One Meal Slot of a day in `get_day`'s and `get_plan`'s output. */
export const assistantDaySlotSchema = z.object({
  mealSlotId: z.string().describe("Id of the Meal Slot"),
  name: z.string().describe("Display name, e.g. Lunch"),
  target: budgetFigures("The Meal Slot's share of the Budget"),
  eaten: budgetFigures("What the slot's eaten Planned meals delivered"),
  stillPlanned: budgetFigures("What the slot's uneaten Planned meals hold"),
  remainingAfterEaten: budgetFigures(
    "The slot's target minus its eaten Planned meals; negative once over",
  ),
  remainingAfterPlan: budgetFigures(
    "The slot's target minus all its Planned meals, eaten or not: the room left for more; negative once over",
  ),
  plannedMeals: z
    .array(assistantPlannedMealSchema)
    .describe("The slot's Planned meals, in the order they were added"),
});

/** One day of the plan in `get_day`'s and `get_plan`'s output. */
export const assistantDaySchema = z.object({
  date: dateKey.describe("The day, YYYY-MM-DD"),
  isToday: z.boolean().describe("Whether the day is today on the server"),
  target: budgetFigures("The day's Budget"),
  eaten: budgetFigures("What the day's eaten Planned meals delivered"),
  stillPlanned: budgetFigures("What the day's uneaten Planned meals hold"),
  remainingAfterEaten: budgetFigures(
    "The day's Budget minus its eaten Planned meals, as the Today page's kcal left; negative once over",
  ),
  remainingAfterPlan: budgetFigures(
    "The day's Budget minus all its Planned meals, eaten or not: the room left for more; negative once over",
  ),
  mealSlots: z
    .array(assistantDaySlotSchema)
    .describe("The day's Meal Slots, in dining order"),
});

/** The server's date, which every tool counts as today. */
const today = dateKey.describe(
  "Today on Nutria's server, YYYY-MM-DD; the Owner's today",
);

/** `get_day`'s input. */
export const getDayInputShape = {
  date: dateKey
    .optional()
    .describe("The day to read, YYYY-MM-DD; today when left out"),
};

/**
 * `get_day`'s structured output. `day` is `null` until the Owner sets a
 * Budget: without Meal Slots nothing can be planned.
 */
export const getDayOutputShape = {
  today,
  day: assistantDaySchema
    .nullable()
    .describe("The day, or null when the Owner has no Budget yet"),
};

/** `get_plan`'s input. */
export const getPlanInputShape = {
  from: dateKey.describe("First day to read, YYYY-MM-DD, inclusive"),
  to: dateKey.describe(
    `Last day to read, YYYY-MM-DD, inclusive; at most ${MAX_PLAN_RANGE_DAYS} days from the first`,
  ),
};

/**
 * `get_plan`'s structured output. `days` is `null` until the Owner sets a
 * Budget.
 */
export const getPlanOutputShape = {
  today,
  days: z
    .array(assistantDaySchema)
    .nullable()
    .describe(
      "Every day of the range in order, or null when the Owner has no Budget yet",
    ),
};

/**
 * An id a plan-changing tool takes. Nutria's ids are UUIDs, so anything else
 * is refused as invalid input before it reaches the plan.
 *
 * @param what The id's field name, for the error message.
 * @returns The schema for the id.
 */
function uuidOf(what: string) {
  return z.uuid({ error: `Use a ${what} as Nutria's tools return it` });
}

/** The id of a Planned meal, as `get_day` and `get_plan` return it. */
const plannedMealId = uuidOf("plannedMealId").describe(
  "Id of the Planned meal, as get_day and get_plan return it",
);

/** The id of a Meal Slot, as `get_day` and `get_plan` return it. */
const mealSlotId = uuidOf("mealSlotId").describe(
  "Id of the Meal Slot, as get_day and get_plan return it",
);

/** A day a plan-changing tool returns, as it stands after the change. */
const changedDay = assistantDaySchema
  .nullable()
  .describe(
    "The day as it stands after the change, as get_day returns it; null when the Owner has no Budget",
  );

/** `plan_meal`'s input. */
export const planMealInputShape = {
  date: dateKey.describe("The day to plan on, YYYY-MM-DD; today or later"),
  mealSlotId,
  mealId: uuidOf("mealId").describe(
    "Id of the Meal to plan, as list_meals returns it",
  ),
};

/** `plan_meal`'s structured output. */
export const planMealOutputShape = {
  today,
  plannedMealId: z.string().describe("Id of the new Planned meal"),
  day: changedDay,
};

/** `move_planned_meal`'s input. */
export const movePlannedMealInputShape = {
  plannedMealId,
  date: dateKey.describe("The day to move it to, YYYY-MM-DD; today or later"),
  mealSlotId: mealSlotId.describe(
    "Id of the Meal Slot to move it into, as get_day and get_plan return it; its current one to change only the day",
  ),
};

/** `move_planned_meal`'s structured output. */
export const movePlannedMealOutputShape = {
  today,
  plannedMealId: z.string().describe("Id of the moved Planned meal, unchanged"),
  days: z
    .array(assistantDaySchema)
    .nullable()
    .describe(
      "The day it left and the day it landed on, in date order, as they stand after the move; one day when both are the same; null when the Owner has no Budget",
    ),
};

/** `remove_planned_meal`'s input. */
export const removePlannedMealInputShape = { plannedMealId };

/** `remove_planned_meal`'s structured output. */
export const removePlannedMealOutputShape = { today, day: changedDay };

/** `set_eaten`'s input. */
export const setEatenInputShape = {
  plannedMealId,
  eaten: z.boolean().describe("true to tick it as eaten, false to untick it"),
};

/** `set_eaten`'s structured output. */
export const setEatenOutputShape = {
  today,
  plannedMealId: z.string().describe("Id of the Planned meal, unchanged"),
  day: changedDay,
};

/** The optional search `list_meals` and `list_ingredients` take. */
const query = z
  .string()
  .max(MAX_QUERY_LENGTH)
  .optional()
  .describe("Keep only names containing this text, ignoring case and accents");

/** One Ingredient in `list_ingredients`' output. */
export const assistantIngredientSchema = z.object({
  ingredientId: z.string().describe("Id of the Ingredient"),
  name: z.string().describe("The Ingredient's name"),
  caloriesPer100g: macroAmount.describe("Energy per 100 g, in kcal"),
  proteinPer100g: macroAmount.describe("Protein per 100 g, in g"),
  carbsPer100g: macroAmount.describe("Carbohydrates per 100 g, in g"),
  fatPer100g: macroAmount.describe("Fat per 100 g, in g"),
});

/** One Ingredient of a Meal in `list_meals`' output. */
export const assistantMealItemSchema = z.object({
  ingredientId: z.string().describe("Id of the Ingredient"),
  name: z.string().describe("The Ingredient's name"),
  grams: macroAmount.describe("How much of it the Meal uses, in g"),
  ...mealMacros,
});

/** One Meal in `list_meals`' output. */
export const assistantMealSchema = z.object({
  mealId: z.string().describe("Id of the Meal"),
  name: z.string().describe("The Meal's name"),
  ...mealMacros,
  ingredients: z
    .array(assistantMealItemSchema)
    .describe("The Meal's Ingredients, in the order the Meal lists them"),
});

/** `list_meals`' input. */
export const listMealsInputShape = {
  query: query.describe(
    "Keep only Meals whose name, or one of whose Ingredients' names, contains this text, ignoring case and accents",
  ),
};

/** `list_meals`' structured output. */
export const listMealsOutputShape = {
  meals: z
    .array(assistantMealSchema)
    .describe("The matching Meals, newest first"),
};

/** `list_ingredients`' input. */
export const listIngredientsInputShape = { query };

/** `list_ingredients`' structured output. */
export const listIngredientsOutputShape = {
  ingredients: z
    .array(assistantIngredientSchema)
    .describe("The matching Ingredients, newest first"),
};

/** One Planned meal as `get_day` and `get_plan` report it. */
export type AssistantPlannedMeal = z.infer<typeof assistantPlannedMealSchema>;

/** One Meal Slot of a day as `get_day` and `get_plan` report it. */
export type AssistantDaySlot = z.infer<typeof assistantDaySlotSchema>;

/** One day of the plan as `get_day` and `get_plan` report it. */
export type AssistantDay = z.infer<typeof assistantDaySchema>;

/** One Meal as `list_meals` reports it. */
export type AssistantMeal = z.infer<typeof assistantMealSchema>;

/** One Ingredient as `list_ingredients` reports it. */
export type AssistantIngredient = z.infer<typeof assistantIngredientSchema>;

/** A per-100 g figure Open Food Facts may not have: `null` when missing. */
const foodMacro = (what: string) =>
  z
    .number()
    .nullable()
    .describe(`${what} per 100 g; null when Open Food Facts has none`);

/** The credit `search_foods` answers carry for Open Food Facts' data. */
export const foodAttributionSchema = z.object({
  source: z.string().describe("Who the data comes from"),
  url: z.string().describe("The source's address"),
  license: z.string().describe("The licenses the data is under"),
  termsUrl: z.string().describe("The source's terms of use"),
  text: z
    .string()
    .describe("The credit to give wherever these results are shown"),
});

/** One Open Food Facts product in `search_foods`' output. */
export const assistantFoodSchema = z.object({
  openFoodFactsCode: z
    .string()
    .describe("The product's code; pass it to save_ingredient to save it"),
  productName: z.string().describe("The product's name on Open Food Facts"),
  brand: z.string().nullable().describe("Its brands, or null"),
  ingredientName: z
    .string()
    .describe("The name save_ingredient gives it unless told otherwise"),
  caloriesPer100g: foodMacro("Energy, in kcal,"),
  proteinPer100g: foodMacro("Protein, in g,"),
  carbsPer100g: foodMacro("Carbohydrates, in g,"),
  fatPer100g: foodMacro("Fat, in g,"),
  url: z.string().describe("The product's page on Open Food Facts"),
});

/** `search_foods`' input. */
export const searchFoodsInputShape = {
  query: z
    .string()
    .describe(
      "What to search for, e.g. a food or product name; at most 200 characters",
    ),
  page: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe("Result page, from 1; the first when left out"),
};

/** `search_foods`' structured output. */
export const searchFoodsOutputShape = {
  attribution: foodAttributionSchema,
  results: z
    .array(assistantFoodSchema)
    .describe("The matching products, most relevant first"),
  page: z.number().int().describe("The page returned, from 1"),
  pages: z
    .number()
    .int()
    .nullable()
    .describe("How many pages there are, or null when unknown"),
};

/**
 * A per-100 g figure `save_ingredient` takes. Bounds are checked by the
 * handler, which answers with a plain message, so only the type is here.
 */
const ingredientMacro = (what: string, max: number) =>
  z.number().optional().describe(`${what} per 100 g, from 0 to ${max}`);

/** `save_ingredient`'s input. */
export const saveIngredientInputShape = {
  openFoodFactsCode: z
    .string()
    .optional()
    .describe(
      "To save a product search_foods returned: its code. Its macros come from Open Food Facts, 0 for any it lacks; leave the four macros out",
    ),
  name: z
    .string()
    .optional()
    .describe(
      "The Ingredient's name, at most 80 characters. Required when typing an Ingredient in; for a product, its ingredientName when left out",
    ),
  caloriesPer100g: ingredientMacro("Energy, in kcal,", 900),
  proteinPer100g: ingredientMacro("Protein, in g,", 100),
  carbsPer100g: ingredientMacro("Carbohydrates, in g,", 100),
  fatPer100g: ingredientMacro("Fat, in g,", 100),
};

/** `save_ingredient`'s structured output. */
export const saveIngredientOutputShape = {
  ingredient: assistantIngredientSchema.describe("The saved Ingredient"),
  similarIngredients: z
    .array(assistantIngredientSchema)
    .describe(
      "Other Ingredients in the Library with a similar name, at most five, closest first: possible duplicates",
    ),
  savedAsZero: z
    .array(z.string())
    .describe(
      "The macros Open Food Facts had none for, saved as 0, e.g. calories or fat: warn the Owner. Empty for an Ingredient typed in",
    ),
};

/** `create_meal`'s input. */
export const createMealInputShape = {
  name: z.string().describe("The Meal's name, at most 80 characters"),
  ingredients: z
    .array(
      z.object({
        ingredientId: z
          .string()
          .describe("Id of an Ingredient in the Owner's Library"),
        grams: z
          .number()
          .describe(
            "How much of it the Meal uses, in g, above 0 and up to 5000",
          ),
      }),
    )
    .describe("The Meal's Ingredients, in order; at least one"),
};

/** `create_meal`'s structured output. */
export const createMealOutputShape = {
  meal: assistantMealSchema.describe("The created Meal, with its macros"),
};

/** The credit for Open Food Facts' data, as `search_foods` gives it. */
export type FoodAttribution = z.infer<typeof foodAttributionSchema>;

/** One Open Food Facts product as `search_foods` reports it. */
export type AssistantFood = z.infer<typeof assistantFoodSchema>;
