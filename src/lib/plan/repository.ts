import "server-only";

import { connection } from "next/server";

import type {
  PlanMeal as PlanMealDbRow,
  Prisma,
} from "@/generated/prisma/client";
import { dbDateFromKey, keyFromDbDate, todayKey } from "@/lib/calendar/week";
import { getPrisma } from "@/lib/db/prisma";
import {
  mealInclude,
  toMeal,
  type MealWithItems,
} from "@/lib/meals/repository";
import { PlannedMealNotFoundError, PlanTargetNotFoundError } from "./errors";
import {
  assertDayOpen,
  assertSwappable,
  assertTickable,
  type GuardedRow,
} from "./rules";
import type { PlannedMeal, SlotPlanUsage } from "./types";

/** A plan row as reads ask for it: the meal with its ordered items embedded. */
type PlanMealWithMeal = PlanMealDbRow & { meal: MealWithItems };

/**
 * What every plan read embeds: the planned Meal with its items and the
 * ingredients behind them, so view totals need no second query.
 */
const planInclude = { meal: { include: mealInclude } };

/**
 * Stamps a Prisma row as a {@link PlannedMeal}: its `@db.Date` column becomes
 * a `YYYY-MM-DD` key and its embedded meal gets ISO timestamps.
 *
 * @param row The row as Prisma returns it.
 * @returns The same row in the shape the app uses.
 */
function toPlannedMeal(row: PlanMealWithMeal): PlannedMeal {
  return {
    id: row.id,
    date: keyFromDbDate(row.date),
    mealSlotId: row.mealSlotId,
    mealId: row.mealId,
    sortOrder: row.sortOrder,
    eaten: row.eaten,
    meal: toMeal(row.meal),
  };
}

/**
 * Loads every plan row of the user whose day falls inside a date range, with
 * the planned meal embedded. Used by the calendar page to build one week's
 * worth of views in a single query, served by the `(userId, date)` index.
 *
 * @param userId Owner of the plans.
 * @param start First day of the range, inclusive, at UTC midnight.
 * @param end Last day of the range, inclusive, at UTC midnight.
 * @returns The matching plans, ordered by day, slot and position.
 */
export async function getPlansForRange(
  userId: string,
  start: Date,
  end: Date,
): Promise<PlannedMeal[]> {
  // Nothing else in this read touches Request-time APIs, so without this the
  // query would run while prerendering and get frozen into the build output.
  await connection();

  const rows = await getPrisma().planMeal.findMany({
    where: { userId, date: { gte: start, lte: end } },
    include: planInclude,
    // Older rows may share a position, so the last two keep their order stable.
    orderBy: [
      { date: "asc" },
      { mealSlotId: "asc" },
      { sortOrder: "asc" },
      { createdAt: "asc" },
      { id: "asc" },
    ],
  });

  return rows.map(toPlannedMeal);
}

/**
 * Loads a single plan row of the user by id, with the planned meal embedded.
 *
 * @param userId Owner of the plan.
 * @param id Identifier of the plan row.
 * @returns The plan, or `null` when the user has no row with that id.
 */
export async function getPlannedMeal(
  userId: string,
  id: string,
): Promise<PlannedMeal | null> {
  const row = await getPrisma().planMeal.findFirst({
    where: { id, userId },
    include: planInclude,
  });

  return row ? toPlannedMeal(row) : null;
}

/**
 * Reads the fields the plan rules look at, for one of the user's rows.
 *
 * @param userId Owner of the plan.
 * @param planMealId Identifier of the plan row.
 * @returns The row's id, day and tick, or `null` when the user has no such row.
 */
async function findGuardedRow(
  userId: string,
  planMealId: string,
): Promise<GuardedRow | null> {
  const row = await getPrisma().planMeal.findFirst({
    where: { id: planMealId, userId },
    select: { id: true, date: true, eaten: true },
  });

  return row ? { ...row, date: keyFromDbDate(row.date) } : null;
}

/**
 * Explains why a guarded write matched no row. Writes carry their rule in the
 * `where` filter, so a row can't slip past it between a check and the write;
 * only when nothing matched is the row read again to name the reason.
 *
 * @param userId Owner of the plan.
 * @param planMealId Identifier of the plan row.
 * @param rule The rule the write enforced; throws its typed error on a refusal.
 * @throws {PlannedMealNotFoundError} If the user has no such row.
 * @throws {PlanDayPassedError | PlannedMealNotTodayError | PlannedMealEatenError}
 * The rule's own error, if the row breaks it.
 * @throws {Error} If the row passes now: it changed while the write ran.
 */
async function explainMissedWrite(
  userId: string,
  planMealId: string,
  rule: (row: GuardedRow) => void,
): Promise<never> {
  const row = await findGuardedRow(userId, planMealId);

  if (!row) throw new PlannedMealNotFoundError(planMealId);

  rule(row);

  throw new Error(`Plan meal changed while saving: ${planMealId}`);
}

/**
 * Finds the position that puts a plan row last in a slot on a day. It follows
 * the highest position in use rather than the number of rows, since removing
 * or moving a row leaves a gap behind.
 *
 * @param userId Owner of the plans.
 * @param date The day, at UTC midnight.
 * @param mealSlotId The Goals slot.
 * @param movingId The row being moved, if any; its own position is ignored.
 * @returns The position after the last one in use, or 0 in an empty slot.
 */
async function nextPosition(
  userId: string,
  date: Date,
  mealSlotId: string,
  movingId?: string,
): Promise<number> {
  const { _max } = await getPrisma().planMeal.aggregate({
    where: {
      userId,
      date,
      mealSlotId,
      ...(movingId !== undefined && { id: { not: movingId } }),
    },
    _max: { sortOrder: true },
  });

  return _max.sortOrder === null ? 0 : _max.sortOrder + 1;
}

/**
 * Plans a meal into a slot on a day. The position is appended after whatever
 * is already in the slot; the same Meal may be planned into the same slot
 * on the same day more than once, and each copy gets the next position.
 *
 * Both references are checked against the user first: the Meal must be
 * one of their meals and the slot must belong to their goals, so a submitted
 * id from another account can never be planned.
 *
 * @param userId Owner of the plan.
 * @param date The day to plan on, at UTC midnight.
 * @param mealSlotId The Goals slot to fill.
 * @param mealId The Meal to plan.
 * @param today The current day, `YYYY-MM-DD`; defaults to today.
 * @returns The id of the new plan row.
 * @throws {PlanDayPassedError} If the day is before today.
 * @throws {PlanTargetNotFoundError} If the user owns no such meal or slot.
 */
export async function assignMeal(
  userId: string,
  date: Date,
  mealSlotId: string,
  mealId: string,
  today: string = todayKey(),
): Promise<string> {
  assertDayOpen(keyFromDbDate(date), today);

  const prisma = getPrisma();
  const [ownedMeals, ownedSlots] = await Promise.all([
    prisma.meal.count({ where: { id: mealId, userId } }),
    prisma.mealSlot.count({ where: { id: mealSlotId, goals: { userId } } }),
  ]);

  if (ownedMeals === 0) throw new PlanTargetNotFoundError("meal", mealId);
  if (ownedSlots === 0) throw new PlanTargetNotFoundError("slot", mealSlotId);

  const sortOrder = await nextPosition(userId, date, mealSlotId);

  const { id } = await prisma.planMeal.create({
    data: { userId, date, mealSlotId, mealId, sortOrder },
    select: { id: true },
  });

  return id;
}

/**
 * Moves a plan row of the user to another slot and/or day, appended after
 * whatever is already there. Both the day it leaves and the day it lands on
 * must be today or later. A meal moved off today loses its tick, since a
 * later day's meal can't have been eaten yet.
 *
 * @param userId Owner of the plan.
 * @param planMealId Identifier of the plan row to move.
 * @param date The day to move it to, at UTC midnight.
 * @param mealSlotId The Goals slot to move it into.
 * @param today The current day, `YYYY-MM-DD`; defaults to today.
 * @throws {PlanDayPassedError} If either day is before today.
 * @throws {PlanTargetNotFoundError} If the user owns no such slot.
 * @throws {PlannedMealNotFoundError} If the user has no plan with that id.
 */
export async function movePlannedMeal(
  userId: string,
  planMealId: string,
  date: Date,
  mealSlotId: string,
  today: string = todayKey(),
): Promise<void> {
  const target = keyFromDbDate(date);
  assertDayOpen(target, today);

  const prisma = getPrisma();
  const [ownedSlots, row] = await Promise.all([
    prisma.mealSlot.count({ where: { id: mealSlotId, goals: { userId } } }),
    findGuardedRow(userId, planMealId),
  ]);

  if (ownedSlots === 0) throw new PlanTargetNotFoundError("slot", mealSlotId);
  if (!row) throw new PlannedMealNotFoundError(planMealId);
  assertDayOpen(row.date, today);

  const sortOrder = await nextPosition(userId, date, mealSlotId, planMealId);

  const { count } = await prisma.planMeal.updateMany({
    where: { id: planMealId, userId, date: { gte: dbDateFromKey(today) } },
    data: {
      date,
      mealSlotId,
      sortOrder,
      ...(target !== today && { eaten: false }),
    },
  });

  if (count === 0) {
    await explainMissedWrite(userId, planMealId, (missed) =>
      assertDayOpen(missed.date, today),
    );
  }
}

/**
 * Removes a plan row of the user, as long as its day is today or later.
 *
 * @param userId Owner of the plan.
 * @param planMealId Identifier of the plan row to remove.
 * @param today The current day, `YYYY-MM-DD`; defaults to today.
 * @throws {PlannedMealNotFoundError} If the user has no plan with that id.
 * @throws {PlanDayPassedError} If the plan's day is before today.
 */
export async function removePlannedMeal(
  userId: string,
  planMealId: string,
  today: string = todayKey(),
): Promise<void> {
  // `deleteMany` so the owner and the rule can sit in the filter; a foreign
  // id then matches nothing and is reported exactly like a missing one.
  const { count } = await getPrisma().planMeal.deleteMany({
    where: { id: planMealId, userId, date: { gte: dbDateFromKey(today) } },
  });

  if (count === 0) {
    await explainMissedWrite(userId, planMealId, (row) =>
      assertDayOpen(row.date, today),
    );
  }
}

/**
 * Records whether one of today's plan rows of the user has been eaten.
 *
 * @param userId Owner of the plan.
 * @param planMealId Identifier of the plan row.
 * @param eaten Whether the meal counts as eaten.
 * @param today The current day, `YYYY-MM-DD`; defaults to today.
 * @throws {PlannedMealNotFoundError} If the user has no plan with that id.
 * @throws {PlannedMealNotTodayError} If the plan isn't on today.
 */
export async function setPlanMealEaten(
  userId: string,
  planMealId: string,
  eaten: boolean,
  today: string = todayKey(),
): Promise<void> {
  const { count } = await getPrisma().planMeal.updateMany({
    where: { id: planMealId, userId, date: dbDateFromKey(today) },
    data: { eaten },
  });

  if (count === 0) {
    await explainMissedWrite(userId, planMealId, (row) =>
      assertTickable(row, today),
    );
  }
}

/**
 * Replaces the Meal of one of today's uneaten plan rows in place, so the
 * row keeps its id, slot and position. The rule sits in the write itself, so
 * a tick landing just before the swap can't be overwritten.
 *
 * @param userId Owner of the plan.
 * @param planMealId Identifier of the plan row.
 * @param mealId The Meal to plan instead.
 * @param today The current day, `YYYY-MM-DD`; defaults to today.
 * @throws {PlanTargetNotFoundError} If the user owns no such Meal.
 * @throws {PlannedMealNotFoundError} If the user has no plan with that id.
 * @throws {PlannedMealNotTodayError} If the plan isn't on today.
 * @throws {PlannedMealEatenError} If the plan is ticked.
 */
export async function swapPlannedMeal(
  userId: string,
  planMealId: string,
  mealId: string,
  today: string = todayKey(),
): Promise<void> {
  const prisma = getPrisma();

  if ((await prisma.meal.count({ where: { id: mealId, userId } })) === 0) {
    throw new PlanTargetNotFoundError("meal", mealId);
  }

  const { count } = await prisma.planMeal.updateMany({
    where: {
      id: planMealId,
      userId,
      eaten: false,
      date: dbDateFromKey(today),
    },
    data: { mealId },
  });

  if (count === 0) {
    await explainMissedWrite(userId, planMealId, (row) =>
      assertSwappable(row, today),
    );
  }
}

/**
 * Lists the days on which a meal slot still has a plan, from a date onwards.
 * The Goals save flow uses it to refuse deleting a slot whose forward plans
 * would otherwise be cascaded away.
 *
 * @param userId Owner of the plans.
 * @param mealSlotId Identifier of the Goals slot.
 * @param fromDate First day to include, at UTC midnight; defaults to today.
 * @param client Transaction to read in, when there is one.
 * @returns The matching day keys, `YYYY-MM-DD`, oldest first.
 */
export async function listPlansForSlot(
  userId: string,
  mealSlotId: string,
  fromDate: Date = dbDateFromKey(todayKey()),
  client: Prisma.TransactionClient = getPrisma(),
): Promise<string[]> {
  const rows = await client.planMeal.findMany({
    where: { userId, mealSlotId, date: { gte: fromDate } },
    select: { date: true },
    orderBy: { date: "asc" },
  });

  return rows.map((row) => keyFromDbDate(row.date));
}

/**
 * Summarizes the plans of each of a user's meal slots, so the Goals form can warn
 * about a removal before the user saves it. Slots without plans are left out.
 *
 * @param userId Owner of the plans.
 * @param today First day that counts as upcoming, `YYYY-MM-DD`; defaults to today.
 * @returns Each planned slot's usage, keyed by slot id.
 */
export async function getSlotPlanUsage(
  userId: string,
  today: string = todayKey(),
): Promise<Record<string, SlotPlanUsage>> {
  // Nothing else in this read touches Request-time APIs, so without this the
  // query would run while prerendering and get frozen into the build output.
  await connection();

  const rows = await getPrisma().planMeal.findMany({
    where: { userId },
    select: { mealSlotId: true, date: true },
    distinct: ["mealSlotId", "date"],
    orderBy: { date: "asc" },
  });

  const usage: Record<string, SlotPlanUsage> = {};

  for (const row of rows) {
    const slot = (usage[row.mealSlotId] ??= {
      upcomingDays: [],
      hasPastPlans: false,
    });
    const day = keyFromDbDate(row.date);

    if (day >= today) {
      slot.upcomingDays.push(day);
    } else {
      slot.hasPastPlans = true;
    }
  }

  return usage;
}
