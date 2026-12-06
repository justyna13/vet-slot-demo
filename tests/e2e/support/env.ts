import "dotenv/config";

import { getTestDatabaseUrl } from "../../../scripts/test-database";

/**
 * Playwright runs its own dev server on a dedicated port against its own
 * database (`<db>_e2e`), so it neither tests a running `pnpm dev` by
 * accident nor touches development or integration-test data.
 */
export const E2E_PORT = 3100;
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;

export function getE2eDatabase() {
  const directUrl = process.env.DIRECT_URL;
  if (!directUrl) {
    throw new Error("DIRECT_URL is required to run the Playwright tests.");
  }
  return getTestDatabaseUrl(directUrl, "e2e");
}

/** Environment of the e2e dev server and of the seed it runs on. */
export function getE2eServerEnv(): Record<string, string> {
  const { testUrl } = getE2eDatabase();
  return {
    DATABASE_URL: testUrl,
    DIRECT_URL: testUrl,
    // The API trusts only this origin for writes (CSRF check).
    BETTER_AUTH_URL: E2E_BASE_URL,
    // One-click demo sign-in and seeded password accounts for demo users.
    DEMO_MODE: "true",
    NEXT_DIST_DIR: ".next/e2e",
  };
}
