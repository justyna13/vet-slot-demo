import { expect, test } from "./fixtures";

test("navigation works from the mobile menu", async ({ page, shell }) => {
  await page.goto("/");
  await expect(shell.mainNav).toBeHidden();

  const menu = await shell.openMobileMenu();
  await menu.getByRole("link", { name: "Moje konto" }).click();

  await expect(menu).toBeHidden();
  await expect(page).toHaveURL(/\/login\?next=%2Faccount$/);
});
