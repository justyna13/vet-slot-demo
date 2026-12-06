import AxeBuilder from "@axe-core/playwright";
import { test as base, expect, type Page } from "@playwright/test";

import { AppShell } from "./pages/app-shell";
import { LoginPage } from "./pages/login-page";

/** WCAG 2.1 AA (NFR-4); "serious" and "critical" violations fail a test. */
async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  const blocking = results.violations.filter(
    (violation) =>
      violation.impact === "serious" || violation.impact === "critical",
  );
  expect(
    blocking.map(({ id, help, nodes }) => ({
      id,
      help,
      targets: nodes.map((node) => node.target.join(" ")),
    })),
  ).toEqual([]);
}

type Fixtures = {
  shell: AppShell;
  loginPage: LoginPage;
  expectAccessible: () => Promise<void>;
};

/**
 * Base test for all e2e specs. Every test fails on uncaught page errors and
 * on Content Security Policy violations reported to the console.
 */
export const test = base.extend<Fixtures>({
  page: async ({ page }, provide) => {
    const problems: string[] = [];
    page.on("pageerror", (error) =>
      problems.push(`pageerror: ${error.message}`),
    );
    page.on("console", (message) => {
      if (
        message.type() === "error" &&
        /Content Security Policy|Refused to (load|execute|apply)/i.test(
          message.text(),
        )
      ) {
        problems.push(`csp: ${message.text()}`);
      }
    });

    await provide(page);

    expect(problems, "page errors and CSP violations").toEqual([]);
  },
  shell: async ({ page }, provide) => provide(new AppShell(page)),
  loginPage: async ({ page }, provide) => provide(new LoginPage(page)),
  expectAccessible: async ({ page }, provide) =>
    provide(() => expectAccessible(page)),
});

export { expect };
