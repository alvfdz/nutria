import { describe, expect, test } from "vitest";

import { BackupReferenceError } from "@/lib/backup/errors";
import { backupFileName, writeBackup } from "@/lib/backup/format";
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
    ).toThrow(new BackupReferenceError("Meal item points at an Ingredient"));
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
    ).toThrow("Planned meal points at a Meal Slot outside the Backup");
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
