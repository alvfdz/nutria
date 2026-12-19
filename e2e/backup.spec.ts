import { todayKey } from "@/lib/calendar/week";
import {
  emptyOwnerData,
  planMeal,
  storeBudget,
  storeIngredient,
  storeMeal,
} from "./database";
import { expect, test } from "./fixtures";

test("a downloaded Backup is Restored over different data", async ({
  page,
}, testInfo) => {
  await storeBudget();
  await storeMeal("Porridge", { name: "Oats", grams: 350 });
  await planMeal("Porridge", {
    day: todayKey(),
    slot: "Breakfast",
    eaten: true,
  });
  await page.goto("/account");

  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download a backup" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^nutria-backup-.+\.json$/);
  const file = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(file);

  await emptyOwnerData();
  await storeIngredient("Bread");

  const choosing = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore from a backup" }).click();
  await (await choosing).setFiles(file);
  await page
    .getByRole("alertdialog", { name: "Restore from a backup" })
    .getByRole("button", { name: "Restore" })
    .click();
  await expect(page.getByText("Your backup was restored.")).toBeVisible();

  await page.goto("/");
  await expect(page.getByRole("checkbox", { name: "Porridge" })).toBeChecked();
  await expect(
    page.getByRole("img", {
      name: "350 of 2000 kcal eaten, 0 kcal still planned",
    }),
  ).toBeVisible();

  await page.goto("/ingredients");
  await expect(page.getByRole("row", { name: /Oats/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Bread/ })).toHaveCount(0);
});
