import type { MealTotals } from "@/lib/meals/macros";

/**
 * Calories and macros as every AI assistant tool names them: the same four
 * figures as `MealTotals`, with the grams spelled out as in the Budget.
 */
export type MacroFigures = {
  /** Energy, in kcal. */
  calories: number;
  /** Protein, in g. */
  proteinGrams: number;
  /** Carbohydrates, in g. */
  carbsGrams: number;
  /** Fat, in g. */
  fatGrams: number;
};

/**
 * Names and rounds macro totals for an AI assistant.
 *
 * @param totals Totals as Nutria's domains sum them.
 * @param round How to round each figure: `Math.round` for the whole kcal and
 * grams of a budget, `roundMacro` for the one decimal of a Meal.
 * @returns The four figures, rounded.
 */
export function macroFigures(
  totals: MealTotals,
  round: (value: number) => number,
): MacroFigures {
  return {
    calories: round(totals.calories),
    proteinGrams: round(totals.protein),
    carbsGrams: round(totals.carbs),
    fatGrams: round(totals.fat),
  };
}
