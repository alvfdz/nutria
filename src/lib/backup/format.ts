import { toDateKey } from "@/lib/calendar/week";
import { BackupReferenceError } from "./errors";
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  type Backup,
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
 * Looks up a reference's file-local id.
 *
 * @param ids The lookup built by {@link localIds}.
 * @param id The database id referred to.
 * @param what Which reference this is, for the error message.
 * @returns The file-local id.
 * @throws {BackupReferenceError} When the referred record is not in the Backup.
 */
function resolve(ids: Map<string, string>, id: string, what: string): string {
  const local = ids.get(id);
  if (local === undefined) {
    throw new BackupReferenceError(what);
  }

  return local;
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
      id: resolve(ingredientIds, ingredient.id, "Ingredient"),
      name: ingredient.name,
      caloriesPer100g: ingredient.caloriesPer100g,
      proteinPer100g: ingredient.proteinPer100g,
      carbsPer100g: ingredient.carbsPer100g,
      fatPer100g: ingredient.fatPer100g,
    })),
    meals: source.meals.map((meal) => ({
      id: resolve(mealIds, meal.id, "Meal"),
      name: meal.name,
      items: meal.items.map((item) => ({
        ingredientId: resolve(
          ingredientIds,
          item.ingredientId,
          "Meal item points at an Ingredient",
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
        id: resolve(slotIds, slot.id, "Meal Slot"),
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
    slotId: resolve(
      slotIds,
      planned.mealSlotId,
      "Planned meal points at a Meal Slot",
    ),
    mealId: resolve(mealIds, planned.mealId, "Planned meal points at a Meal"),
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
