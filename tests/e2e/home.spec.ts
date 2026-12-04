import { expect, test } from "@playwright/test";

test("renders the Polish landing page", async ({ page }) => {
  await page.goto("/");

  await expect(
    page.getByRole("heading", { name: "Umów wizytę u weterynarza" }),
  ).toBeVisible();
});
