import { todayKey } from "@/lib/calendar/week";
import {
  PlanDayPassedError,
  PlannedMealEatenError,
  PlannedMealNotTodayError,
} from "./errors";
import type { PlannedMeal } from "./types";

/**
 * The plan's date rules, shared by every way into the plan: the screens' server
 * actions check them up front for their messages, and the repository enforces
 * them on every write. Pure, so both sides can import them.
 */

/** What the rules need to know about a Planned meal: its id, day and tick. */
export type GuardedRow = Pick<PlannedMeal, "id" | "date" | "eaten">;

/**
 * Checks that a day can still be planned on: meals can be planned, moved and
 * removed only for today or later.
 *
 * @param date The day to change, `YYYY-MM-DD`.
 * @param today The current day, `YYYY-MM-DD`; defaults to today.
 * @throws {PlanDayPassedError} If the day is before today.
 */
export function assertDayOpen(date: string, today: string = todayKey()): void {
  if (date < today) throw new PlanDayPassedError(date);
}

/**
 * Checks that a Planned meal can be ticked or unticked: only today's can, as a
 * future meal can't be eaten yet and past days are locked.
 *
 * @param plan The Planned meal's day.
 * @param today The current day, `YYYY-MM-DD`; defaults to today.
 * @throws {PlannedMealNotTodayError} If the meal isn't on today.
 */
export function assertTickable(
  plan: Pick<PlannedMeal, "date">,
  today: string = todayKey(),
): void {
  if (plan.date !== today) throw new PlannedMealNotTodayError(plan.date);
}

/**
 * Checks that a Planned meal can be swapped for another Meal: it must be
 * today's, and not ticked yet.
 *
 * @param plan The Planned meal's id, day and tick.
 * @param today The current day, `YYYY-MM-DD`; defaults to today.
 * @throws {PlannedMealNotTodayError} If the meal isn't on today.
 * @throws {PlannedMealEatenError} If the meal is ticked.
 */
export function assertSwappable(
  plan: GuardedRow,
  today: string = todayKey(),
): void {
  assertTickable(plan, today);
  if (plan.eaten) throw new PlannedMealEatenError(plan.id);
}
