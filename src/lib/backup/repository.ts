import "server-only";

import { connection } from "next/server";

import { Prisma } from "@/generated/prisma/client";
import { keyFromDbDate } from "@/lib/calendar/week";
import { getPrisma } from "@/lib/db/prisma";
import type { BackupSource } from "./types";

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
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}
