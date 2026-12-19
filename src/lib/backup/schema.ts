import { z } from "zod";

import { isDateKey } from "@/lib/calendar/week";
import { goalsSchema } from "@/lib/goals/schema";
import { ingredientSchema } from "@/lib/ingredients/schema";
import { mealSchema } from "@/lib/meals/schema";
import { BACKUP_FORMAT } from "./types";

/**
 * What marks a file as a Nutria Backup, checked before anything else in it:
 * the format marker and a whole-number version, counted from 1.
 */
export const backupHeaderSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.int().min(1),
});

/** An id that links records within the file; any non-empty text will do. */
const fileIdSchema = z.string().min(1);

/** An Ingredient under the same rules as the form, plus its file id. */
const backupIngredientSchema = ingredientSchema.extend({ id: fileIdSchema });

/**
 * A Meal under the same rules as the form, plus its file id. Its items point
 * at file ids, where the form's point at database ones.
 */
const backupMealSchema = mealSchema.extend({
  id: fileIdSchema,
  items: z
    .array(
      mealSchema.shape.items.element.extend({ ingredientId: fileIdSchema }),
    )
    .min(1),
});

/**
 * The Budget under the same rules as the form, plus each Meal Slot's file id
 * in place of the form's database one. `safeExtend` keeps the form's checks
 * that both sets of shares add up to 100.
 */
const backupBudgetSchema = goalsSchema.safeExtend({
  slots: z
    .array(
      goalsSchema.shape.slots.element
        .omit({ slotId: true })
        .extend({ id: fileIdSchema }),
    )
    .min(1),
});

/**
 * A Planned meal. Any real day is fine: a Restore brings back past days, which
 * the plan's own today-or-later rule would refuse. `order` is bounded by the
 * database's 32-bit column.
 */
const backupPlannedMealSchema = z.object({
  date: z.string().refine(isDateKey),
  slotId: fileIdSchema,
  mealId: fileIdSchema,
  order: z.int32().min(0),
  eaten: z.boolean(),
});

/** Everything a Restore puts back; a missing Budget counts as none. */
export const backupContentsSchema = z.object({
  ingredients: z.array(backupIngredientSchema),
  meals: z.array(backupMealSchema),
  budget: backupBudgetSchema.nullish().transform((budget) => budget ?? null),
  plannedMeals: z.array(backupPlannedMealSchema),
});
