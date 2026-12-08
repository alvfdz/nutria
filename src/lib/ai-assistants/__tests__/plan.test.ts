import { describe, expect, test } from "vitest";

import {
  planChangeRefusal,
  planRangeError,
  planRangeDays,
  toAssistantDay,
} from "@/lib/ai-assistants/plan";
import {
  assistantDaySchema,
  MAX_PLAN_RANGE_DAYS,
} from "@/lib/ai-assistants/schema";
import {
  PlanDayPassedError,
  PlannedMealEatenError,
  PlannedMealNotFoundError,
  PlannedMealNotTodayError,
  PlanTargetNotFoundError,
} from "@/lib/plan/errors";
import { summarizeDay } from "@/lib/plan/today";
import { buildDay } from "@/lib/plan/views";
import {
  makeGoals,
  makeIngredient,
  makeMeal,
  makePlannedMeal,
} from "@test/factories";

const TODAY = "2026-10-13";

/**
 * A Meal of one Ingredient whose 100 g deliver exactly the given macros.
 *
 * @param id The Meal's id.
 * @param calories Its kcal.
 * @param protein Its protein, in g.
 */
function mealOf(id: string, calories: number, protein = 0) {
  return makeMeal({
    id,
    name: `Meal ${id}`,
    items: [
      {
        id: `${id}-item`,
        ingredientId: `${id}-ingredient`,
        grams: 100,
        sortOrder: 0,
        ingredient: makeIngredient({
          id: `${id}-ingredient`,
          caloriesPer100g: calories,
          proteinPer100g: protein,
          carbsPer100g: 0,
          fatPer100g: 0,
        }),
      },
    ],
  });
}

describe("toAssistantDay", () => {
  test("lists each Meal Slot's Planned meals with their tick and macros", () => {
    const goals = makeGoals();
    const plans = [
      makePlannedMeal({
        id: "p1",
        meal: mealOf("a", 400.04, 30),
        eaten: true,
      }),
      makePlannedMeal({
        id: "p2",
        mealSlotId: "meal-slot-2",
        meal: mealOf("b", 600),
      }),
    ];

    const day = toAssistantDay(goals, plans, TODAY, TODAY);

    expect(day.date).toBe(TODAY);
    expect(day.isToday).toBe(true);
    expect(day.mealSlots.map((slot) => slot.name)).toEqual([
      "Breakfast",
      "Lunch",
      "Dinner",
    ]);
    expect(day.mealSlots[0]).toMatchObject({
      mealSlotId: "meal-slot-1",
      plannedMeals: [
        {
          plannedMealId: "p1",
          mealId: "a",
          name: "Meal a",
          eaten: true,
          calories: 400,
          proteinGrams: 30,
          carbsGrams: 0,
          fatGrams: 0,
        },
      ],
    });
    expect(day.mealSlots[1].plannedMeals).toMatchObject([
      { plannedMealId: "p2", eaten: false, calories: 600 },
    ]);
    expect(day.mealSlots[2].plannedMeals).toEqual([]);
    expect(assistantDaySchema.safeParse(day).success).toBe(true);
  });

  test("takes the eaten Planned meals, then all of them, off each budget", () => {
    const goals = makeGoals();
    const plans = [
      makePlannedMeal({ id: "p1", meal: mealOf("a", 400, 30), eaten: true }),
      makePlannedMeal({
        id: "p2",
        mealSlotId: "meal-slot-2",
        meal: mealOf("b", 600, 20),
      }),
    ];

    const day = toAssistantDay(goals, plans, TODAY, TODAY);

    expect(day.target).toEqual({
      calories: 2000,
      proteinGrams: 150,
      carbsGrams: 200,
      fatGrams: 67,
    });
    expect(day.eaten).toEqual({
      calories: 400,
      proteinGrams: 30,
      carbsGrams: 0,
      fatGrams: 0,
    });
    expect(day.stillPlanned).toMatchObject({ calories: 600, proteinGrams: 20 });
    expect(day.remainingAfterEaten).toEqual({
      calories: 1600,
      proteinGrams: 120,
      carbsGrams: 200,
      fatGrams: 67,
    });
    expect(day.remainingAfterPlan).toEqual({
      calories: 1000,
      proteinGrams: 100,
      carbsGrams: 200,
      fatGrams: 67,
    });
    expect(day.mealSlots[0]).toMatchObject({
      target: { calories: 600, proteinGrams: 45 },
      eaten: { calories: 400, proteinGrams: 30 },
      remainingAfterEaten: { calories: 200, proteinGrams: 15 },
      remainingAfterPlan: { calories: 200, proteinGrams: 15 },
    });
    expect(day.mealSlots[1]).toMatchObject({
      target: { calories: 800 },
      eaten: { calories: 0 },
      stillPlanned: { calories: 600 },
      remainingAfterEaten: { calories: 800 },
      remainingAfterPlan: { calories: 200 },
    });
  });

  test("matches the Today page's figures for the same data", () => {
    const goals = makeGoals({ calories: 2155 });
    const plans = [
      makePlannedMeal({
        id: "p1",
        meal: mealOf("a", 333.3, 21.7),
        eaten: true,
      }),
      makePlannedMeal({
        id: "p2",
        meal: mealOf("b", 120.6, 8.4),
        eaten: true,
        sortOrder: 1,
      }),
      makePlannedMeal({
        id: "p3",
        mealSlotId: "meal-slot-3",
        meal: mealOf("c", 900),
      }),
    ];

    const day = toAssistantDay(goals, plans, TODAY, TODAY);
    const todayPage = summarizeDay(buildDay(goals, plans, TODAY, TODAY));

    const budget = todayPage.targetCalories;

    expect(day.remainingAfterEaten.calories).toBe(todayPage.caloriesLeft);
    expect(day.target.calories).toBe(budget);
    expect(day.eaten).toMatchObject({
      calories: Math.round(todayPage.eaten.calories),
      proteinGrams: Math.round(todayPage.eaten.protein),
    });
    expect(day.stillPlanned).toMatchObject({
      calories: Math.round(todayPage.stillPlanned.calories),
      proteinGrams: Math.round(todayPage.stillPlanned.protein),
    });
    // The Today page shows each macro eaten against the day's target.
    const target = buildDay(goals, plans, TODAY, TODAY).budget!;
    expect(day.remainingAfterEaten).toEqual({
      calories: Math.round(target.calories - todayPage.eaten.calories),
      proteinGrams: Math.round(target.proteinGrams - todayPage.eaten.protein),
      carbsGrams: Math.round(target.carbsGrams - todayPage.eaten.carbs),
      fatGrams: Math.round(target.fatGrams - todayPage.eaten.fat),
    });
  });

  test("leaves the same room in a slot as the swap picker counts", () => {
    const goals = makeGoals();
    const plans = [
      makePlannedMeal({ id: "p1", meal: mealOf("a", 250.4, 20), eaten: true }),
      makePlannedMeal({ id: "p2", meal: mealOf("b", 150.3, 5), sortOrder: 1 }),
    ];

    const day = toAssistantDay(goals, plans, TODAY, TODAY);
    const slot = buildDay(goals, plans, TODAY, TODAY).slots[0];

    expect(day.mealSlots[0].remainingAfterPlan.calories).toBe(
      Math.round(slot.target.calories - slot.totals.calories),
    );
  });

  test("counts each Meal Slot by the same rules as the day", () => {
    const goals = makeGoals();
    const plans = [
      makePlannedMeal({ id: "p1", meal: mealOf("a", 250, 20), eaten: true }),
      makePlannedMeal({
        id: "p2",
        meal: mealOf("b", 150, 5),
        sortOrder: 1,
      }),
      makePlannedMeal({
        id: "p3",
        mealSlotId: "meal-slot-3",
        meal: mealOf("c", 700, 40),
        eaten: true,
      }),
    ];

    const day = toAssistantDay(goals, plans, TODAY, TODAY);
    const slotsEaten = day.mealSlots.reduce(
      (sum, slot) => sum + slot.eaten.calories,
      0,
    );

    expect(slotsEaten).toBe(day.eaten.calories);
    expect(day.mealSlots[0]).toMatchObject({
      eaten: { calories: 250, proteinGrams: 20 },
      stillPlanned: { calories: 150, proteinGrams: 5 },
      remainingAfterEaten: { calories: 350, proteinGrams: 25 },
      remainingAfterPlan: { calories: 200, proteinGrams: 20 },
    });
    expect(day.mealSlots[2].remainingAfterEaten).toMatchObject({
      calories: -100,
      proteinGrams: 5,
    });
  });

  test("reports what is left as negative once over", () => {
    const day = toAssistantDay(
      makeGoals(),
      [makePlannedMeal({ meal: mealOf("a", 700), eaten: true })],
      TODAY,
      TODAY,
    );

    expect(day.mealSlots[0].remainingAfterEaten.calories).toBe(-100);
    expect(day.remainingAfterEaten.calories).toBe(1300);
  });

  test("leaves out Planned meals of other days", () => {
    const day = toAssistantDay(
      makeGoals(),
      [makePlannedMeal({ date: "2026-10-14" })],
      TODAY,
      TODAY,
    );

    expect(day.mealSlots.flatMap((slot) => slot.plannedMeals)).toEqual([]);
    expect(day.remainingAfterEaten.calories).toBe(2000);
    expect(day.remainingAfterPlan.calories).toBe(2000);
  });

  test("marks a day other than today", () => {
    expect(toAssistantDay(makeGoals(), [], "2026-10-14", TODAY).isToday).toBe(
      false,
    );
  });
});

describe("planRangeError", () => {
  test("accepts a single day", () => {
    expect(planRangeError(TODAY, TODAY)).toBeNull();
  });

  test(`accepts a range of ${MAX_PLAN_RANGE_DAYS} days`, () => {
    expect(planRangeError("2026-10-01", "2026-10-31")).toBeNull();
  });

  test("refuses a range that ends before it starts", () => {
    expect(planRangeError("2026-10-14", "2026-10-13")).toMatch(
      /2026-10-13.*before.*2026-10-14/,
    );
  });

  test(`refuses a range longer than ${MAX_PLAN_RANGE_DAYS} days`, () => {
    expect(planRangeError("2026-10-01", "2026-11-01")).toMatch(
      /32 days.*at most 31/,
    );
  });
});

describe("planRangeDays", () => {
  test("lists every day of the range, ends included", () => {
    expect(planRangeDays("2026-10-30", "2026-11-02")).toEqual([
      "2026-10-30",
      "2026-10-31",
      "2026-11-01",
      "2026-11-02",
    ]);
  });

  test("lists one day for a one-day range", () => {
    expect(planRangeDays(TODAY, TODAY)).toEqual([TODAY]);
  });
});

describe("planChangeRefusal", () => {
  const today = "2026-10-13";

  test("names the passed day and today for a locked day", () => {
    const text = planChangeRefusal(new PlanDayPassedError("2026-10-12"), today);

    expect(text).toContain("2026-10-12 has passed");
    expect(text).toContain(`today (${today}) or later`);
  });

  test("names the meal's day and today when it can't be ticked", () => {
    const text = planChangeRefusal(
      new PlannedMealNotTodayError("2026-10-14"),
      today,
    );

    expect(text).toContain("on 2026-10-14");
    expect(text).toContain(`today's (${today})`);
  });

  test("points at the plan for an unknown Planned meal, without its id", () => {
    const text = planChangeRefusal(new PlannedMealNotFoundError("abc"), today);

    expect(text).toContain("no Planned meal with that id");
    expect(text).toContain("get_day");
    expect(text).not.toContain("abc");
  });

  test.each([
    ["meal", "no Meal with that id", "list_meals"],
    ["slot", "no Meal Slot with that id", "get_day"],
  ] as const)("points the way for an unknown %s", (target, what, where) => {
    const text = planChangeRefusal(
      new PlanTargetNotFoundError(target, "abc"),
      today,
    );

    expect(text).toContain(what);
    expect(text).toContain(where);
  });

  test.each([
    ["another plan error", new PlannedMealEatenError("abc")],
    ["any other error", new Error("database down")],
    ["a thrown value", "oops"],
  ])("leaves %s to the caller", (_label, error) => {
    expect(planChangeRefusal(error, today)).toBeNull();
  });
});
