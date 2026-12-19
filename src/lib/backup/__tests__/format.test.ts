import { describe, expect, test } from "vitest";

import {
  BackupDuplicateIdError,
  BackupFormatError,
  BackupInvalidError,
  BackupReferenceError,
  BackupVersionError,
} from "@/lib/backup/errors";
import { backupFileName, readBackup, writeBackup } from "@/lib/backup/format";
import type { BackupSource } from "@/lib/backup/types";

const CREATED_AT = new Date("2026-12-12T09:30:00.000Z");
const meta = { createdAt: CREATED_AT, appVersion: "0.2.1" };

const OATS = "9f1c1f9e-0000-4000-8000-000000000001";
const MILK = "9f1c1f9e-0000-4000-8000-000000000002";
const BOWL = "8e2c1f9e-0000-4000-8000-000000000001";
const SHAKE = "8e2c1f9e-0000-4000-8000-000000000002";
const BREAKFAST = "7d3c1f9e-0000-4000-8000-000000000001";
const LUNCH = "7d3c1f9e-0000-4000-8000-000000000002";

/** A Library, Budget and plan as the repository would read them. */
function source(overrides: Partial<BackupSource> = {}): BackupSource {
  return {
    ingredients: [
      {
        id: OATS,
        name: "Oats",
        caloriesPer100g: 389,
        proteinPer100g: 16.9,
        carbsPer100g: 66.3,
        fatPer100g: 6.9,
      },
      {
        id: MILK,
        name: "Milk",
        caloriesPer100g: 64,
        proteinPer100g: 3.4,
        carbsPer100g: 4.8,
        fatPer100g: 3.6,
      },
    ],
    meals: [
      {
        id: BOWL,
        name: "Oatmeal bowl",
        items: [
          { ingredientId: MILK, grams: 250 },
          { ingredientId: OATS, grams: 80 },
        ],
      },
      { id: SHAKE, name: "Shake", items: [{ ingredientId: MILK, grams: 300 }] },
    ],
    budget: {
      calories: 2200,
      proteinPct: 30,
      carbsPct: 45,
      fatPct: 25,
      slots: [
        { id: LUNCH, name: "Lunch", percent: 60 },
        { id: BREAKFAST, name: "Breakfast", percent: 40 },
      ],
    },
    plannedMeals: [],
    ...overrides,
  };
}

describe("writeBackup", () => {
  test("writes the version-1 header and the Owner's data", () => {
    const backup = writeBackup(
      source({
        plannedMeals: [
          {
            date: "2026-12-01",
            mealSlotId: LUNCH,
            mealId: BOWL,
            sortOrder: 0,
            eaten: true,
          },
        ],
      }),
      meta,
    );

    expect(backup).toEqual({
      format: "nutria-backup",
      version: 1,
      createdAt: "2026-12-12T09:30:00.000Z",
      appVersion: "0.2.1",
      ingredients: [
        {
          id: "ingredient-1",
          name: "Oats",
          caloriesPer100g: 389,
          proteinPer100g: 16.9,
          carbsPer100g: 66.3,
          fatPer100g: 6.9,
        },
        {
          id: "ingredient-2",
          name: "Milk",
          caloriesPer100g: 64,
          proteinPer100g: 3.4,
          carbsPer100g: 4.8,
          fatPer100g: 3.6,
        },
      ],
      meals: [
        {
          id: "meal-1",
          name: "Oatmeal bowl",
          items: [
            { ingredientId: "ingredient-2", grams: 250 },
            { ingredientId: "ingredient-1", grams: 80 },
          ],
        },
        {
          id: "meal-2",
          name: "Shake",
          items: [{ ingredientId: "ingredient-2", grams: 300 }],
        },
      ],
      budget: {
        calories: 2200,
        proteinPct: 30,
        carbsPct: 45,
        fatPct: 25,
        slots: [
          { id: "slot-1", name: "Lunch", percent: 60 },
          { id: "slot-2", name: "Breakfast", percent: 40 },
        ],
      },
      plannedMeals: [
        {
          date: "2026-12-01",
          slotId: "slot-1",
          mealId: "meal-1",
          order: 0,
          eaten: true,
        },
      ],
    });
  });

  test("keeps none of the database's ids, so they only link the file's own records", () => {
    const text = JSON.stringify(
      writeBackup(
        source({
          plannedMeals: [
            {
              date: "2026-12-01",
              mealSlotId: BREAKFAST,
              mealId: SHAKE,
              sortOrder: 0,
              eaten: false,
            },
          ],
        }),
        meta,
      ),
    );

    for (const id of [OATS, MILK, BOWL, SHAKE, BREAKFAST, LUNCH]) {
      expect(text).not.toContain(id);
    }
  });

  test("writes an empty Library, no Budget and no Planned meals", () => {
    expect(
      writeBackup(
        { ingredients: [], meals: [], budget: null, plannedMeals: [] },
        meta,
      ),
    ).toEqual({
      format: "nutria-backup",
      version: 1,
      createdAt: "2026-12-12T09:30:00.000Z",
      appVersion: "0.2.1",
      ingredients: [],
      meals: [],
      budget: null,
      plannedMeals: [],
    });
  });

  test("orders Planned meals by day, then the slots' dining order, then their order within the slot", () => {
    const backup = writeBackup(
      source({
        plannedMeals: [
          // Stored positions can have gaps once meals were removed.
          {
            date: "2026-12-02",
            mealSlotId: BREAKFAST,
            mealId: SHAKE,
            sortOrder: 5,
            eaten: false,
          },
          {
            date: "2026-12-02",
            mealSlotId: LUNCH,
            mealId: BOWL,
            sortOrder: 0,
            eaten: false,
          },
          {
            date: "2026-12-02",
            mealSlotId: BREAKFAST,
            mealId: BOWL,
            sortOrder: 2,
            eaten: false,
          },
          {
            date: "2025-11-30",
            mealSlotId: BREAKFAST,
            mealId: BOWL,
            sortOrder: 0,
            eaten: true,
          },
        ],
      }),
      meta,
    );

    expect(backup.plannedMeals).toEqual([
      {
        date: "2025-11-30",
        slotId: "slot-2",
        mealId: "meal-1",
        order: 0,
        eaten: true,
      },
      {
        date: "2026-12-02",
        slotId: "slot-1",
        mealId: "meal-1",
        order: 0,
        eaten: false,
      },
      {
        date: "2026-12-02",
        slotId: "slot-2",
        mealId: "meal-1",
        order: 0,
        eaten: false,
      },
      {
        date: "2026-12-02",
        slotId: "slot-2",
        mealId: "meal-2",
        order: 1,
        eaten: false,
      },
    ]);
  });

  test("keeps the same Meal planned twice in one slot as two entries", () => {
    const backup = writeBackup(
      source({
        plannedMeals: [1, 0].map((sortOrder) => ({
          date: "2026-12-02",
          mealSlotId: LUNCH,
          mealId: SHAKE,
          sortOrder,
          eaten: sortOrder === 0,
        })),
      }),
      meta,
    );

    expect(
      backup.plannedMeals.map(({ order, eaten }) => [order, eaten]),
    ).toEqual([
      [0, true],
      [1, false],
    ]);
  });

  test("writes only the format's fields, whatever else the source carries", () => {
    const [oats] = source().ingredients;
    const backup = writeBackup(
      source({
        ingredients: [{ ...oats, userId: "user-1" } as typeof oats],
        meals: [],
      }),
      meta,
    );

    expect(Object.keys(backup.ingredients[0]).sort()).toEqual([
      "caloriesPer100g",
      "carbsPer100g",
      "fatPer100g",
      "id",
      "name",
      "proteinPer100g",
    ]);
  });

  test("round-trips through JSON unchanged", () => {
    const backup = writeBackup(source(), meta);

    expect(JSON.parse(JSON.stringify(backup))).toEqual(backup);
  });

  test("refuses a Meal item whose Ingredient is not in the Library", () => {
    expect(() =>
      writeBackup(
        source({
          meals: [
            {
              id: BOWL,
              name: "Oatmeal bowl",
              items: [{ ingredientId: "missing", grams: 80 }],
            },
          ],
        }),
        meta,
      ),
    ).toThrow(new BackupReferenceError("Meal item", "ingredient"));
  });

  test("refuses a Planned meal whose Meal or Meal Slot is not in the file", () => {
    const planned = {
      date: "2026-12-02",
      mealSlotId: LUNCH,
      mealId: BOWL,
      sortOrder: 0,
      eaten: false,
    };

    expect(() =>
      writeBackup(
        source({ plannedMeals: [{ ...planned, mealId: "missing" }] }),
        meta,
      ),
    ).toThrow(BackupReferenceError);
    expect(() =>
      writeBackup(source({ budget: null, plannedMeals: [planned] }), meta),
    ).toThrow(new BackupReferenceError("Planned meal", "meal slot"));
  });
});

describe("readBackup", () => {
  /** A Backup file as a plain object, so a test can break any part of it. */
  function file(overrides: Record<string, unknown> = {}) {
    return {
      format: "nutria-backup",
      version: 1,
      createdAt: "2026-12-12T09:30:00.000Z",
      appVersion: "0.2.1",
      ingredients: [
        {
          id: "ingredient-1",
          name: "Oats",
          caloriesPer100g: 389,
          proteinPer100g: 16.9,
          carbsPer100g: 66.3,
          fatPer100g: 6.9,
        },
      ],
      meals: [
        {
          id: "meal-1",
          name: "Oatmeal bowl",
          items: [{ ingredientId: "ingredient-1", grams: 80 }],
        },
      ],
      budget: {
        calories: 2200,
        proteinPct: 30,
        carbsPct: 45,
        fatPct: 25,
        slots: [
          { id: "slot-1", name: "Lunch", percent: 60 },
          { id: "slot-2", name: "Breakfast", percent: 40 },
        ],
      },
      plannedMeals: [
        {
          date: "2025-01-31",
          slotId: "slot-2",
          mealId: "meal-1",
          order: 0,
          eaten: true,
        },
      ],
      ...overrides,
    };
  }

  /** Reads an object as if it had been uploaded. */
  const read = (value: unknown) => readBackup(JSON.stringify(value));

  test("gives back what was written: items, slots and Planned meals in order, past days and eaten ticks", () => {
    const backup = writeBackup(
      source({
        plannedMeals: [
          {
            date: "2026-12-30",
            mealSlotId: LUNCH,
            mealId: SHAKE,
            sortOrder: 4,
            eaten: false,
          },
          {
            date: "2026-12-30",
            mealSlotId: LUNCH,
            mealId: BOWL,
            sortOrder: 1,
            eaten: false,
          },
          {
            date: "2024-02-29",
            mealSlotId: BREAKFAST,
            mealId: BOWL,
            sortOrder: 0,
            eaten: true,
          },
        ],
      }),
      meta,
    );

    expect(readBackup(JSON.stringify(backup, null, 2))).toEqual({
      ingredients: backup.ingredients,
      meals: backup.meals,
      budget: backup.budget,
      plannedMeals: backup.plannedMeals,
    });
  });

  test("gives back an empty Library, no Budget and no Planned meals", () => {
    const empty = {
      ingredients: [],
      meals: [],
      budget: null,
      plannedMeals: [],
    };

    expect(read(writeBackup(empty, meta))).toEqual(empty);
  });

  test("reads a version-1 file, ignoring when and by which release it was made", () => {
    const { ingredients, meals, budget, plannedMeals } = file();

    expect(read(file({ createdAt: undefined, appVersion: 7 }))).toEqual({
      ingredients,
      meals,
      budget,
      plannedMeals,
    });
  });

  test("reads a missing Budget as none", () => {
    expect(
      read(file({ budget: undefined, plannedMeals: [] })).budget,
    ).toBeNull();
  });

  test.each([
    ["an empty file", ""],
    ["text that isn't JSON", "Oats, 80 g"],
    ["JSON cut short", '{"format": "nutria-backup", "version": 1'],
    ["JSON that isn't an object", "[]"],
    ["null", "null"],
    ["another kind of JSON file", '{"name": "nutria", "version": 1}'],
    ["another format", JSON.stringify(file({ format: "other-backup" }))],
  ])("refuses %s as not a Backup", (_what, text) => {
    expect(() => readBackup(text)).toThrow(BackupFormatError);
  });

  test.each([
    ["missing", undefined],
    ["null", null],
    ["a string", "1"],
    ["fractional", 1.5],
    ["zero", 0],
    ["negative", -1],
  ])("refuses a version that is %s", (_what, version) => {
    expect(() => read(file({ version }))).toThrow(BackupFormatError);
  });

  test("refuses a newer version before looking at what it holds", () => {
    expect(() =>
      read({ format: "nutria-backup", version: 2, somethingNew: true }),
    ).toThrow(new BackupVersionError(2));
  });

  const [oats] = file().ingredients;
  const [bowl] = file().meals;
  const { budget } = file();
  const [planned] = file().plannedMeals;

  /** What reading the file throws. */
  function failure(overrides: Record<string, unknown>): unknown {
    try {
      read(file(overrides));
    } catch (error) {
      return error;
    }
    return undefined;
  }

  const NUL = "\u0000";
  const [item] = bowl.items;
  const [lunch, breakfast] = budget.slots;

  test.each<[string, Record<string, unknown>, string, string]>([
    [
      "no Ingredients list",
      { ingredients: undefined },
      "Backup",
      "“ingredients” must be a list",
    ],
    ["no Meals list", { meals: undefined }, "Backup", "“meals” must be a list"],
    [
      "no Planned meals list",
      { plannedMeals: undefined },
      "Backup",
      "“plannedMeals” must be a list",
    ],
    [
      "a record that isn't an object",
      { ingredients: [oats, 7] },
      "Ingredient 2",
      "it isn't written the way Nutria writes it",
    ],
    [
      "a negative macro",
      { ingredients: [{ ...oats, fatPer100g: -1 }] },
      "Ingredient “Oats”",
      "fat cannot be negative",
    ],
    [
      "a missing macro",
      { ingredients: [{ ...oats, caloriesPer100g: undefined }] },
      "Ingredient “Oats”",
      "calories is required",
    ],
    [
      "an empty Ingredient name",
      { ingredients: [oats, { ...oats, name: " " }] },
      "Ingredient 2",
      "name is required",
    ],
    [
      "an Ingredient name with a NUL character",
      { ingredients: [{ ...oats, name: `Oa${NUL}ts` }] },
      "Ingredient “Oats”",
      "the name holds a character that can't be saved (U+0000)",
    ],
    [
      "an Ingredient without an id",
      { ingredients: [{ ...oats, id: "" }] },
      "Ingredient “Oats”",
      "“id” must be a text that isn't empty",
    ],
    [
      "a too-long Meal name, which the message cuts short",
      { meals: [{ ...bowl, name: "M".repeat(81) }] },
      `Meal “${"M".repeat(80)}…”`,
      "keep the name under 80 characters",
    ],
    [
      "a Meal name with a NUL character and nothing else",
      { meals: [{ ...bowl, name: NUL }] },
      "Meal 1",
      "the name holds a character that can't be saved (U+0000)",
    ],
    [
      "a Meal with no items",
      { meals: [{ ...bowl, items: [] }] },
      "Meal “Oatmeal bowl”",
      "add at least one ingredient",
    ],
    [
      "a Meal without an items list",
      { meals: [{ ...bowl, items: undefined }] },
      "Meal “Oatmeal bowl”",
      "“items” must be a list",
    ],
    [
      "a Meal item of 0 grams",
      { meals: [{ ...bowl, items: [item, { ...item, grams: 0 }] }] },
      "Meal “Oatmeal bowl”, item 2",
      "grams must be greater than 0",
    ],
    [
      "a Meal item without an Ingredient",
      { meals: [{ ...bowl, items: [{ grams: 80 }] }] },
      "Meal “Oatmeal bowl”, item 1",
      "“ingredientId” must be a text that isn't empty",
    ],
    [
      "a Budget that isn't an object",
      { budget: "2200" },
      "Budget",
      "it isn't written the way Nutria writes it",
    ],
    [
      "a Budget with no Meal Slots",
      { budget: { ...budget, slots: [] } },
      "Budget",
      "add at least one meal slot",
    ],
    [
      "Meal Slot shares that don't add up to 100",
      { budget: { ...budget, slots: [lunch] } },
      "Budget",
      "meal shares must add up to 100% (currently 60%)",
    ],
    [
      "macro percentages that don't add up to 100",
      { budget: { ...budget, proteinPct: 50 } },
      "Budget",
      "protein, carbs and fat must add up to 100% (currently 120%)",
    ],
    [
      "a negative Meal Slot share",
      { budget: { ...budget, slots: [lunch, { ...breakfast, percent: -1 }] } },
      "Meal slot “Breakfast”",
      "meal share cannot be negative",
    ],
    [
      "a Meal Slot name with a NUL character",
      { budget: { ...budget, slots: [{ ...lunch, name: `Lunch${NUL}` }] } },
      "Meal slot “Lunch”",
      "the name holds a character that can't be saved (U+0000)",
    ],
    [
      "a Meal Slot without an id",
      { budget: { ...budget, slots: [{ name: "Lunch", percent: 100 }] } },
      "Meal slot “Lunch”",
      "“id” must be a text that isn't empty",
    ],
    [
      "a day that doesn't exist",
      { plannedMeals: [{ ...planned, date: "2026-02-31" }] },
      "Planned meal on 2026-02-31",
      "the date must be a real day, written as YYYY-MM-DD",
    ],
    [
      "a missing date",
      { plannedMeals: [planned, { ...planned, date: undefined }] },
      "Planned meal 2",
      "the date must be a real day, written as YYYY-MM-DD",
    ],
    [
      "a negative order",
      { plannedMeals: [{ ...planned, order: -1 }] },
      "Planned meal on 2025-01-31",
      "“order” must be a whole number from 0 to 2147483647",
    ],
    [
      "an order the database can't hold",
      { plannedMeals: [{ ...planned, order: 2 ** 31 }] },
      "Planned meal on 2025-01-31",
      "“order” must be a whole number from 0 to 2147483647",
    ],
    [
      "an eaten tick that isn't true or false",
      { plannedMeals: [{ ...planned, eaten: "yes" }] },
      "Planned meal on 2025-01-31",
      "“eaten” must be true or false",
    ],
  ])("refuses %s, naming it", (_what, overrides, record, problem) => {
    const error = failure(overrides);

    expect(error).toBeInstanceOf(BackupInvalidError);
    expect(error).toMatchObject({ record, problem });
  });

  test.each<[string, Record<string, unknown>, string, string]>([
    [
      "a Meal item whose Ingredient",
      {
        meals: [{ ...bowl, items: [item, { ...item, ingredientId: "gone" }] }],
      },
      "Meal “Oatmeal bowl”, item 2",
      "its ingredient is not in this backup",
    ],
    [
      "a Planned meal whose Meal",
      { plannedMeals: [{ ...planned, mealId: "gone" }] },
      "Planned meal on 2025-01-31",
      "its meal is not in this backup",
    ],
    [
      "a Planned meal whose Meal Slot",
      { plannedMeals: [{ ...planned, slotId: "gone" }] },
      "Planned meal on 2025-01-31",
      "its meal slot is not in this backup",
    ],
    [
      "a Planned meal, with no Budget, whose Meal Slot",
      { budget: null },
      "Planned meal on 2025-01-31",
      "its meal slot is not in this backup",
    ],
  ])("refuses %s is not in the file", (_what, overrides, record, problem) => {
    const error = failure(overrides);

    expect(error).toBeInstanceOf(BackupReferenceError);
    expect(error).toMatchObject({ record, problem });
  });

  test.each<[string, Record<string, unknown>, string, string]>([
    [
      "Ingredients",
      { ingredients: [oats, { ...oats, name: "Milk" }] },
      "Ingredient “Milk”",
      "another ingredient has the same id",
    ],
    [
      "Meals",
      { meals: [bowl, { ...bowl, name: "Shake" }] },
      "Meal “Shake”",
      "another meal has the same id",
    ],
    [
      "Meal Slots",
      { budget: { ...budget, slots: [lunch, { ...breakfast, id: lunch.id }] } },
      "Meal slot “Breakfast”",
      "another meal slot has the same id",
    ],
  ])("refuses two %s with the same id", (_what, overrides, record, problem) => {
    const error = failure(overrides);

    expect(error).toBeInstanceOf(BackupDuplicateIdError);
    expect(error).toMatchObject({ record, problem });
  });

  test("accepts the same id on records of different kinds", () => {
    const backup = file({
      ingredients: [{ ...oats, id: "1" }],
      meals: [{ ...bowl, id: "1", items: [{ ...item, ingredientId: "1" }] }],
      budget: {
        ...budget,
        slots: [{ ...lunch, id: "1", percent: 100 }],
      },
      plannedMeals: [{ ...planned, mealId: "1", slotId: "1" }],
    });

    expect(read(backup).plannedMeals).toHaveLength(1);
  });
});

describe("backupFileName", () => {
  test("names the file after the local day and time it was made", () => {
    expect(backupFileName(new Date(2026, 11, 3, 23, 59, 58))).toBe(
      "nutria-backup-2026-12-03-235958.json",
    );
  });

  test("pads single-digit hours, minutes and seconds", () => {
    expect(backupFileName(new Date(2026, 0, 5, 7, 4, 9))).toBe(
      "nutria-backup-2026-01-05-070409.json",
    );
  });

  test("starts the day at midnight", () => {
    expect(backupFileName(new Date(2026, 11, 3, 0, 0, 0))).toBe(
      "nutria-backup-2026-12-03-000000.json",
    );
  });
});
