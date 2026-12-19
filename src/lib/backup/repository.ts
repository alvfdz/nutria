import "server-only";

import { randomUUID } from "node:crypto";

import { connection } from "next/server";

import { Prisma } from "@/generated/prisma/client";
import { dbDateFromKey, keyFromDbDate } from "@/lib/calendar/week";
import { getPrisma } from "@/lib/db/prisma";
import { resolveReference } from "./references";
import type { BackupContents, BackupSource } from "./types";

/**
 * How long a transaction may wait for a connection and then run, in ms. Wider
 * than Prisma's defaults (2 s and 5 s), since it reads or writes every Planned
 * meal ever made, possibly on a small server or the desktop's single
 * connection.
 */
const TRANSACTION_LIMITS = { maxWait: 10_000, timeout: 60_000 };

/** Oldest first, with the id breaking ties, so the order is stable. */
const oldestFirst = [{ createdAt: "asc" as const }, { id: "asc" as const }];

/**
 * Reads everything a Backup holds for one Owner: their Ingredients and Meals
 * (oldest first, each Meal's items in order), their Budget with its Meal
 * Slots in dining order, and every Planned meal, past and future. The reads
 * share one repeatable-read transaction, so they see the same moment even
 * while the Owner edits in another tab. Nothing about the account, its
 * sessions, Connected apps or preferences is read.
 *
 * @param userId The Owner whose data is read; every query is scoped to them.
 * @returns The Owner's data, ready for `writeBackup`; empty lists and a
 *   `null` Budget when there is nothing yet.
 * @throws Whatever Prisma throws when the database can't be reached.
 */
export async function readBackupSource(userId: string): Promise<BackupSource> {
  await connection();

  return getPrisma().$transaction(
    async (tx) => {
      const ingredients = await tx.ingredient.findMany({
        where: { userId },
        orderBy: oldestFirst,
        select: {
          id: true,
          name: true,
          caloriesPer100g: true,
          proteinPer100g: true,
          carbsPer100g: true,
          fatPer100g: true,
        },
      });
      const meals = await tx.meal.findMany({
        where: { userId },
        orderBy: oldestFirst,
        select: {
          id: true,
          name: true,
          items: {
            orderBy: { sortOrder: "asc" },
            select: { ingredientId: true, grams: true },
          },
        },
      });
      const budget = await tx.goals.findUnique({
        where: { userId },
        select: {
          calories: true,
          proteinPct: true,
          carbsPct: true,
          fatPct: true,
          slots: {
            orderBy: { sortOrder: "asc" },
            select: { id: true, name: true, percent: true },
          },
        },
      });
      const plannedMeals = await tx.planMeal.findMany({
        where: { userId },
        select: {
          date: true,
          mealSlotId: true,
          mealId: true,
          sortOrder: true,
          eaten: true,
        },
      });

      return {
        ingredients,
        meals,
        budget,
        plannedMeals: plannedMeals.map((planned) => ({
          ...planned,
          date: keyFromDbDate(planned.date),
        })),
      };
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      ...TRANSACTION_LIMITS,
    },
  );
}

/**
 * Gives each of the file's records a new database id.
 *
 * @param records The records, carrying the file's own ids.
 * @returns The file id → new id lookup.
 */
function newIds(records: { id: string }[]): Map<string, string> {
  return new Map(records.map(({ id }) => [id, randomUUID()]));
}

/**
 * Turns a Backup into the rows to create: every record gets a new id, and
 * every link is translated to it. Ingredients and Meals are stamped a
 * millisecond apart, ending now, because the Library is ordered by creation
 * time and the file lists them oldest first.
 *
 * @param userId The Owner the rows belong to.
 * @param contents The Backup's data, as the reader returns it.
 * @returns The rows, by table.
 * @throws {BackupReferenceError} When a record points at one the Backup
 *   doesn't hold.
 */
function toRows(userId: string, contents: BackupContents) {
  const { ingredients, meals, budget, plannedMeals } = contents;
  const slots = budget?.slots ?? [];
  const ingredientIds = newIds(ingredients);
  const mealIds = newIds(meals);
  const slotIds = newIds(slots);
  const now = Date.now();
  const createdAt = (index: number, count: number) =>
    new Date(now - (count - 1 - index));

  return {
    ingredients: ingredients.map((ingredient, index) => ({
      id: resolveReference(
        ingredientIds,
        ingredient.id,
        "Ingredient",
        "ingredient",
      ),
      userId,
      name: ingredient.name,
      caloriesPer100g: ingredient.caloriesPer100g,
      proteinPer100g: ingredient.proteinPer100g,
      carbsPer100g: ingredient.carbsPer100g,
      fatPer100g: ingredient.fatPer100g,
      createdAt: createdAt(index, ingredients.length),
    })),
    meals: meals.map((meal, index) => ({
      id: resolveReference(mealIds, meal.id, "Meal", "meal"),
      userId,
      name: meal.name,
      createdAt: createdAt(index, meals.length),
    })),
    mealItems: meals.flatMap((meal) =>
      meal.items.map((item, index) => ({
        mealId: resolveReference(mealIds, meal.id, "Meal", "meal"),
        ingredientId: resolveReference(
          ingredientIds,
          item.ingredientId,
          "Meal item",
          "ingredient",
        ),
        grams: item.grams,
        sortOrder: index,
      })),
    ),
    budget: budget && {
      userId,
      calories: budget.calories,
      proteinPct: budget.proteinPct,
      carbsPct: budget.carbsPct,
      fatPct: budget.fatPct,
      slots: {
        create: slots.map((slot, index) => ({
          id: resolveReference(slotIds, slot.id, "Meal slot", "meal slot"),
          name: slot.name,
          percent: slot.percent,
          sortOrder: index,
        })),
      },
    },
    plannedMeals: plannedMeals.map((planned) => ({
      userId,
      date: dbDateFromKey(planned.date),
      mealSlotId: resolveReference(
        slotIds,
        planned.slotId,
        "Planned meal",
        "meal slot",
      ),
      mealId: resolveReference(mealIds, planned.mealId, "Planned meal", "meal"),
      sortOrder: planned.order,
      eaten: planned.eaten,
    })),
  };
}

/**
 * Restores a Backup: replaces all of one Owner's Library, Budget and Planned
 * meals with what it holds, or changes nothing if any of it fails. Planned
 * meals are written as they are, past days and eaten ticks included, without
 * the plan's today-or-later rules.
 *
 * Deletes run in the order the `Restrict` relations ask for: Planned meals
 * before the Meals they plan, Meals (and, by cascade, their items) before the
 * Ingredients they use. The transaction is serializable, so two Restores at
 * once can't both write their records: one of them fails instead.
 *
 * @param userId The Owner whose data is replaced; every delete is scoped to
 *   them and every row created is theirs.
 * @param contents The Backup's data, as `readBackup` returns it.
 * @returns Once everything is replaced.
 * @throws {BackupReferenceError} When a record points at one the Backup
 *   doesn't hold; nothing is deleted.
 * @throws Whatever Prisma throws when the transaction fails; nothing changes.
 */
export async function replaceWithBackup(
  userId: string,
  contents: BackupContents,
): Promise<void> {
  const rows = toRows(userId, contents);

  await getPrisma().$transaction(
    async (tx) => {
      await tx.planMeal.deleteMany({ where: { userId } });
      await tx.meal.deleteMany({ where: { userId } });
      await tx.goals.deleteMany({ where: { userId } });
      await tx.ingredient.deleteMany({ where: { userId } });

      await tx.ingredient.createMany({ data: rows.ingredients });
      await tx.meal.createMany({ data: rows.meals });
      await tx.mealItem.createMany({ data: rows.mealItems });
      if (rows.budget) {
        await tx.goals.create({ data: rows.budget });
      }
      await tx.planMeal.createMany({ data: rows.plannedMeals });
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      ...TRANSACTION_LIMITS,
    },
  );
}
