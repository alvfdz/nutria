import { addDays, dbDateFromKey } from "@/lib/calendar/week";
import { computeMacroBudget, type MacroBudget } from "@/lib/goals/budget";
import type { Goals } from "@/lib/goals/types";
import { roundMacro } from "@/lib/ingredients/format";
import type { MealTotals } from "@/lib/meals/macros";
import {
  PlanDayPassedError,
  PlannedMealNotFoundError,
  PlannedMealNotTodayError,
  PlanTargetNotFoundError,
} from "@/lib/plan/errors";
import { budgetLeft, summarizeDay, summarizeSlot } from "@/lib/plan/today";
import type { PlannedMeal } from "@/lib/plan/types";
import { buildDay } from "@/lib/plan/views";
import { macroFigures } from "./figures";
import { MAX_PLAN_RANGE_DAYS, type AssistantDay } from "./schema";

/** Milliseconds in a calendar day, for counting the days of a range. */
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Reads a budget as totals, so its targets round like any other figure.
 *
 * @param budget A day's or Meal Slot's targets.
 * @returns The same targets in the plan domain's totals shape.
 */
function budgetTotals(budget: MacroBudget): MealTotals {
  return {
    calories: budget.calories,
    protein: budget.proteinGrams,
    carbs: budget.carbsGrams,
    fat: budget.fatGrams,
  };
}

/**
 * Shapes one day of the Owner's plan as `get_day` and `get_plan` return it:
 * every Meal Slot with its Planned meals, and what is left of the day's and
 * each slot's budget. The figures come from the same plan-domain code as the
 * Today page (`buildDay`, then `summarizeDay` and `summarizeSlot`), so they
 * agree with it. Each budget is reported left two ways, for the day and for
 * each Meal Slot alike: `remainingAfterEaten` takes off only the Planned
 * meals ticked as eaten, as the Today page's kcal left does, and
 * `remainingAfterPlan` takes off every Planned meal, as the swap picker
 * counts a slot's room. Each figure is rounded from the exact sums, as the
 * Today page rounds them, so a rounded remaining figure can differ by one
 * from the rounded figures it comes from.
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
  const budget = computeMacroBudget(goals);

  return {
    date,
    isToday: column.isToday,
    target: macroFigures(budgetTotals(budget), Math.round),
    eaten: macroFigures(summary.eaten, Math.round),
    stillPlanned: macroFigures(summary.stillPlanned, Math.round),
    remainingAfterEaten: macroFigures(
      budgetLeft(budget, summary.eaten),
      Math.round,
    ),
    remainingAfterPlan: macroFigures(
      budgetLeft(budget, column.planned),
      Math.round,
    ),
    mealSlots: column.slots.map((slot) => {
      const slotSummary = summarizeSlot(slot);

      return {
        mealSlotId: slot.id,
        name: slot.name,
        target: macroFigures(budgetTotals(slot.target), Math.round),
        eaten: macroFigures(slotSummary.eaten, Math.round),
        stillPlanned: macroFigures(slotSummary.stillPlanned, Math.round),
        remainingAfterEaten: macroFigures(slotSummary.left, Math.round),
        remainingAfterPlan: macroFigures(
          budgetLeft(slot.target, slot.totals),
          Math.round,
        ),
        plannedMeals: slot.meals.map((meal) => ({
          plannedMealId: meal.id,
          mealId: meal.mealId,
          name: meal.name,
          eaten: meal.eaten,
          ...macroFigures(meal.totals, roundMacro),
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

/**
 * Words a plan rule's refusal for the AI assistant: what was refused, and
 * what to do instead. Another Owner's ids read exactly like missing ones, as
 * they do in the plan domain, so a refusal reveals nothing about them.
 *
 * @param error What a plan write threw.
 * @param today The server's today, `YYYY-MM-DD`, the day the rule used.
 * @returns The plain-language reason for a refusal by the plan's rules, or
 * `null` for any other error, which is not the assistant's to fix.
 */
export function planChangeRefusal(
  error: unknown,
  today: string,
): string | null {
  if (error instanceof PlanDayPassedError) {
    return `${error.date} has passed, so its plan is locked. Planned meals can only be added, moved or removed for today (${today}) or later.`;
  }

  if (error instanceof PlannedMealNotTodayError) {
    return `That Planned meal is on ${error.date}. Only today's (${today}) Planned meals can be ticked or unticked as eaten.`;
  }

  if (error instanceof PlannedMealNotFoundError) {
    return "The Owner's plan has no Planned meal with that id. Read the plan with get_day or get_plan for current plannedMealId values.";
  }

  if (error instanceof PlanTargetNotFoundError) {
    return error.target === "meal"
      ? "The Owner's Library has no Meal with that id. Use list_meals for current mealId values."
      : "The Owner's Budget has no Meal Slot with that id. Use get_day for current mealSlotId values.";
  }

  return null;
}
