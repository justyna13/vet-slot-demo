import { expect, type Page } from "@playwright/test";

export class RegisterPage {
  constructor(private readonly page: Page) {}

  async register({
    name,
    email,
    password,
  }: {
    name: string;
    email: string;
    password: string;
  }) {
    const form = this.page.getByRole("main");
    await this.page.goto("/register");
    await form.getByLabel("Imię i nazwisko").fill(name);
    await form.getByLabel("Adres e-mail").fill(email);
    await form.getByLabel("Nowe hasło").fill(password);
    await form.getByRole("checkbox").check();
    await form.getByRole("button", { name: "Utwórz konto" }).click();
    await expect(
      form.getByText("Konto utworzono. Sprawdź pocztę"),
    ).toBeVisible();
  }
}
