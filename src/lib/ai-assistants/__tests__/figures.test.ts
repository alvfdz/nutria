import { describe, expect, test } from "vitest";

import { macroFigures } from "@/lib/ai-assistants/figures";
import { roundMacro } from "@/lib/ingredients/format";

const totals = { calories: 311.24, protein: 13.52, carbs: 53.04, fat: 5.5 };

describe("macroFigures", () => {
  test("names the grams and rounds to whole numbers", () => {
    expect(macroFigures(totals, Math.round)).toEqual({
      calories: 311,
      proteinGrams: 14,
      carbsGrams: 53,
      fatGrams: 6,
    });
  });

  test("rounds to one decimal", () => {
    expect(macroFigures(totals, roundMacro)).toEqual({
      calories: 311.2,
      proteinGrams: 13.5,
      carbsGrams: 53,
      fatGrams: 5.5,
    });
  });
});
