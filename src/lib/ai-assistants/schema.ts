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
