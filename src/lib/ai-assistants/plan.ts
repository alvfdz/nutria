import { addDays, dbDateFromKey } from "@/lib/calendar/week";
import type { MacroBudget } from "@/lib/goals/budget";
import type { Goals } from "@/lib/goals/types";
import type { MealTotals } from "@/lib/meals/macros";
import { budgetLeft, summarizeDay, summarizeSlot } from "@/lib/plan/today";
import type { PlannedMeal } from "@/lib/plan/types";
import { buildDay } from "@/lib/plan/views";
import { roundMacro } from "./library";
import {
  MAX_PLAN_RANGE_DAYS,
  type AssistantBudgetFigures,
  type AssistantDay,
} from "./schema";

/** Milliseconds in a calendar day, for counting the days of a range. */
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Rounds totals to the whole kcal and grams the Today page shows.
 *
 * @param totals Macro totals, as the plan domain sums them.
 * @returns The same figures, whole.
 */
function wholeTotals(totals: MealTotals): AssistantBudgetFigures {
  return {
    calories: Math.round(totals.calories),
    proteinGrams: Math.round(totals.protein),
    carbsGrams: Math.round(totals.carbs),
    fatGrams: Math.round(totals.fat),
  };
}

/**
 * Rounds a budget to the whole kcal and grams the Today and Goals pages show.
 *
 * @param budget A day's or Meal Slot's targets.
 * @returns The same targets, whole.
 */
function wholeBudget(budget: MacroBudget): AssistantBudgetFigures {
  return {
    calories: Math.round(budget.calories),
    proteinGrams: Math.round(budget.proteinGrams),
    carbsGrams: Math.round(budget.carbsGrams),
    fatGrams: Math.round(budget.fatGrams),
  };
}

/**
 * Shapes one day of the Owner's plan as `get_day` and `get_plan` return it:
 * every Meal Slot with its Planned meals, and what is left of the day's and
 * each slot's budget. The figures come from the same plan-domain code as the
 * Today page (`buildDay`, then `summarizeDay` and `summarizeSlot`), so they
 * agree with it: only Planned meals ticked as eaten are taken off the budget.
 *
 * @param goals The Owner's goals, Meal Slots in dining order.
 * @param plans Planned meals; those of other days are ignored.
 * @param date The day to shape, `YYYY-MM-DD`.
 * @param today The server's today, `YYYY-MM-DD`.
 * @returns The day; budget figures in whole kcal and grams, meal macros to
 * one decimal.
 */
export function toAssistantDay(
  goals: Goals,
  plans: PlannedMeal[],
  date: string,
  today: string,
): AssistantDay {
  const column = buildDay(goals, plans, date, today);
  const summary = summarizeDay(column);
  // `buildDay` always sets a budget: it is built from the goals.
  const budget = column.budget as MacroBudget;

  return {
    date,
    isToday: column.isToday,
    target: wholeBudget(budget),
    eaten: wholeTotals(summary.eaten),
    stillPlanned: wholeTotals(summary.stillPlanned),
    remaining: wholeTotals(budgetLeft(budget, summary.eaten)),
    mealSlots: column.slots.map((slot) => {
      const slotSummary = summarizeSlot(slot);

      return {
        mealSlotId: slot.id,
        name: slot.name,
        target: wholeBudget(slot.target),
        eaten: wholeTotals(slotSummary.eaten),
        stillPlanned: wholeTotals(slotSummary.stillPlanned),
        remaining: wholeTotals(slotSummary.left),
        plannedMeals: slot.meals.map((meal) => ({
          plannedMealId: meal.id,
          mealId: meal.mealId,
          name: meal.name,
          eaten: meal.eaten,
          calories: roundMacro(meal.totals.calories),
          proteinGrams: roundMacro(meal.totals.protein),
          carbsGrams: roundMacro(meal.totals.carbs),
          fatGrams: roundMacro(meal.totals.fat),
        })),
      };
    }),
  };
}

/**
 * Counts the days of a range, both ends included.
 *
 * @param from First day, `YYYY-MM-DD`.
 * @param to Last day, `YYYY-MM-DD`.
 * @returns The number of days; zero or less when `to` is before `from`.
 */
function rangeLength(from: string, to: string): number {
  return (
    Math.round(
      (dbDateFromKey(to).getTime() - dbDateFromKey(from).getTime()) / DAY_MS,
    ) + 1
  );
}

/**
 * Checks a range `get_plan` was asked to read: it must not end before it
 * starts, and may span at most {@link MAX_PLAN_RANGE_DAYS} days.
 *
 * @param from First day, `YYYY-MM-DD`.
 * @param to Last day, `YYYY-MM-DD`.
 * @returns `null` for a range it can read, otherwise a plain-language
 * message for the AI assistant saying what to ask for instead.
 */
export function planRangeError(from: string, to: string): string | null {
  const days = rangeLength(from, to);

  if (days < 1) {
    return `The range ends (${to}) before it starts (${from}). Ask for a range whose last day is on or after its first.`;
  }

  if (days > MAX_PLAN_RANGE_DAYS) {
    return `The range from ${from} to ${to} spans ${days} days, and get_plan reads at most ${MAX_PLAN_RANGE_DAYS} at a time. Split it into shorter ranges.`;
  }

  return null;
}

/**
 * Lists the days of a range in order.
 *
 * @param from First day, `YYYY-MM-DD`.
 * @param to Last day, `YYYY-MM-DD`, on or after `from`.
 * @returns Every day from `from` to `to`, both included.
 */
export function planRangeDays(from: string, to: string): string[] {
  return Array.from({ length: rangeLength(from, to) }, (_, index) =>
    addDays(from, index),
  );
}
