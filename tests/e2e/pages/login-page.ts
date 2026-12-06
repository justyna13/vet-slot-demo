import { expect, type Locator, type Page } from "@playwright/test";

export class LoginPage {
  readonly form: Locator;

  constructor(private readonly page: Page) {
    this.form = page.getByRole("main");
  }

  async goto(next?: string) {
    await this.page.goto(
      next ? `/login?next=${encodeURIComponent(next)}` : "/login",
    );
  }

  async signIn(email: string, password: string) {
    await this.form.getByLabel("Adres e-mail").fill(email);
    await this.form.getByLabel("Hasło", { exact: true }).fill(password);
    await this.form.getByRole("button", { name: "Zaloguj się" }).click();
  }

  /** One-click sign-in as the seeded demo client (the e2e server runs in demo mode). */
  async signInAsDemoClient() {
    await this.goto();
    await this.form.getByRole("button", { name: "Wejdź jako klient" }).click();
    await expect(this.page).toHaveURL(/\/account$/);
  }
}
