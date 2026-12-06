import { computeMacroBudget, computeSlotBudget } from "@/lib/goals/budget";
import type { Goals } from "@/lib/goals/types";
import type { AssistantBudget } from "./schema";

/**
 * Shapes the Owner's stored goals into the Budget `get_budget` returns:
 * the daily targets and each Meal Slot's share of them. Targets are whole
 * kcal and grams, as the Goals page shows them.
 *
 * @param goals The stored goals, slots in dining order.
 * @returns The Budget, with gram targets from the 4/4/9 rule.
 */
export function toAssistantBudget(goals: Goals): AssistantBudget {
  const daily = computeMacroBudget(goals);

  return {
    calories: Math.round(daily.calories),
    proteinPct: goals.proteinPct,
    carbsPct: goals.carbsPct,
    fatPct: goals.fatPct,
    proteinGrams: Math.round(daily.proteinGrams),
    carbsGrams: Math.round(daily.carbsGrams),
    fatGrams: Math.round(daily.fatGrams),
    mealSlots: goals.slots.map((slot) => {
      const slotBudget = computeSlotBudget(goals, slot.percent);

      return {
        name: slot.name,
        percent: slot.percent,
        calories: Math.round(slotBudget.calories),
        proteinGrams: Math.round(slotBudget.proteinGrams),
        carbsGrams: Math.round(slotBudget.carbsGrams),
        fatGrams: Math.round(slotBudget.fatGrams),
      };
    }),
  };
}
