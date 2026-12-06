import { defineConfig, devices } from "@playwright/test";

import {
  E2E_BASE_URL,
  E2E_PORT,
  getE2eServerEnv,
} from "./tests/e2e/support/env";

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: E2E_BASE_URL,
    locale: "pl-PL",
    timezoneId: "Europe/Warsaw",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      testIgnore: /\.mobile\.spec\.ts$/,
    },
    {
      name: "mobile",
      use: { ...devices["Pixel 7"] },
      testMatch: /\.mobile\.spec\.ts$/,
    },
  ],
  webServer: {
    command: `pnpm exec next dev --port ${E2E_PORT}`,
    // Playwright starts the server before globalSetup creates and seeds the
    // database, so readiness must not depend on it: pages that read the
    // database answer 500 until then (a fresh CI database does not exist).
    url: `${E2E_BASE_URL}/icon.svg`,
    env: getE2eServerEnv(),
    // Safe: the port is dedicated to the e2e server and its database.
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
