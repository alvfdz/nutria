import { expect, test as setup } from "./fixtures";
import { owner, OWNER_SESSION } from "./owner";

setup(
  "a fresh install creates the Owner and welcomes them",
  async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL("/setup");

    await page.getByLabel("Name").fill(owner.name);
    await page.getByLabel("Email").fill(owner.email);
    await page.getByLabel("Password", { exact: true }).fill(owner.password);
    await page.getByLabel("Confirm password").fill(owner.password);
    await page.getByRole("button", { name: "Create account" }).click();

    const tutorial = page.getByRole("dialog", { name: "Welcome to Nutria" });
    await expect(tutorial).toBeVisible();
    await expect(page).toHaveURL("/");
    for (const step of [2, 3, 4]) {
      await tutorial.getByRole("button", { name: "Next" }).click();
      await expect(tutorial.getByText(`Step ${step} of`)).toBeVisible();
    }
    await tutorial.getByRole("button", { name: "Set your budget" }).click();
    await expect(page).toHaveURL("/goals");

    await page.goto("/");
    await expect(page.getByRole("link", { name: "Account" })).toBeVisible();
    await expect(tutorial).toBeHidden();

    await page.context().storageState({ path: OWNER_SESSION });
  },
);
