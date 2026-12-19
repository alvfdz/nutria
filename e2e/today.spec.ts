import { todayKey } from "@/lib/calendar/week";
import { planMeal, storeBudget, storeMeal } from "./database";
import { expect, test } from "./fixtures";

test("a Planned meal is swapped and ticked, and the Budget follows", async ({
  page,
}) => {
  await storeBudget();
  await storeMeal("Porridge", { name: "Oats", grams: 350 });
  await storeMeal("Toast", { name: "Bread", grams: 200 });
  await planMeal("Porridge", { day: todayKey(), slot: "Breakfast" });
  await page.goto("/");
  await expect(
    page.getByRole("img", {
      name: "0 of 2000 kcal eaten, 350 kcal still planned",
    }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Swap Porridge" }).click();
  await page
    .getByRole("dialog", { name: "Swap Porridge" })
    .getByRole("button", { name: "Swap to Toast" })
    .click();
  await expect(
    page.getByRole("img", {
      name: "0 of 2000 kcal eaten, 200 kcal still planned",
    }),
  ).toBeVisible();

  const toast = page.getByRole("checkbox", { name: "Toast" });
  await toast.click();
  // The tick shows before it is saved; this is announced after.
  await expect(page.getByText("Toast marked as eaten.")).toBeAttached();

  await page.reload();
  await expect(toast).toBeChecked();
  await expect(
    page.getByRole("img", {
      name: "200 of 2000 kcal eaten, 0 kcal still planned",
    }),
  ).toBeVisible();
});
