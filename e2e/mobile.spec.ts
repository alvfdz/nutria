import { storeBudget, storeMeal } from "./database";
import { expect, test } from "./fixtures";

test("every section opens from the menu and fits the screen", async ({
  page,
}) => {
  await storeBudget();
  await storeMeal("Porridge with a long name that has to be cut short", {
    name: "Oats",
    grams: 350,
  });
  await page.goto("/");

  for (const section of ["Goals", "Ingredients", "Meals", "Calendar"]) {
    await page.getByRole("button", { name: /^Section: / }).click();
    await page.getByRole("menuitem", { name: section }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(section);

    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow, `${section} scrolls sideways`).toBeLessThanOrEqual(0);
  }
});

test("a row's actions are in a menu that opens the edit dialog", async ({
  page,
}) => {
  await storeMeal("Porridge", { name: "Oats", grams: 350 });
  await page.goto("/meals");

  await page.getByRole("button", { name: "Actions for Porridge" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit meal" });
  await dialog.getByLabel("Grams 1").fill("400");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();

  await expect(page.getByRole("row", { name: /Porridge/ })).toContainText(
    "400",
  );
});
