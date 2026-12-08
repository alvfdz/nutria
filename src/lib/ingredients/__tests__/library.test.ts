import { describe, expect, test } from "vitest";

import {
  filterIngredients,
  findSimilarIngredients,
  formatMealList,
  sortIngredients,
} from "@/lib/ingredients/library";
import { makeIngredient } from "@test/factories";

const oats = makeIngredient({
  id: "oats",
  name: "Rolled oats",
  proteinPer100g: 13,
});
const ham = makeIngredient({ id: "ham", name: "Jamón", proteinPer100g: 30 });
const cod = makeIngredient({ id: "cod", name: "cod", proteinPer100g: 13 });

const names = (list: { name: string }[]) => list.map(({ name }) => name);

describe("filterIngredients", () => {
  test("keeps everything for a blank query", () => {
    expect(filterIngredients([oats, ham], "   ")).toEqual([oats, ham]);
  });

  test("ignores case and surrounding space", () => {
    expect(filterIngredients([oats, ham], "  OATS ")).toEqual([oats]);
  });

  test("ignores accents in both directions", () => {
    expect(filterIngredients([oats, ham], "jamon")).toEqual([ham]);
    expect(
      filterIngredients([makeIngredient({ name: "Jamon" })], "jamón"),
    ).toHaveLength(1);
  });

  test("returns nothing when no name matches", () => {
    expect(filterIngredients([oats, ham], "tofu")).toEqual([]);
  });
});

describe("sortIngredients", () => {
  test("keeps the given order without a sort", () => {
    expect(sortIngredients([oats, ham], null)).toEqual([oats, ham]);
  });

  test("sorts names ignoring case", () => {
    expect(
      names(
        sortIngredients([oats, ham, cod], { key: "name", direction: "asc" }),
      ),
    ).toEqual(["cod", "Jamón", "Rolled oats"]);
  });

  test("sorts numbers both ways", () => {
    expect(
      names(
        sortIngredients([oats, ham], {
          key: "proteinPer100g",
          direction: "desc",
        }),
      )[0],
    ).toBe("Jamón");
    expect(
      names(
        sortIngredients([ham, oats], {
          key: "proteinPer100g",
          direction: "asc",
        }),
      )[0],
    ).toBe("Rolled oats");
  });

  test("breaks a tie by name in either direction", () => {
    for (const direction of ["asc", "desc"] as const) {
      expect(
        names(
          sortIngredients([oats, cod], { key: "proteinPer100g", direction }),
        ),
      ).toEqual(["cod", "Rolled oats"]);
    }
  });

  test("does not change the array it is given", () => {
    const list = [oats, cod];
    sortIngredients(list, { key: "name", direction: "asc" });

    expect(list).toEqual([oats, cod]);
  });
});

describe("formatMealList", () => {
  test.each([
    [[], ""],
    [["Stew"], "Stew"],
    [["Stew", "Soup"], "Stew and Soup"],
    [["Stew", "Soup", "Salad"], "Stew, Soup and Salad"],
    [["Stew", "Soup", "Salad", "Rice"], "Stew, Soup, Salad and 1 more"],
    [["A", "B", "C", "D", "E"], "A, B, C and 2 more"],
  ])("formats %j", (meals, expected) => {
    expect(formatMealList(meals)).toBe(expected);
  });
});

describe("findSimilarIngredients", () => {
  const breast = makeIngredient({ id: "breast", name: "Chicken breast, raw" });
  const thigh = makeIngredient({ id: "thigh", name: "Chicken thigh" });
  const yogurt = makeIngredient({ id: "yogurt", name: "Greek yogurt (Fage)" });
  const oil = makeIngredient({ id: "oil", name: "Olive oil (Fage)" });
  const rice = makeIngredient({ id: "rice", name: "Rice" });
  const library = [breast, thigh, yogurt, oil, rice, ham];

  test("finds a name whose words the other holds, either way round", () => {
    expect(names(findSimilarIngredients("rice", library))).toEqual(["Rice"]);
    expect(
      names(findSimilarIngredients("Brown rice, cooked", library)),
    ).toEqual(["Rice"]);
  });

  test("ignores case, accents and plurals", () => {
    expect(names(findSimilarIngredients("CHICKEN BREASTS", library))).toEqual([
      "Chicken breast, raw",
    ]);
    expect(names(findSimilarIngredients("Jamon serrano", library))).toEqual([
      "Jamón",
    ]);
  });

  test("leaves out names that share only some words", () => {
    expect(findSimilarIngredients("Chicken wings", library)).toEqual([]);
    expect(
      findSimilarIngredients("Leche entera", [
        makeIngredient({ name: "Leche semidesnatada" }),
      ]),
    ).toEqual([]);
  });

  test("still finds a one-word name inside a longer one", () => {
    const chocolate = makeIngredient({ name: "Milk chocolate" });

    expect(findSimilarIngredients("Milk", [chocolate])).toEqual([chocolate]);
  });

  test("ignores the brand in parentheses", () => {
    expect(names(findSimilarIngredients("Greek yogurt", library))).toEqual([
      "Greek yogurt (Fage)",
    ]);
    expect(names(findSimilarIngredients("Butter (Fage)", library))).toEqual([]);
  });

  test("ignores short and filler words", () => {
    expect(names(findSimilarIngredients("Raw rice", library))).toEqual([
      "Rice",
    ]);
    expect(
      names(findSimilarIngredients("Oat milk with sugar, raw", library)),
    ).toEqual([]);
  });

  test("matches names made only of short or filler words when they are the same", () => {
    const tea = makeIngredient({ id: "tea", name: "Té" });

    expect(findSimilarIngredients("te", [tea, rice])).toEqual([tea]);
    expect(findSimilarIngredients("Raw", [tea, rice])).toEqual([]);
  });

  test("puts the closest names first, then keeps library order", () => {
    const honey = makeIngredient({
      id: "honey",
      name: "Greek yogurt with honey",
    });
    const plain = makeIngredient({ id: "plain", name: "Yogurt" });
    const fage = makeIngredient({ id: "fage", name: "Greek yogurt (Fage)" });

    expect(
      names(findSimilarIngredients("Greek yogurt", [honey, plain, fage])),
    ).toEqual(["Greek yogurt (Fage)", "Greek yogurt with honey", "Yogurt"]);
  });

  test("leaves out the ingredient it names by id", () => {
    const twin = makeIngredient({ id: "twin", name: "Chicken thigh" });

    expect(
      findSimilarIngredients("Chicken thigh", [thigh, twin], "thigh"),
    ).toEqual([twin]);
  });

  test("never matches a name that is only a brand", () => {
    const branded = makeIngredient({ id: "branded", name: "(Fage)" });

    expect(findSimilarIngredients("Rice", [branded, rice])).toEqual([rice]);
  });

  test("finds nothing for a blank name", () => {
    expect(findSimilarIngredients("  ", library)).toEqual([]);
  });

  test("returns at most five", () => {
    const many = Array.from({ length: 8 }, (_, index) =>
      makeIngredient({ id: `egg-${index}`, name: `Egg ${index}` }),
    );

    const similar = findSimilarIngredients("Eggs", many);

    expect(similar.map(({ id }) => id)).toEqual([
      "egg-0",
      "egg-1",
      "egg-2",
      "egg-3",
      "egg-4",
    ]);
  });
});
