import type { Page } from "@playwright/test";

/** What the Owner signs up and signs in with. */
export const owner = {
  name: "Owner",
  email: "owner@example.com",
  password: "correct horse battery",
};

/** Where the first-run test saves the Owner's session for the others. */
export const OWNER_SESSION = "e2e/.auth/owner.json";

/**
 * Fills in and submits the login form. Use it sparingly: the server allows 3
 * attempts per 10 seconds.
 *
 * @param page A page showing the login screen.
 */
export async function signIn(page: Page): Promise<void> {
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password", { exact: true }).fill(owner.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}
