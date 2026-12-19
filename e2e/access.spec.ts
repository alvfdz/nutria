import { expect, test } from "./fixtures";
import { signIn } from "./owner";

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("signing in returns to the page asked for, and signing out closes it", async ({
    page,
  }) => {
    await page.goto("/calendar?week=2030-01-07");
    await expect(page).toHaveURL(
      `/login?next=${encodeURIComponent("/calendar?week=2030-01-07")}`,
    );

    await signIn(page);
    await expect(page).toHaveURL("/calendar?week=2030-01-07");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Calendar",
    );

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL("/login");

    await page.goto("/calendar");
    await expect(page).toHaveURL("/login?next=%2Fcalendar");
  });

  test("setup is closed once the Owner exists", async ({ page }) => {
    await page.goto("/setup");

    await expect(page).toHaveURL("/login");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in");
  });
});
