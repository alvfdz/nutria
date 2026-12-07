import type { MacroBudget } from "@/lib/goals/budget";
import type { MealTotals } from "@/lib/meals/macros";
import { sumTotals } from "./rollup";
import type { DayColumn, PlannedMealView, SlotView } from "./types";

/** Where a day stands: what has been eaten and what the plan still holds. */
export type DaySummary = {
  /** The sum of every ticked meal. */
  eaten: MealTotals;
  /** The sum of every planned meal not ticked yet. */
  stillPlanned: MealTotals;
  /** The daily kcal target; zero when the day has no budget. */
  targetCalories: number;
  /** Target minus eaten kcal, rounded; negative once over budget. */
  caloriesLeft: number;
};

/** Where one Meal Slot of a day stands, by the same rule as the day. */
export type SlotSummary = {
  /** The sum of the slot's ticked meals. */
  eaten: MealTotals;
  /** The sum of the slot's planned meals not ticked yet. */
  stillPlanned: MealTotals;
  /** The slot's targets minus what was eaten, unrounded; negative once over. */
  left: MealTotals;
};

/** How much of the budget bar each zone fills, as percentages of its width. */
export type BudgetBarGeometry = {
  /** Width of the solid eaten zone. */
  eatenPercent: number;
  /** Width of the faint still-planned zone. */
  plannedPercent: number;
};

/**
 * Sums planned meals into those ticked as eaten and those not ticked yet.
 *
 * @param meals The meals to sum.
 * @returns The eaten and still-planned totals; zeroes for no meals.
 */
function splitByTick(
  meals: Pick<PlannedMealView, "eaten" | "totals">[],
): Pick<DaySummary, "eaten" | "stillPlanned"> {
  return {
    eaten: sumTotals(
      meals.filter((meal) => meal.eaten).map((meal) => meal.totals),
    ),
    stillPlanned: sumTotals(
      meals.filter((meal) => !meal.eaten).map((meal) => meal.totals),
    ),
  };
}

/**
 * What is left of a budget once the eaten meals are taken off it, macro by
 * macro. Only eaten meals count: a planned meal hasn't been eaten yet.
 *
 * @param target The day's or slot's targets; `null` counts as zero targets.
 * @param eaten What the ticked meals delivered.
 * @returns Each target minus what was eaten, unrounded; negative once over.
 */
export function budgetLeft(
  target: MacroBudget | null,
  eaten: MealTotals,
): MealTotals {
  return {
    calories: (target?.calories ?? 0) - eaten.calories,
    protein: (target?.proteinGrams ?? 0) - eaten.protein,
    carbs: (target?.carbsGrams ?? 0) - eaten.carbs,
    fat: (target?.fatGrams ?? 0) - eaten.fat,
  };
}

/**
 * Sums a day into eaten and still-planned meals. Only ticked meals reduce what
 * is left: a planned meal hasn't been eaten yet.
 *
 * @param day The day to summarize.
 * @returns The day's {@link DaySummary}.
 */
export function summarizeDay(day: DayColumn): DaySummary {
  const { eaten, stillPlanned } = splitByTick(
    day.slots.flatMap((slot) => slot.meals),
  );

  return {
    eaten,
    stillPlanned,
    targetCalories: day.budget?.calories ?? 0,
    caloriesLeft: Math.round(budgetLeft(day.budget, eaten).calories),
  };
}

/**
 * Sums one Meal Slot of a day the way {@link summarizeDay} sums the whole day:
 * only its ticked meals are taken off its targets.
 *
 * @param slot The slot to summarize, with its targets and planned meals.
 * @returns The slot's {@link SlotSummary}.
 */
export function summarizeSlot(slot: SlotView): SlotSummary {
  const { eaten, stillPlanned } = splitByTick(slot.meals);

  return { eaten, stillPlanned, left: budgetLeft(slot.target, eaten) };
}

/**
 * The geometry of the three-zone budget bar. The track is scaled to the larger
 * of the target and everything on the day, so an overshoot fills the whole bar
 * and the zones keep their proportions. A zero scale draws no fill.
 *
 * @param eaten Kcal eaten.
 * @param stillPlanned Kcal still planned.
 * @param target The daily kcal target.
 * @returns The width of the eaten and still-planned zones.
 */
export function budgetBarGeometry(
  eaten: number,
  stillPlanned: number,
  target: number,
): BudgetBarGeometry {
  const scale = Math.max(target, eaten + stillPlanned);

  if (scale <= 0) return { eatenPercent: 0, plannedPercent: 0 };

  return {
    eatenPercent: (eaten / scale) * 100,
    plannedPercent: (stillPlanned / scale) * 100,
  };
}

/**
 * Returns a copy of a day with one meal's tick changed, so a tick can show
 * before the server has confirmed it.
 *
 * @param day The day to copy.
 * @param planMealId The plan row to change.
 * @param eaten The row's new state.
 * @returns The new day; an unknown id leaves every meal as it was.
 */
export function withMealEaten(
  day: DayColumn,
  planMealId: string,
  eaten: boolean,
): DayColumn {
  return {
    ...day,
    slots: day.slots.map((slot) => ({
      ...slot,
      meals: slot.meals.map((meal) =>
        meal.id === planMealId ? { ...meal, eaten } : meal,
      ),
    })),
  };
}
