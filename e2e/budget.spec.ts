import { expect, test } from "./fixtures";

test("the Budget and its Meal Slots are set and reach the calendar", async ({
  page,
}) => {
  await page.goto("/calendar");
  await page.getByRole("main").getByRole("link").click();
  await expect(page).toHaveURL("/goals");

  await page.getByRole("spinbutton", { name: /calorie/i }).fill("2400");
  await page.getByLabel("Meal 1 name").fill("Brunch");
  await page.getByRole("button", { name: "Remove Snack" }).click();
  await page.getByRole("button", { name: "Split evenly" }).click();
  await page.getByLabel("Meal 1 share (%)").fill("50");
  await page.getByLabel("Meal 2 share (%)").fill("25");
  await page.getByLabel("Meal 3 share (%)").fill("25");
  await page.getByRole("button", { name: "Set goals" }).click();
  await expect(page.getByText("All changes saved")).toBeVisible();

  await page.goto("/calendar");
  const today = page.locator("section", {
    has: page.locator('[aria-current="date"]'),
  });
  await expect(today).toContainText("0/2400");
  await expect(today.getByRole("button")).toContainText([
    /Brunch.*1200/,
    /Lunch.*600/,
    /Dinner.*600/,
  ]);
});
