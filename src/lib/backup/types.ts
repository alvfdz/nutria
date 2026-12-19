/**
 * The Backup format: a JSON file holding the Owner's Library, Budget and
 * Planned meals (see ADR 0002). Each format version gets its own types here;
 * `Backup` always names the current one, which the writer produces and the
 * reader upgrades older files to.
 */

/** The `format` marker every Backup file carries. */
export const BACKUP_FORMAT = "nutria-backup";

/**
 * The current Backup format version. It is independent of the app version:
 * it moves only when the file's shape changes, and each step ships with an
 * upgrade from the previous version.
 */
export const BACKUP_VERSION = 1;

/**
 * The largest file a Restore accepts, in bytes: 5 MB, room for decades of
 * Planned meals. `next.config.ts` sizes the server action body limit from it.
 */
export const BACKUP_MAX_BYTES = 5 * 1024 * 1024;

/**
 * An Ingredient in a version-1 Backup: its name and macros per 100 g.
 * Creation times are not kept.
 */
export type BackupIngredientV1 = {
  /** Links Meal items to it; meaningful only inside this file. */
  id: string;
  /** Display name. */
  name: string;
  /** Energy density in kilocalories per 100 g. */
  caloriesPer100g: number;
  /** Protein density in grams per 100 g. */
  proteinPer100g: number;
  /** Carbohydrate density in grams per 100 g. */
  carbsPer100g: number;
  /** Fat density in grams per 100 g. */
  fatPer100g: number;
};

/** One row of a Meal in a version-1 Backup. */
export type BackupMealItemV1 = {
  /** The `id` of an Ingredient in the same file. */
  ingredientId: string;
  /** Quantity of the Ingredient, in grams. */
  grams: number;
};

/** A Meal in a version-1 Backup; its items keep the Meal's order. */
export type BackupMealV1 = {
  /** Links Planned meals to it; meaningful only inside this file. */
  id: string;
  /** Display name. */
  name: string;
  /** The Meal's Ingredients and quantities, in the order the Meal stores them. */
  items: BackupMealItemV1[];
};

/** A Meal Slot in a version-1 Backup. */
export type BackupMealSlotV1 = {
  /** Links Planned meals to it; meaningful only inside this file. */
  id: string;
  /** Display name, e.g. "Lunch". */
  name: string;
  /** Share of the daily Budget, 0–100. */
  percent: number;
};

/** The Budget in a version-1 Backup; its slots keep the dining order. */
export type BackupBudgetV1 = {
  /** Daily energy target in kilocalories. */
  calories: number;
  /** Share of daily energy from protein, 0–100. */
  proteinPct: number;
  /** Share of daily energy from carbohydrates, 0–100. */
  carbsPct: number;
  /** Share of daily energy from fat, 0–100. */
  fatPct: number;
  /** The day's Meal Slots, in dining order. */
  slots: BackupMealSlotV1[];
};

/** A Planned meal in a version-1 Backup. */
export type BackupPlannedMealV1 = {
  /** The day, `YYYY-MM-DD`. */
  date: string;
  /** The `id` of a Meal Slot in the same file's Budget. */
  slotId: string;
  /** The `id` of a Meal in the same file. */
  mealId: string;
  /** Position within its slot on that day, counted from 0. */
  order: number;
  /** Whether the Owner ticked it off as eaten. */
  eaten: boolean;
};

/** A version-1 Backup file, as it is written and read. */
export type BackupV1 = {
  /** Always {@link BACKUP_FORMAT}. */
  format: typeof BACKUP_FORMAT;
  /** Always 1. */
  version: 1;
  /** When the Backup was made, ISO 8601; for information only. */
  createdAt: string;
  /** The Nutria release that made it; for information only. */
  appVersion: string;
  /** The Library's Ingredients, oldest first. */
  ingredients: BackupIngredientV1[];
  /** The Library's Meals, oldest first. */
  meals: BackupMealV1[];
  /** The Budget, or `null` when none is set. */
  budget: BackupBudgetV1 | null;
  /** Every Planned meal, past and future, by day, slot and order. */
  plannedMeals: BackupPlannedMealV1[];
};

/** The current Backup format. */
export type Backup = BackupV1;

/**
 * What a Restore puts back: a {@link Backup}'s data without its header, as
 * the reader returns it once checked. Ids are still the file's own.
 */
export type BackupContents = Pick<
  Backup,
  "ingredients" | "meals" | "budget" | "plannedMeals"
>;

/**
 * The Owner's data as the repository reads it, before it is written as a
 * {@link Backup}. Ids are the database's own.
 */
export type BackupSource = {
  /** The Library's Ingredients, oldest first. */
  ingredients: BackupIngredientV1[];
  /** The Library's Meals, oldest first, each with its items in order. */
  meals: BackupMealV1[];
  /** The Budget with its Meal Slots in dining order, or `null`. */
  budget: BackupBudgetV1 | null;
  /** Every Planned meal, in any order. */
  plannedMeals: {
    /** The day, `YYYY-MM-DD`. */
    date: string;
    /** The Meal Slot it fills. */
    mealSlotId: string;
    /** The planned Meal. */
    mealId: string;
    /** Stored position within its slot; may have gaps. */
    sortOrder: number;
    /** Whether the Owner ticked it off as eaten. */
    eaten: boolean;
  }[];
};
