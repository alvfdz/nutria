import { z } from "zod";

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
