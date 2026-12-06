import { expect, test } from "./fixtures";

test.describe("app shell", () => {
  test("landing page has the header, one main landmark and a skip link", async ({
    page,
    shell,
    expectAccessible,
  }) => {
    await page.goto("/");

    await expect(
      shell.main.getByRole("heading", {
        level: 1,
        name: "Umów wizytę u weterynarza",
      }),
    ).toBeVisible();
    await expect(
      shell.mainNav.getByRole("link", { name: "Strona główna" }),
    ).toHaveAttribute("aria-current", "page");
    await expect(shell.signInLink).toBeVisible();

    await page.keyboard.press("Tab");
    const skipLink = page.getByRole("link", { name: "Przejdź do treści" });
    await expect(skipLink).toBeFocused();

    await expectAccessible();
  });

  test("login page passes the accessibility scan", async ({
    loginPage,
    expectAccessible,
  }) => {
    await loginPage.goto();
    await expectAccessible();
  });
});

test.describe("client area guard", () => {
  test("redirects a visitor to the login page and back after signing in", async ({
    page,
    loginPage,
  }) => {
    await page.goto("/account/pets");
    await expect(page).toHaveURL(/\/login\?next=%2Faccount%2Fpets$/);

    await page.goto("/book");
    await expect(page).toHaveURL(/\/login\?next=%2Fbook$/);

    // `/account/pets` arrives in step 3; `/account` proves `next` is honoured.
    await loginPage.goto("/account");
    await loginPage.form
      .getByRole("button", { name: "Wejdź jako klient" })
      .click();
    await expect(page).toHaveURL(/\/account$/);
    await expect(
      page.getByRole("heading", { name: "Dzień dobry, Anna Kowalska" }),
    ).toBeVisible();
  });

  test("a signed-in client sees the account area and can sign out", async ({
    page,
    shell,
    loginPage,
    expectAccessible,
  }) => {
    await loginPage.signInAsDemoClient();

    await expect(
      shell.main.getByRole("heading", {
        level: 1,
        name: "Dzień dobry, Anna Kowalska",
      }),
    ).toBeVisible();
    await expect(
      shell.accountNav.getByRole("link", { name: "Pulpit" }),
    ).toHaveAttribute("aria-current", "page");
    await expectAccessible();

    await shell.signOut();
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/account");
    await expect(page).toHaveURL(/\/login\?next=%2Faccount$/);
  });
});

test("unknown and not yet built pages show the Polish 404 in the shell", async ({
  page,
  shell,
  loginPage,
  expectAccessible,
}) => {
  await page.goto("/nie-ma-takiej-strony");
  await expect(
    shell.main.getByRole("heading", { level: 1, name: "Nie znaleziono" }),
  ).toBeVisible();
  await expect(shell.header).toBeVisible();
  await expectAccessible();

  await loginPage.signInAsDemoClient();
  await page.goto("/account/pets");
  await expect(
    shell.main.getByRole("heading", { level: 1, name: "Nie znaleziono" }),
  ).toBeVisible();
  await expect(shell.userMenuButton).toBeVisible();
});
