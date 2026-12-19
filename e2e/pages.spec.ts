import { expect, test } from "./fixtures";

test("every section opens from the header", async ({ page }) => {
  await page.goto("/");
  const header = page.getByRole("banner");

  for (const section of [
    "Goals",
    "Ingredients",
    "Meals",
    "Calendar",
    "Account",
  ]) {
    await header.getByRole("link", { name: section }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(section);
  }
});

// The `test` fixture fails on what the policy blocks, but would not notice
// the policy missing.
test("pages are served with the security headers", async ({ page }) => {
  const response = await page.goto("/");
  const headers = response?.headers() ?? {};

  expect(headers["content-security-policy"]).toMatch(/script-src [^;]*'nonce-/);
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-content-type-options"]).toBe("nosniff");
});
