import { expect, type Locator, type Page } from "@playwright/test";

/** Header, navigation and account menu shared by public and client pages. */
export class AppShell {
  readonly header: Locator;
  readonly main: Locator;
  readonly mainNav: Locator;
  readonly accountNav: Locator;
  readonly userMenuButton: Locator;
  readonly signInLink: Locator;

  constructor(private readonly page: Page) {
    this.header = page.getByRole("banner");
    this.main = page.getByRole("main");
    this.mainNav = page.getByRole("navigation", { name: "Nawigacja główna" });
    this.accountNav = page.getByRole("navigation", { name: "Sekcje konta" });
    this.userMenuButton = this.header.getByRole("button", {
      name: "Menu konta",
    });
    this.signInLink = this.header.getByRole("link", { name: "Zaloguj się" });
  }

  async signOut() {
    await this.userMenuButton.click();
    await this.page.getByRole("menuitem", { name: "Wyloguj się" }).click();
    await expect(this.signInLink).toBeVisible();
  }

  async openMobileMenu() {
    await this.header.getByRole("button", { name: "Otwórz menu" }).click();
    return this.page.getByRole("dialog", { name: "Menu" });
  }
}
