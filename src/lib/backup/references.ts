import {
  BackupDuplicateIdError,
  type BackupLinkedKind,
  BackupReferenceError,
} from "./errors";
import { recordLabel } from "./record-label";
import type { BackupContents } from "./types";

/**
 * Translates the id a record is known by on one side, the database or the
 * file, to the other side's.
 *
 * @param ids The id → translated id lookup.
 * @param id The id referred to.
 * @param record What refers to it, for the error.
 * @param target The kind of record it refers to, for the error.
 * @returns The translated id.
 * @throws {BackupReferenceError} When the referred record is not in the Backup.
 */
export function resolveReference(
  ids: Map<string, string>,
  id: string,
  record: string,
  target: BackupLinkedKind,
): string {
  const translated = ids.get(id);
  if (translated === undefined) {
    throw new BackupReferenceError(record, target);
  }

  return translated;
}

/**
 * Checks that the links between a Backup's records work: no two records of a
 * kind share an id, and every Meal item and Planned meal points at records
 * the Backup holds. A Planned meal in a Backup without a Budget fails, since
 * no Meal Slot exists.
 *
 * @param contents The Backup's data, its values already checked.
 * @returns Nothing, once every link is good.
 * @throws {BackupDuplicateIdError} When two records of a kind share an id.
 * @throws {BackupReferenceError} When a record points at a missing one.
 */
export function checkReferences(contents: BackupContents): void {
  const { ingredients, meals, budget, plannedMeals } = contents;

  /** Collects a list's ids, refusing a repeated one. */
  const uniqueIds = (
    records: { id: string }[],
    kind: BackupLinkedKind,
    path: string[],
  ) => {
    const ids = new Set<string>();
    records.forEach(({ id }, index) => {
      if (ids.has(id)) {
        throw new BackupDuplicateIdError(
          recordLabel(contents, [...path, index]),
          kind,
        );
      }
      ids.add(id);
    });
    return ids;
  };

  const ingredientIds = uniqueIds(ingredients, "ingredient", ["ingredients"]);
  const mealIds = uniqueIds(meals, "meal", ["meals"]);
  const slotIds = uniqueIds(budget?.slots ?? [], "meal slot", [
    "budget",
    "slots",
  ]);

  /** Refuses a link to an id the list doesn't hold. */
  const checkLink = (
    ids: Set<string>,
    id: string,
    target: BackupLinkedKind,
    path: PropertyKey[],
  ) => {
    if (!ids.has(id)) {
      throw new BackupReferenceError(recordLabel(contents, path), target);
    }
  };

  meals.forEach((meal, mealIndex) => {
    meal.items.forEach(({ ingredientId }, index) => {
      checkLink(ingredientIds, ingredientId, "ingredient", [
        "meals",
        mealIndex,
        "items",
        index,
      ]);
    });
  });
  plannedMeals.forEach(({ mealId, slotId }, index) => {
    checkLink(mealIds, mealId, "meal", ["plannedMeals", index]);
    checkLink(slotIds, slotId, "meal slot", ["plannedMeals", index]);
  });
}
