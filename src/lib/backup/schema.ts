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

/**
 * What a value is told when its schema has no message of its own, such as a
 * record that isn't an object. Pass it as the parse's `error`.
 */
export const WRONG_SHAPE = "it isn't written the way Nutria writes it";

/** What a missing date, or one that isn't a real day, is told. */
const WRONG_DATE = "the date must be a real day, written as YYYY-MM-DD";

/** What an `order` the database's 32-bit column can't hold is told. */
const WRONG_ORDER = `“order” must be a whole number from 0 to ${2 ** 31 - 1}`;

/**
 * An id that links records within the file; any non-empty text will do.
 *
 * @param key The field's key in the file, for the message.
 */
const fileIdSchema = (key: string) => {
  const error = `“${key}” must be a text that isn't empty`;

  return z.string({ error }).min(1, { error });
};

/**
 * A list in the file.
 *
 * @param key The list's key in the file, for the message.
 * @param element The schema of each entry.
 */
const listSchema = <T extends z.ZodType>(key: string, element: T) =>
  z.array(element, { error: `“${key}” must be a list` });

/**
 * A name under the form's own rules, without the NUL character: JSON can
 * carry it, but PostgreSQL text can't hold it.
 *
 * @param schema The form's name schema.
 */
const storableName = (schema: z.ZodString) =>
  schema.refine((name) => !name.includes("\0"), {
    error: "the name holds a character that can't be saved (U+0000)",
  });

/** An Ingredient under the same rules as the form, plus its file id. */
const backupIngredientSchema = ingredientSchema.extend({
  id: fileIdSchema("id"),
  name: storableName(ingredientSchema.shape.name),
});

/**
 * A Meal under the same rules as the form, plus its file id. Its items point
 * at file ids, where the form's point at database ones.
 */
const backupMealSchema = mealSchema.extend({
  id: fileIdSchema("id"),
  name: storableName(mealSchema.shape.name),
  items: listSchema(
    "items",
    mealSchema.shape.items.element.extend({
      ingredientId: fileIdSchema("ingredientId"),
    }),
  ).min(1, { error: "add at least one ingredient" }),
});

/** A Meal Slot under the same rules as the form, with its file id. */
const backupMealSlotSchema = goalsSchema.shape.slots.element
  .omit({ slotId: true })
  .extend({
    id: fileIdSchema("id"),
    name: storableName(goalsSchema.shape.slots.element.shape.name),
  });

/**
 * The Budget under the same rules as the form, plus each Meal Slot's file id
 * in place of the form's database one. `safeExtend` keeps the form's checks
 * that both sets of shares add up to 100.
 */
const backupBudgetSchema = goalsSchema.safeExtend({
  slots: listSchema("slots", backupMealSlotSchema).min(1, {
    error: "add at least one meal slot",
  }),
});

/**
 * A Planned meal. Any real day is fine: a Restore brings back past days, which
 * the plan's own today-or-later rule would refuse.
 */
const backupPlannedMealSchema = z.object({
  date: z
    .string({ error: WRONG_DATE })
    .refine(isDateKey, { error: WRONG_DATE }),
  slotId: fileIdSchema("slotId"),
  mealId: fileIdSchema("mealId"),
  order: z.int32({ error: WRONG_ORDER }).min(0, { error: WRONG_ORDER }),
  eaten: z.boolean({ error: "“eaten” must be true or false" }),
});

/**
 * Everything a Restore puts back; a missing Budget counts as none. Every
 * message reads on from the name of the record at fault, or can once its first
 * letter is lowercased.
 */
export const backupContentsSchema = z.object({
  ingredients: listSchema("ingredients", backupIngredientSchema),
  meals: listSchema("meals", backupMealSchema),
  budget: backupBudgetSchema.nullish().transform((budget) => budget ?? null),
  plannedMeals: listSchema("plannedMeals", backupPlannedMealSchema),
});
