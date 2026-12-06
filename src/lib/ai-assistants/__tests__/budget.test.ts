import { describe, expect, test } from "vitest";

import { toAssistantBudget } from "@/lib/ai-assistants/budget";
import { assistantBudgetSchema } from "@/lib/ai-assistants/schema";
import { makeGoals, makeMealSlot } from "@test/factories";

describe("toAssistantBudget", () => {
  test("reports the daily targets and each slot's share of them", () => {
    expect(toAssistantBudget(makeGoals())).toEqual({
      calories: 2000,
      proteinPct: 30,
      carbsPct: 40,
      fatPct: 30,
      proteinGrams: 150,
      carbsGrams: 200,
      fatGrams: 67,
      mealSlots: [
        {
          name: "Breakfast",
          percent: 30,
          calories: 600,
          proteinGrams: 45,
          carbsGrams: 60,
          fatGrams: 20,
        },
        {
          name: "Lunch",
          percent: 40,
          calories: 800,
          proteinGrams: 60,
          carbsGrams: 80,
          fatGrams: 27,
        },
        {
          name: "Dinner",
          percent: 30,
          calories: 600,
          proteinGrams: 45,
          carbsGrams: 60,
          fatGrams: 20,
        },
      ],
    });
  });

  test("rounds targets to whole kcal and grams, as the Goals page shows them", () => {
    const budget = toAssistantBudget(
      makeGoals({
        calories: 2155,
        slots: [makeMealSlot({ name: "All day", percent: 33.3 })],
      }),
    );

    expect(budget.calories).toBe(2155);
    expect(budget.mealSlots[0]).toMatchObject({
      percent: 33.3,
      calories: 718,
      proteinGrams: 54,
    });
    expect(assistantBudgetSchema.safeParse(budget).success).toBe(true);
  });

  test("handles a Budget with no Meal Slots", () => {
    expect(toAssistantBudget(makeGoals({ slots: [] })).mealSlots).toEqual([]);
  });
});
