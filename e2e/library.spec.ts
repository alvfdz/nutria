import { storeIngredient, storeMeal } from "./database";
import { expect, test } from "./fixtures";

test("an Ingredient is added, edited and deleted", async ({ page }) => {
  await page.goto("/ingredients");

  await page.getByRole("button", { name: "Add manually" }).click();
  const adding = page.getByRole("dialog", { name: "New ingredient" });
  await adding.getByLabel("Name").fill("Oats");
  await adding.getByLabel("Calories").fill("380");
  await adding.getByLabel("Protein").fill("13.5");
  await adding.getByLabel("Carbs").fill("60");
  await adding.getByLabel("Fat").fill("7");
  await adding.getByRole("button", { name: "Add ingredient" }).click();
  await expect(page.getByText("Oats added.")).toBeVisible();
  // It stays open to add another.
  await expect(adding.getByLabel("Name")).toHaveValue("");
  await adding.getByRole("button", { name: "Done" }).click();
  await expect(adding).toBeHidden();

  const row = page.getByRole("row", { name: /Oats/ });
  await expect(row.getByRole("cell")).toContainText([
    "Oats",
    "380",
    "13.5",
    "60",
    "7",
  ]);

  await row.getByRole("button", { name: "Edit Oats" }).click();
  const editing = page.getByRole("dialog", { name: "Edit ingredient" });
  await editing.getByLabel("Name").fill("Rolled oats");
  await editing.getByLabel("Calories").fill("372");
  await editing.getByRole("button", { name: "Save changes" }).click();
  await expect(editing).toBeHidden();

  await page.reload();
  const edited = page.getByRole("row", { name: /Rolled oats/ });
  await expect(edited.getByRole("cell").nth(1)).toHaveText("372");

  await edited.getByRole("button", { name: "Delete Rolled oats" }).click();
  await page
    .getByRole("alertdialog", { name: "Delete ingredient" })
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(page.getByText("Your library is empty")).toBeVisible();
});

test("a food found on Open Food Facts is saved as an Ingredient", async ({
  page,
}) => {
  // Faked here so the suite never calls the real service.
  await page.route("**/api/foodfacts/search?*", (route) =>
    route.fulfill({
      json: {
        results: [
          {
            code: "1",
            productName: "Almond butter",
            brand: "Nutty",
            macrosPer100g: {
              caloriesPer100g: 614,
              proteinPer100g: 21,
              carbsPer100g: 19,
              fatPer100g: 56,
            },
          },
        ],
        page: 1,
        pages: 1,
      },
    }),
  );
  await page.goto("/ingredients");

  await page.getByLabel("Search OpenFoodFacts").fill("almond butter");
  await page.getByRole("button", { name: "Search" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Import from OpenFoodFacts",
  });
  await dialog.getByRole("button", { name: "Import" }).click();
  await expect(dialog.getByRole("button", { name: "Imported" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  const row = page.getByRole("row", { name: /Almond butter/ });
  await expect(row.getByRole("cell").nth(1)).toHaveText("614");
});

test("a Meal is built, edited and deleted", async ({ page }) => {
  await storeIngredient("Oats");
  await storeIngredient("Milk");
  await page.goto("/meals");

  await page.getByRole("button", { name: "Add meal" }).click();
  const adding = page.getByRole("dialog", { name: "Add meal" });
  await adding.getByLabel("Name").fill("Porridge");
  for (const [index, name, grams] of [
    [1, "Oats", "80"],
    [2, "Milk", "200"],
  ] as const) {
    if (index > 1) {
      await adding.getByRole("button", { name: "Add ingredient" }).click();
    }
    await adding
      .getByRole("combobox", { name: `Ingredient ${index}` })
      .fill(name);
    await page.getByRole("option", { name }).click();
    await adding.getByLabel(`Grams ${index}`).fill(grams);
  }
  await adding.getByRole("button", { name: "Add meal" }).click();
  await expect(adding).toBeHidden();

  const calories = page
    .getByRole("row", { name: /Porridge/ })
    .getByRole("cell")
    .nth(1);
  await expect(calories).toHaveText("280");

  await page.getByRole("button", { name: "Edit Porridge" }).click();
  const editing = page.getByRole("dialog", { name: "Edit meal" });
  await editing.getByRole("button", { name: "Remove Milk" }).click();
  await editing.getByRole("button", { name: "Save changes" }).click();
  await expect(editing).toBeHidden();

  await page.reload();
  await expect(calories).toHaveText("80");

  await page.getByRole("button", { name: "Delete Porridge" }).click();
  await page
    .getByRole("alertdialog", { name: "Delete meal" })
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(page.getByText("Your library is empty")).toBeVisible();
});

test("an Ingredient a Meal uses can't be deleted", async ({ page }) => {
  await storeMeal("Porridge", { name: "Oats", grams: 80 });
  await page.goto("/ingredients");

  await page.getByRole("button", { name: "Delete Oats" }).click();

  const dialog = page.getByRole("alertdialog", { name: "Ingredient in use" });
  await expect(dialog).toContainText("Oats is used in Porridge");
  await expect(dialog.getByRole("button", { name: "Delete" })).toHaveCount(0);
});
