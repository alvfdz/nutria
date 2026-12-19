import type { z } from "zod";

import { toDateKey } from "@/lib/calendar/week";
import {
  BackupFormatError,
  BackupInvalidError,
  BackupVersionError,
} from "./errors";
import { recordLabel } from "./record-label";
import { checkReferences, resolveReference } from "./references";
import {
  WRONG_SHAPE,
  backupContentsSchema,
  backupHeaderSchema,
} from "./schema";
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  type Backup,
  type BackupContents,
  type BackupPlannedMealV1,
  type BackupSource,
} from "./types";

/**
 * Gives each id a file-local replacement, `<prefix>-1`, `<prefix>-2`… in the
 * order given, so the file links its own records without carrying the
 * database's ids.
 *
 * @param ids The database ids, in file order.
 * @param prefix What the file-local ids start with.
 * @returns The database id → file id lookup.
 */
function localIds(ids: string[], prefix: string): Map<string, string> {
  return new Map(ids.map((id, index) => [id, `${prefix}-${index + 1}`]));
}

/**
 * Writes the Owner's data as a Backup in the current format. Records keep
 * the order they are given in; Planned meals are sorted by day, then by their
 * Meal Slot's dining order, then by their stored position, which is
 * renumbered from 0 within each slot and day. Every id is replaced by a
 * file-local one (`ingredient-1`, `meal-1`, `slot-1`…) that only links the
 * file's own records.
 *
 * @param source The Owner's Library, Budget and Planned meals, as the
 *   repository reads them.
 * @param meta.createdAt When the Backup is made.
 * @param meta.appVersion The running Nutria release.
 * @returns The Backup, ready for `JSON.stringify`.
 * @throws {BackupReferenceError} When a Meal item or Planned meal points at
 *   a record the source doesn't hold, which would make the Backup impossible
 *   to Restore.
 */
export function writeBackup(
  source: BackupSource,
  meta: { createdAt: Date; appVersion: string },
): Backup {
  const ingredientIds = localIds(
    source.ingredients.map((ingredient) => ingredient.id),
    "ingredient",
  );
  const mealIds = localIds(
    source.meals.map((meal) => meal.id),
    "meal",
  );
  const slots = source.budget?.slots ?? [];
  const slotIds = localIds(
    slots.map((slot) => slot.id),
    "slot",
  );

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: meta.createdAt.toISOString(),
    appVersion: meta.appVersion,
    // Fields are listed one by one, so nothing the source happens to carry
    // beyond the format can slip into the file.
    ingredients: source.ingredients.map((ingredient) => ({
      id: resolveReference(
        ingredientIds,
        ingredient.id,
        "Ingredient",
        "ingredient",
      ),
      name: ingredient.name,
      caloriesPer100g: ingredient.caloriesPer100g,
      proteinPer100g: ingredient.proteinPer100g,
      carbsPer100g: ingredient.carbsPer100g,
      fatPer100g: ingredient.fatPer100g,
    })),
    meals: source.meals.map((meal) => ({
      id: resolveReference(mealIds, meal.id, "Meal", "meal"),
      name: meal.name,
      items: meal.items.map((item) => ({
        ingredientId: resolveReference(
          ingredientIds,
          item.ingredientId,
          "Meal item",
          "ingredient",
        ),
        grams: item.grams,
      })),
    })),
    budget: source.budget && {
      calories: source.budget.calories,
      proteinPct: source.budget.proteinPct,
      carbsPct: source.budget.carbsPct,
      fatPct: source.budget.fatPct,
      slots: source.budget.slots.map((slot) => ({
        id: resolveReference(slotIds, slot.id, "Meal slot", "meal slot"),
        name: slot.name,
        percent: slot.percent,
      })),
    },
    plannedMeals: writePlannedMeals(
      source.plannedMeals,
      mealIds,
      slotIds,
      slots.map((slot) => slot.id),
    ),
  };
}

/**
 * Sorts and renumbers the Planned meals, and swaps their references for
 * file-local ids.
 *
 * @param plannedMeals The Planned meals, in any order.
 * @param mealIds The Meals' file-local ids.
 * @param slotIds The Meal Slots' file-local ids.
 * @param slotOrder The Meal Slots' ids, in dining order.
 * @returns The Planned meals as the file holds them.
 * @throws {BackupReferenceError} When one points at a Meal or Meal Slot not
 *   in the Backup.
 */
function writePlannedMeals(
  plannedMeals: BackupSource["plannedMeals"],
  mealIds: Map<string, string>,
  slotIds: Map<string, string>,
  slotOrder: string[],
): BackupPlannedMealV1[] {
  const resolved = plannedMeals.map((planned) => ({
    planned,
    slotId: resolveReference(
      slotIds,
      planned.mealSlotId,
      "Planned meal",
      "meal slot",
    ),
    mealId: resolveReference(mealIds, planned.mealId, "Planned meal", "meal"),
    slotPosition: slotOrder.indexOf(planned.mealSlotId),
  }));

  resolved.sort(
    (a, b) =>
      a.planned.date.localeCompare(b.planned.date) ||
      a.slotPosition - b.slotPosition ||
      a.planned.sortOrder - b.planned.sortOrder,
  );

  const nextOrder = new Map<string, number>();

  return resolved.map(({ planned, slotId, mealId }) => {
    const group = `${planned.date}/${slotId}`;
    const order = nextOrder.get(group) ?? 0;
    nextOrder.set(group, order + 1);

    return { date: planned.date, slotId, mealId, order, eaten: planned.eaten };
  });
}

/**
 * One step per retired format version: `UPGRADES[n]` turns a version-`n` file
 * into a version-`n + 1` one. Empty while version 1 is the only one; every
 * bump of `BACKUP_VERSION` adds the step from the version it retires.
 */
const UPGRADES: Record<number, (file: unknown) => unknown> = {};

/**
 * Parses a file's text as JSON.
 *
 * @param text The file's text.
 * @returns The parsed value.
 * @throws {BackupFormatError} When it isn't JSON.
 */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new BackupFormatError("it isn't JSON");
  }
}

/**
 * Turns a failed validation into an error about its first problem.
 *
 * @param file The file's contents, as they were validated.
 * @param error What the validation found.
 * @returns The error, naming the record at fault.
 */
function invalidError(file: unknown, error: z.ZodError): BackupInvalidError {
  const [{ path, message }] = error.issues;

  return new BackupInvalidError(
    recordLabel(file, path),
    // The forms' messages start a sentence; here they continue one.
    message.charAt(0).toLowerCase() + message.slice(1),
    { cause: error },
  );
}

/**
 * Reads an uploaded file as a Backup: checks that it is one, refuses a format
 * newer than this release knows, upgrades an older one step by step, then
 * checks every value against the same rules as the app's own forms, and that
 * its records link to each other. When the Backup was made, and by which
 * release, is ignored. The first problem found is the one reported.
 *
 * @param text The file's text.
 * @returns The Backup's data, with the file's own ids linking its records.
 * @throws {BackupFormatError} When the text isn't JSON, isn't marked as a
 *   Nutria Backup, or has no valid format version.
 * @throws {BackupVersionError} When a newer Nutria made it.
 * @throws {BackupInvalidError} When a value is missing or not allowed.
 * @throws {BackupDuplicateIdError} When two records of a kind share an id.
 * @throws {BackupReferenceError} When a record points at one the file doesn't
 *   hold.
 */
export function readBackup(text: string): BackupContents {
  let file = parseJson(text);

  const header = backupHeaderSchema.safeParse(file);
  if (!header.success) {
    throw new BackupFormatError("its format or version is missing or wrong");
  }

  const { version } = header.data;
  if (version > BACKUP_VERSION) {
    throw new BackupVersionError(version);
  }

  for (let from = version; from < BACKUP_VERSION; from += 1) {
    file = UPGRADES[from](file);
  }

  const contents = backupContentsSchema.safeParse(file, {
    error: () => WRONG_SHAPE,
  });
  if (!contents.success) {
    throw invalidError(file, contents.error);
  }
  checkReferences(contents.data);

  return contents.data;
}

/**
 * The file name a Backup is saved under, stamped with the server's local day
 * and time to the second (the zone self-hosters set through `TZ`). The time
 * has no colons, which some file systems refuse.
 *
 * @param createdAt When the Backup was made.
 * @returns `nutria-backup-YYYY-MM-DD-HHmmss.json`.
 */
export function backupFileName(createdAt: Date): string {
  const time = [
    createdAt.getHours(),
    createdAt.getMinutes(),
    createdAt.getSeconds(),
  ]
    .map((part) => String(part).padStart(2, "0"))
    .join("");

  return `nutria-backup-${toDateKey(createdAt)}-${time}.json`;
}
