import { expect, test } from "./fixtures";
import { RegisterPage } from "./pages/register-page";
import { findLink, uniqueEmail, waitForEmail } from "./support/mailpit";

// Flow 1 (plan section 13): register with a password and verify the e-mail.
test("a visitor registers, confirms the e-mail from Mailpit and is signed in", async ({
  page,
  shell,
}) => {
  const email = uniqueEmail("register");

  await new RegisterPage(page).register({
    name: "Ewa Testowa",
    email,
    password: "bardzo-tajne-haslo-123",
  });

  const message = await waitForEmail(email);
  await page.goto(findLink(message, "verify-email"));

  await expect(shell.userMenuButton).toBeVisible();
  await page.goto("/account");
  await expect(
    shell.main.getByRole("heading", { name: "Dzień dobry, Ewa Testowa" }),
  ).toBeVisible();
});
