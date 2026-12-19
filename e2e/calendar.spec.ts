import {
  addDays,
  formatDayLabel,
  startOfWeek,
  todayKey,
} from "@/lib/calendar/week";
import { storeBudget, storeMeal } from "./database";
import { expect, test } from "./fixtures";

// Every day of next week is open, whatever day the test runs on.
const wednesday = formatDayLabel(addDays(startOfWeek(todayKey()), 9));

// Also runs on a phone: see the `mobile` project in `playwright.config.ts`.
test("a Meal is planned for next week, then removed", async ({ page }) => {
  await storeBudget();
  await storeMeal("Porridge", { name: "Oats", grams: 350 });
  await page.goto("/calendar");
  await page.getByRole("link", { name: "Next week" }).click();

  const day = page.getByRole("region", { name: wednesday, exact: true });
  const breakfast = day.getByRole("button", { name: /Breakfast/ });
  await expect(breakfast).toContainText("Add meal");
  await breakfast.click();
  const panel = page.getByRole("dialog", { name: "Breakfast" });
  await panel.getByRole("button", { name: "Add Porridge" }).click();
  await expect(panel).toContainText("350/600");

  await page.reload();
  await expect(breakfast).toContainText("Porridge");
  await expect(day).toContainText("350/2000");

  await breakfast.click();
  await panel
    .getByRole("button", { name: "Remove Porridge from Breakfast" })
    .click();
  await expect(panel.getByRole("button", { name: /^Remove/ })).toHaveCount(0);

  await page.reload();
  await expect(breakfast).toContainText("Add meal");
  await expect(day).not.toContainText("350");
});
